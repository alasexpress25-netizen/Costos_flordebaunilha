import type {
  Ingredient,
  IngredientCategory,
  StockMovement,
  StockMovementType,
  SupabaseConfig,
  Unit,
} from '../types';
import { convertUnitQty } from './stock';
import { getSupabaseClient } from './supabaseClient';

function toDbUnit(unit: Unit): string {
  return unit === 'L' ? 'l' : unit.toLowerCase();
}

function fromDbUnit(unit: unknown): Unit {
  const s = String(unit ?? 'un')
    .trim()
    .toLowerCase();
  if (s === 'g') return 'g';
  if (s === 'kg') return 'kg';
  if (s === 'ml') return 'ml';
  if (s === 'l') return 'L';
  return 'un';
}

function toNum(v: unknown, fallback = 0): number {
  const n = typeof v === 'number' ? v : parseFloat(String(v ?? ''));
  return Number.isFinite(n) ? n : fallback;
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

function mapMovementRow(row: Record<string, unknown>): StockMovement {
  const itemType: IngredientCategory =
    String(row.tipo_item ?? 'ingrediente') === 'embalagem' ? 'embalagem' : 'ingrediente';
  const itemId =
    itemType === 'embalagem'
      ? String(row.embalagem_id ?? '')
      : String(row.ingrediente_id ?? '');

  return {
    id: String(row.id ?? ''),
    itemType,
    itemId,
    movementType: (String(row.tipo_movimento ?? 'ajuste') as StockMovementType) || 'ajuste',
    quantity: toNum(row.quantidade, 0),
    unit: fromDbUnit(row.unidade),
    unitCost: row.custo_unitario === null || row.custo_unitario === undefined ? null : toNum(row.custo_unitario, 0),
    recipeId: row.receita_id ? String(row.receita_id) : null,
    orderId: row.pedido_id ? String(row.pedido_id) : null,
    notes: String(row.observacoes ?? ''),
    createdBy: String(row.criado_por ?? ''),
    createdAt: String(row.created_at ?? new Date().toISOString()),
  };
}

export interface LoadStockResult {
  tablesReady: boolean;
  movements: StockMovement[];
  minimums: Record<string, number>;
  serverBalances: Record<string, number>;
  error: string | null;
}

export async function loadStockData(config: SupabaseConfig): Promise<LoadStockResult> {
  const client = getSupabaseClient(config);
  if (!client) {
    return {
      tablesReady: false,
      movements: [],
      minimums: {},
      serverBalances: {},
      error: 'Supabase não configurado.',
    };
  }

  try {
    const [movRes, minRes, saldoRes] = await Promise.all([
      client.from('estoque_movimentos').select('*').order('created_at', { ascending: false }),
      client.from('estoque_minimo').select('*'),
      client.from('estoque_saldo').select('*'),
    ]);

    if (isMissingTableError(movRes.error) || isMissingTableError(minRes.error)) {
      return {
        tablesReady: false,
        movements: [],
        minimums: {},
        serverBalances: {},
        error: null,
      };
    }

    if (movRes.error) {
      return {
        tablesReady: true,
        movements: [],
        minimums: {},
        serverBalances: {},
        error: movRes.error.message,
      };
    }
    if (minRes.error) {
      return {
        tablesReady: true,
        movements: [],
        minimums: {},
        serverBalances: {},
        error: minRes.error.message,
      };
    }

    const movements = ((movRes.data ?? []) as Array<Record<string, unknown>>).map(mapMovementRow);
    const minimums: Record<string, number> = {};
    for (const row of (minRes.data ?? []) as Array<Record<string, unknown>>) {
      const id =
        String(row.tipo_item) === 'embalagem'
          ? String(row.embalagem_id ?? '')
          : String(row.ingrediente_id ?? '');
      if (id) minimums[id] = toNum(row.quantidade_minima, 0);
    }

    const serverBalances: Record<string, number> = {};
    if (!saldoRes.error && Array.isArray(saldoRes.data)) {
      for (const row of saldoRes.data as Array<Record<string, unknown>>) {
        const id =
          String(row.tipo_item) === 'embalagem'
            ? String(row.embalagem_id ?? '')
            : String(row.ingrediente_id ?? '');
        if (id) serverBalances[id] = toNum(row.saldo_atual, 0);
      }
    }

    return {
      tablesReady: true,
      movements,
      minimums,
      serverBalances,
      error: null,
    };
  } catch (err) {
    return {
      tablesReady: true,
      movements: [],
      minimums: {},
      serverBalances: {},
      error: err instanceof Error ? err.message : 'Erro ao carregar estoque.',
    };
  }
}

export interface NewMovementInput {
  itemType: IngredientCategory;
  itemId: string;
  movementType: StockMovementType;
  quantity: number; // positivo na entrada, negativo na saída/perda/ajuste para baixo
  unit: Unit;
  unitCost?: number | null;
  recipeId?: string | null;
  orderId?: string | null;
  notes?: string;
  createdBy: string;
}

export async function insertStockMovementsBatch(
  config: SupabaseConfig,
  inputs: NewMovementInput[]
): Promise<{ movements: StockMovement[]; error: string | null }> {
  const client = getSupabaseClient(config);
  if (!client) return { movements: [], error: 'Supabase não configurado.' };
  if (inputs.length === 0) return { movements: [], error: null };

  const rows = inputs.map((inp) => ({
    tipo_item: inp.itemType,
    ingrediente_id: inp.itemType === 'ingrediente' ? inp.itemId : null,
    embalagem_id: inp.itemType === 'embalagem' ? inp.itemId : null,
    tipo_movimento: inp.movementType,
    quantidade: inp.quantity,
    unidade: toDbUnit(inp.unit),
    custo_unitario:
      typeof inp.unitCost === 'number' && Number.isFinite(inp.unitCost) ? inp.unitCost : null,
    receita_id: inp.recipeId || null,
    pedido_id: inp.orderId || null,
    observacoes: inp.notes?.trim() || null,
    criado_por: inp.createdBy,
  }));

  const { data, error } = await client.from('estoque_movimentos').insert(rows).select('*');
  if (error) return { movements: [], error: error.message };

  return {
    movements: ((data ?? []) as Array<Record<string, unknown>>).map(mapMovementRow),
    error: null,
  };
}

export async function upsertStockMinimum(
  config: SupabaseConfig,
  item: Ingredient,
  minQty: number
): Promise<{ ok: boolean; error: string | null }> {
  const client = getSupabaseClient(config);
  if (!client) return { ok: false, error: 'Supabase não configurado.' };

  const isPkg = item.category === 'embalagem';
  const fkCol = isPkg ? 'embalagem_id' : 'ingrediente_id';
  const safeMin = Math.max(0, Number.isFinite(minQty) ? minQty : 0);

  const { data: existing, error: selErr } = await client
    .from('estoque_minimo')
    .select('id')
    .eq('tipo_item', item.category)
    .eq(fkCol, item.id)
    .maybeSingle();

  if (selErr) return { ok: false, error: selErr.message };

  if (existing?.id) {
    const { error: updErr } = await client
      .from('estoque_minimo')
      .update({ quantidade_minima: safeMin })
      .eq('id', existing.id);
    if (updErr) return { ok: false, error: updErr.message };
  } else {
    const { error: insErr } = await client.from('estoque_minimo').insert({
      tipo_item: item.category,
      ingrediente_id: isPkg ? null : item.id,
      embalagem_id: isPkg ? item.id : null,
      quantidade_minima: safeMin,
    });
    if (insErr) return { ok: false, error: insErr.message };
  }

  return { ok: true, error: null };
}

/**
 * Registers a purchase movement (`entrada_compra`).
 * If `totalPricePaid` is informed (> 0), calculates unit price and optionally updates
 * the ingredient/packaging price in the catalog and records the old price in `historico_precos`.
 */
export async function registerPurchaseEntry(
  config: SupabaseConfig,
  params: {
    item: Ingredient;
    qty: number;
    unit: Unit;
    totalPricePaid: number | null;
    updateCatalogPrice: boolean;
    notes: string;
    userEmail: string;
  }
): Promise<{
  movement: StockMovement | null;
  updatedIngredient: Ingredient | null;
  error: string | null;
}> {
  const client = getSupabaseClient(config);
  if (!client) return { movement: null, updatedIngredient: null, error: 'Supabase não configurado.' };

  const { item, qty, unit, totalPricePaid, updateCatalogPrice, notes, userEmail } = params;
  const hasPrice = typeof totalPricePaid === 'number' && Number.isFinite(totalPricePaid) && totalPricePaid > 0;
  const unitCost = hasPrice && qty > 0 ? totalPricePaid / qty : null;

  const movRes = await insertStockMovementsBatch(config, [
    {
      itemType: item.category,
      itemId: item.id,
      movementType: 'entrada_compra',
      quantity: Math.abs(qty),
      unit,
      unitCost,
      notes,
      createdBy: userEmail,
    },
  ]);

  if (movRes.error || movRes.movements.length === 0) {
    return { movement: null, updatedIngredient: null, error: movRes.error || 'Falha ao gravar movimento.' };
  }

  const movement = movRes.movements[0];
  let updatedIngredient: Ingredient | null = null;

  if (hasPrice && updateCatalogPrice && totalPricePaid !== null) {
    const isPkg = item.category === 'embalagem';
    const table = isPkg ? 'embalagens' : 'ingredientes';
    const today = new Date().toISOString().slice(0, 10);

    // Keep existing catalog unit (e.g., kg) by converting purchased quantity if needed
    const normalizedQty = convertUnitQty(qty, unit, item.packageUnit) ?? qty;
    const normalizedUnit = convertUnitQty(qty, unit, item.packageUnit) !== null ? item.packageUnit : unit;

    const { error: updErr } = await client
      .from(table)
      .update({
        preco: totalPricePaid,
        quantidade_pacote: normalizedQty,
        unidade: toDbUnit(normalizedUnit),
        ultima_compra: today,
        is_example: false,
        updated_at: new Date().toISOString(),
      })
      .eq('id', item.id);

    if (updErr) {
      return {
        movement,
        updatedIngredient: null,
        error: `Entrada registrada, mas falha ao atualizar preço no cadastro: ${updErr.message}`,
      };
    }

    const { error: histErr } = await client.from('historico_precos').insert({
      ingrediente_id: isPkg ? null : item.id,
      embalagem_id: isPkg ? item.id : null,
      preco_antigo: item.packagePrice,
      preco_novo: totalPricePaid,
      quantidade_pacote: item.packageQty,
      unidade: toDbUnit(item.packageUnit),
      fornecedor: item.supplier || null,
      alterado_por: userEmail,
    });

    if (histErr) {
      return {
        movement,
        updatedIngredient: null,
        error: `Preço atualizado, mas falha ao registrar histórico: ${histErr.message}`,
      };
    }

    updatedIngredient = {
      ...item,
      packagePrice: totalPricePaid,
      packageQty: normalizedQty,
      packageUnit: normalizedUnit,
      lastPurchaseDate: today,
      isExample: false,
      priceHistory: [
        {
          date: item.lastPurchaseDate || today,
          price: item.packagePrice,
          packageQty: item.packageQty,
          unit: item.packageUnit,
          supplier: item.supplier || undefined,
        },
        ...item.priceHistory,
      ].slice(0, 20),
    };
  }

  return { movement, updatedIngredient, error: null };
}
