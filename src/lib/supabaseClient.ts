import { createClient, type SupabaseClient, type User } from '@supabase/supabase-js';
import type { AppData, OrderItem, OrderRecord, OrderStatus, SupabaseConfig } from '../types';
import { SUPABASE_ROW_ID, SUPABASE_TABLE } from './config';
import { normalizeAppData } from './state';

let cachedClient: SupabaseClient | null = null;
let cachedKey = '';

export function isSupabaseConfigured(config: SupabaseConfig): boolean {
  return Boolean(config.supabaseUrl.trim() && config.supabaseAnonKey.trim());
}

export function getSupabaseClient(config: SupabaseConfig): SupabaseClient | null {
  if (!isSupabaseConfigured(config)) return null;
  const key = `${config.supabaseUrl.trim()}::${config.supabaseAnonKey.trim()}`;
  if (!cachedClient || cachedKey !== key) {
    cachedClient = createClient(config.supabaseUrl.trim(), config.supabaseAnonKey.trim(), {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
      },
    });
    cachedKey = key;
  }
  return cachedClient;
}

export async function signInWithEmail(
  config: SupabaseConfig,
  email: string,
  password: string
): Promise<{ user: User | null; error: string | null }> {
  const client = getSupabaseClient(config);
  if (!client) return { user: null, error: 'Configure a URL e a chave do Supabase primeiro.' };

  const { data, error } = await client.auth.signInWithPassword({ email, password });
  if (error) return { user: null, error: error.message };
  return { user: data.user, error: null };
}

export async function signOutSupabase(config: SupabaseConfig): Promise<void> {
  const client = getSupabaseClient(config);
  if (!client) return;
  await client.auth.signOut();
}

export async function getCurrentUser(config: SupabaseConfig): Promise<User | null> {
  const client = getSupabaseClient(config);
  if (!client) return null;
  const { data } = await client.auth.getUser();
  return data.user ?? null;
}

export interface RemoteRow {
  data: AppData | null;
  updated_at: string | null;
  updated_by: string | null;
}

export async function fetchRemoteData(
  config: SupabaseConfig
): Promise<{ row: RemoteRow | null; error: string | null }> {
  const client = getSupabaseClient(config);
  if (!client) return { row: null, error: 'Supabase não configurado.' };

  const { data, error } = await client
    .from(SUPABASE_TABLE)
    .select('data, updated_at, updated_by')
    .eq('id', SUPABASE_ROW_ID)
    .maybeSingle();

  if (error) return { row: null, error: error.message };
  if (!data) return { row: { data: null, updated_at: null, updated_by: null }, error: null };

  return {
    row: {
      data: data.data ? normalizeAppData(data.data as Partial<AppData>) : null,
      updated_at: data.updated_at ?? null,
      updated_by: data.updated_by ?? null,
    },
    error: null,
  };
}

export type SaveRemoteResult =
  | { ok: true; updatedAt: string }
  | { ok: false; conflict: true; serverUpdatedAt: string; serverUpdatedBy?: string }
  | { ok: false; conflict: false; error: string };

export async function saveRemoteData(
  config: SupabaseConfig,
  payload: AppData,
  userEmail: string,
  expectedUpdatedAt: string | null,
  forceOverwrite = false
): Promise<SaveRemoteResult> {
  const client = getSupabaseClient(config);
  if (!client) return { ok: false, conflict: false, error: 'Supabase não configurado.' };

  if (!forceOverwrite && expectedUpdatedAt) {
    const check = await fetchRemoteData(config);
    if (
      !check.error &&
      check.row?.updated_at &&
      new Date(check.row.updated_at).getTime() > new Date(expectedUpdatedAt).getTime()
    ) {
      return {
        ok: false,
        conflict: true,
        serverUpdatedAt: check.row.updated_at,
        serverUpdatedBy: check.row.updated_by ?? undefined,
      };
    }
  }

  const nowIso = new Date().toISOString();
  const { error } = await client.from(SUPABASE_TABLE).upsert(
    {
      id: SUPABASE_ROW_ID,
      data: payload,
      updated_at: nowIso,
      updated_by: userEmail,
    },
    { onConflict: 'id' }
  );

  if (error) return { ok: false, conflict: false, error: error.message };
  return { ok: true, updatedAt: nowIso };
}

export type OrdersFetchErrorKind = 'permission' | 'missing_table' | 'network' | 'other';

export interface FetchOrdersResult {
  orders: OrderRecord[];
  error: string | null;
  errorKind?: OrdersFetchErrorKind;
}

const VALID_STATUSES: ReadonlySet<string> = new Set<OrderStatus>([
  'pendiente',
  'confirmado',
  'entregado',
  'cancelado',
]);

function normalizeStatus(raw: unknown): OrderStatus {
  const s = String(raw ?? '')
    .trim()
    .toLowerCase();
  if (VALID_STATUSES.has(s)) return s as OrderStatus;
  if (s === 'pendente' || s === 'pending') return 'pendiente';
  if (s === 'confirmada' || s === 'confirmed' || s === 'pago' || s === 'paid') return 'confirmado';
  if (s === 'entregue' || s === 'delivered' || s === 'entregada' || s === 'finalizado') return 'entregado';
  if (s === 'cancelada' || s === 'canceled' || s === 'cancelled') return 'cancelado';
  return 'pendiente';
}

function toNumber(val: unknown): number {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val === 'string') {
    const cleaned = val.replace(/[^\d.,-]/g, '').replace(',', '.');
    const parsed = parseFloat(cleaned);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}

function parseOrderItems(rawItems: unknown): OrderItem[] {
  if (!rawItems) return [];
  let source: unknown = rawItems;
  if (typeof rawItems === 'string') {
    try {
      source = JSON.parse(rawItems);
    } catch {
      return rawItems
        .split(/[\n;]+/)
        .map((s) => s.trim())
        .filter(Boolean)
        .map((name) => ({ name, qty: 1 }));
    }
  }
  if (!Array.isArray(source)) return [];

  return source
    .map((entry): OrderItem | null => {
      if (typeof entry === 'string') {
        return entry.trim() ? { name: entry.trim(), qty: 1 } : null;
      }
      if (!entry || typeof entry !== 'object') return null;
      const obj = entry as Record<string, unknown>;
      const name = String(
        obj.nome ?? obj.nombre ?? obj.name ?? obj.produto ?? obj.producto ?? obj.title ?? 'Item'
      ).trim();
      const qty = Math.max(0, toNumber(obj.quantidade ?? obj.cantidad ?? obj.qty ?? obj.quantity ?? 1)) || 1;
      const unitPriceRaw = obj.preco ?? obj.precio ?? obj.price ?? obj.unit_price ?? obj.valor_unitario;
      const unitPrice = unitPriceRaw !== undefined ? toNumber(unitPriceRaw) : undefined;
      const subtotalRaw = obj.subtotal ?? obj.total;
      const subtotal =
        subtotalRaw !== undefined
          ? toNumber(subtotalRaw)
          : unitPrice !== undefined
          ? unitPrice * qty
          : undefined;

      return { name, qty, unitPrice, subtotal };
    })
    .filter((i): i is OrderItem => i !== null);
}

function normalizeOrderRow(row: Record<string, unknown>): OrderRecord {
  const statusColumn: 'status' | 'estado' =
    'status' in row ? 'status' : 'estado' in row ? 'estado' : 'status';

  const rawCreated =
    row.created_at ?? row.data ?? row.fecha ?? row.inserted_at ?? row.updated_at ?? '';

  const customerName = String(
    row.cliente ??
      row.cliente_nome ??
      row.cliente_nombre ??
      row.nome ??
      row.nombre ??
      row.customer_name ??
      'Cliente não informado'
  ).trim();

  const customerPhone = String(
    row.telefone ??
      row.telefono ??
      row.whatsapp ??
      row.cliente_telefone ??
      row.cliente_telefono ??
      row.phone ??
      ''
  ).trim();

  const channel = String(row.canal ?? row.channel ?? row.origem ?? row.origen_canal ?? row.source ?? '').trim();

  const paymentMethod = String(
    row.forma_pagamento ??
      row.metodo_pago ??
      row.forma_pago ??
      row.pagamento ??
      row.payment_method ??
      ''
  ).trim();

  const total = toNumber(row.total ?? row.valor_total ?? row.monto_total ?? row.amount ?? 0);

  return {
    id: (row.id as string | number) ?? '',
    createdAt: String(rawCreated),
    customerName: customerName || 'Cliente não informado',
    customerPhone,
    items: parseOrderItems(row.itens ?? row.items ?? row.productos ?? row.produtos_json),
    total,
    channel,
    paymentMethod,
    status: normalizeStatus(row[statusColumn]),
    statusColumn,
  };
}

export async function fetchOrders(config: SupabaseConfig): Promise<FetchOrdersResult> {
  const client = getSupabaseClient(config);
  if (!client) {
    return {
      orders: [],
      error: 'Supabase não está configurado neste aparelho.',
      errorKind: 'permission',
    };
  }

  try {
    const { data, error } = await client.from('pedidos').select('*');

    if (error) {
      const code = (error as { code?: string }).code ?? '';
      const msg = error.message || '';
      const lower = msg.toLowerCase();

      if (code === '42P01' || lower.includes('does not exist') || lower.includes('could not find the table')) {
        return {
          orders: [],
          error: 'A tabela "pedidos" ainda não existe neste projeto Supabase.',
          errorKind: 'missing_table',
        };
      }

      if (
        code === '42501' ||
        lower.includes('permission denied') ||
        lower.includes('row-level security') ||
        lower.includes('jwt')
      ) {
        return {
          orders: [],
          error:
            'Sem permissão para ler a tabela "pedidos". Verifique se você executou supabase/pedidos_acesso.sql com seu email autorizado.',
          errorKind: 'permission',
        };
      }

      return { orders: [], error: msg || 'Não foi possível carregar os pedidos.', errorKind: 'other' };
    }

    const normalized = (data ?? []).map((row) =>
      normalizeOrderRow(row as Record<string, unknown>)
    );

    normalized.sort((a, b) => {
      const ta = a.createdAt ? new Date(a.createdAt).getTime() : 0;
      const tb = b.createdAt ? new Date(b.createdAt).getTime() : 0;
      return tb - ta;
    });

    return { orders: normalized, error: null };
  } catch {
    return {
      orders: [],
      error: 'Sem conexão com o Supabase no momento.',
      errorKind: 'network',
    };
  }
}

export async function updateOrderStatus(
  config: SupabaseConfig,
  orderId: string | number,
  nextStatus: OrderStatus,
  statusColumn: 'status' | 'estado' = 'status'
): Promise<{ ok: boolean; error: string | null }> {
  const client = getSupabaseClient(config);
  if (!client) return { ok: false, error: 'Supabase não configurado.' };

  const { error } = await client
    .from('pedidos')
    .update({ [statusColumn]: nextStatus })
    .eq('id', orderId);

  if (error) {
    return { ok: false, error: error.message };
  }
  return { ok: true, error: null };
}
