import type {
  AgendaItem,
  AgendaStatus,
  Customer,
  FinanceEntry,
  FinanceEntryType,
  SupabaseConfig,
} from '../types';
import { getSupabaseClient } from './supabaseClient';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuidString(value: string | number | null | undefined): boolean {
  if (value === null || value === undefined) return false;
  return UUID_REGEX.test(String(value).trim());
}

/**
 * Strips non-digits and returns a normalized key so phone comparisons work across formats
 * (e.g., "+55 (11) 99999-8888" vs "11999998888").
 */
export function normalizePhoneDigits(raw: string | null | undefined): string {
  const digits = String(raw ?? '').replace(/\D/g, '');
  if (!digits) return '';
  return digits;
}

export function phonesMatch(a: string | null | undefined, b: string | null | undefined): boolean {
  const da = normalizePhoneDigits(a);
  const db = normalizePhoneDigits(b);
  if (!da || !db) return false;
  if (da === db) return true;
  if (da.length >= 9 && db.length >= 9) {
    return da.endsWith(db.slice(-9)) || db.endsWith(da.slice(-9));
  }
  return false;
}

function isMissingTableError(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  const code = error.code ?? '';
  const msg = (error.message ?? '').toLowerCase();
  return (
    code === '42P01' ||
    msg.includes('does not exist') ||
    msg.includes('could not find the table')
  );
}

function toNum(v: unknown, fallback = 0): number {
  const n = typeof v === 'number' ? v : parseFloat(String(v ?? ''));
  return Number.isFinite(n) ? n : fallback;
}

function mapCustomerRow(row: Record<string, unknown>): Customer {
  return {
    id: String(row.id ?? ''),
    name: String(row.nome ?? ''),
    phone: String(row.telefone ?? ''),
    address: String(row.endereco ?? ''),
    notes: String(row.observacoes ?? ''),
    createdAt: String(row.created_at ?? new Date().toISOString()),
    updatedAt: String(row.updated_at ?? new Date().toISOString()),
  };
}

function mapAgendaRow(row: Record<string, unknown>): AgendaItem {
  const rawTime = String(row.hora_entrega ?? '');
  return {
    id: String(row.id ?? ''),
    customerId: row.cliente_id ? String(row.cliente_id) : null,
    orderId: row.pedido_id ? String(row.pedido_id) : null,
    title: String(row.titulo ?? ''),
    deliveryDate: String(row.data_entrega ?? '').slice(0, 10),
    deliveryTime: rawTime ? rawTime.slice(0, 5) : '',
    description: String(row.descricao ?? ''),
    status: (String(row.status ?? 'pendente') as AgendaStatus) || 'pendente',
    createdAt: String(row.created_at ?? new Date().toISOString()),
    updatedAt: String(row.updated_at ?? new Date().toISOString()),
  };
}

function mapFinanceRow(row: Record<string, unknown>): FinanceEntry {
  return {
    id: String(row.id ?? ''),
    type: String(row.tipo ?? 'receita') === 'despesa' ? 'despesa' : 'receita',
    category: String(row.categoria ?? ''),
    description: String(row.descricao ?? ''),
    amount: toNum(row.valor, 0),
    date: String(row.data ?? '').slice(0, 10),
    paid: Boolean(row.pago),
    orderId: row.pedido_id ? String(row.pedido_id) : null,
    notes: String(row.observacoes ?? ''),
    createdAt: String(row.created_at ?? new Date().toISOString()),
    updatedAt: String(row.updated_at ?? new Date().toISOString()),
  };
}

export interface LoadModulesResult {
  tablesReady: boolean;
  customers: Customer[];
  agenda: AgendaItem[];
  finance: FinanceEntry[];
  error: string | null;
}

export async function loadModulesData(config: SupabaseConfig): Promise<LoadModulesResult> {
  const client = getSupabaseClient(config);
  if (!client) {
    return { tablesReady: false, customers: [], agenda: [], finance: [], error: 'Supabase não configurado.' };
  }

  try {
    const [cliRes, agRes, finRes] = await Promise.all([
      client.from('clientes').select('*').order('nome', { ascending: true }),
      client.from('agenda').select('*').order('data_entrega', { ascending: true }).order('hora_entrega', { ascending: true }),
      client.from('financeiro').select('*').order('data', { ascending: false }).order('created_at', { ascending: false }),
    ]);

    if (
      isMissingTableError(cliRes.error) ||
      isMissingTableError(agRes.error) ||
      isMissingTableError(finRes.error)
    ) {
      return { tablesReady: false, customers: [], agenda: [], finance: [], error: null };
    }

    const firstErr = cliRes.error || agRes.error || finRes.error;
    if (firstErr) {
      return { tablesReady: true, customers: [], agenda: [], finance: [], error: firstErr.message };
    }

    return {
      tablesReady: true,
      customers: ((cliRes.data ?? []) as Array<Record<string, unknown>>).map(mapCustomerRow),
      agenda: ((agRes.data ?? []) as Array<Record<string, unknown>>).map(mapAgendaRow),
      finance: ((finRes.data ?? []) as Array<Record<string, unknown>>).map(mapFinanceRow),
      error: null,
    };
  } catch (err) {
    return {
      tablesReady: true,
      customers: [],
      agenda: [],
      finance: [],
      error: err instanceof Error ? err.message : 'Erro ao carregar módulos.',
    };
  }
}

/* ---------- Clientes ---------- */
export async function saveCustomerRow(
  config: SupabaseConfig,
  input: {
    id?: string;
    name: string;
    phone: string;
    address: string;
    notes: string;
  }
): Promise<{ customer: Customer | null; error: string | null }> {
  const client = getSupabaseClient(config);
  if (!client) return { customer: null, error: 'Supabase não configurado.' };

  const payload = {
    nome: input.name.trim(),
    telefone: input.phone.trim() || null,
    endereco: input.address.trim() || null,
    observacoes: input.notes.trim() || null,
    updated_at: new Date().toISOString(),
  };

  if (input.id) {
    const { data, error } = await client
      .from('clientes')
      .update(payload)
      .eq('id', input.id)
      .select('*')
      .single();
    if (error) return { customer: null, error: error.message };
    return { customer: mapCustomerRow(data as Record<string, unknown>), error: null };
  }

  const { data, error } = await client.from('clientes').insert(payload).select('*').single();
  if (error) return { customer: null, error: error.message };
  return { customer: mapCustomerRow(data as Record<string, unknown>), error: null };
}

export async function deleteCustomerRow(
  config: SupabaseConfig,
  id: string
): Promise<{ ok: boolean; error: string | null }> {
  const client = getSupabaseClient(config);
  if (!client) return { ok: false, error: 'Supabase não configurado.' };
  const { error } = await client.from('clientes').delete().eq('id', id);
  if (error) return { ok: false, error: error.message };
  return { ok: true, error: null };
}

/* ---------- Agenda ---------- */
export async function saveAgendaRow(
  config: SupabaseConfig,
  input: {
    id?: string;
    customerId: string | null;
    orderId: string | null;
    title: string;
    deliveryDate: string;
    deliveryTime: string;
    description: string;
    status: AgendaStatus;
  }
): Promise<{ item: AgendaItem | null; error: string | null }> {
  const client = getSupabaseClient(config);
  if (!client) return { item: null, error: 'Supabase não configurado.' };

  const payload = {
    cliente_id: input.customerId && isUuidString(input.customerId) ? input.customerId : null,
    pedido_id: input.orderId && isUuidString(input.orderId) ? input.orderId : null,
    titulo: input.title.trim(),
    data_entrega: input.deliveryDate,
    hora_entrega: input.deliveryTime.trim() ? input.deliveryTime.trim() : null,
    descricao: input.description.trim() || null,
    status: input.status,
    updated_at: new Date().toISOString(),
  };

  if (input.id) {
    const { data, error } = await client
      .from('agenda')
      .update(payload)
      .eq('id', input.id)
      .select('*')
      .single();
    if (error) return { item: null, error: error.message };
    return { item: mapAgendaRow(data as Record<string, unknown>), error: null };
  }

  const { data, error } = await client.from('agenda').insert(payload).select('*').single();
  if (error) return { item: null, error: error.message };
  return { item: mapAgendaRow(data as Record<string, unknown>), error: null };
}

export async function deleteAgendaRow(
  config: SupabaseConfig,
  id: string
): Promise<{ ok: boolean; error: string | null }> {
  const client = getSupabaseClient(config);
  if (!client) return { ok: false, error: 'Supabase não configurado.' };
  const { error } = await client.from('agenda').delete().eq('id', id);
  if (error) return { ok: false, error: error.message };
  return { ok: true, error: null };
}

/* ---------- Financeiro ---------- */
export async function saveFinanceRow(
  config: SupabaseConfig,
  input: {
    id?: string;
    type: FinanceEntryType;
    category: string;
    description: string;
    amount: number;
    date: string;
    paid: boolean;
    orderId: string | null;
    notes: string;
  }
): Promise<{ entry: FinanceEntry | null; error: string | null }> {
  const client = getSupabaseClient(config);
  if (!client) return { entry: null, error: 'Supabase não configurado.' };

  const payload = {
    tipo: input.type,
    categoria: input.category.trim() || null,
    descricao: input.description.trim(),
    valor: Math.max(0, Number.isFinite(input.amount) ? input.amount : 0),
    data: input.date,
    pago: Boolean(input.paid),
    pedido_id: input.orderId && isUuidString(input.orderId) ? input.orderId : null,
    observacoes: input.notes.trim() || null,
    updated_at: new Date().toISOString(),
  };

  if (input.id) {
    const { data, error } = await client
      .from('financeiro')
      .update(payload)
      .eq('id', input.id)
      .select('*')
      .single();
    if (error) return { entry: null, error: error.message };
    return { entry: mapFinanceRow(data as Record<string, unknown>), error: null };
  }

  const { data, error } = await client.from('financeiro').insert(payload).select('*').single();
  if (error) return { entry: null, error: error.message };
  return { entry: mapFinanceRow(data as Record<string, unknown>), error: null };
}

export async function deleteFinanceRow(
  config: SupabaseConfig,
  id: string
): Promise<{ ok: boolean; error: string | null }> {
  const client = getSupabaseClient(config);
  if (!client) return { ok: false, error: 'Supabase não configurado.' };
  const { error } = await client.from('financeiro').delete().eq('id', id);
  if (error) return { ok: false, error: error.message };
  return { ok: true, error: null };
}
