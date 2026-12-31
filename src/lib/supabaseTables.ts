import type {
  AppData,
  BatchPriceChange,
  Ingredient,
  IngredientCategory,
  LaborLevelKey,
  OperationalLevelKey,
  PriceHistoryEntry,
  Recipe,
  RecipeIngredientItem,
  RecipeSubrecipeItem,
  Settings,
  SupabaseConfig,
  Unit,
} from '../types';
import { getRecipeLaborRate } from './calc';
import { DATA_SCHEMA_VERSION } from './config';
import { createSeedData } from './seedData';
import { fetchRemoteData, getSupabaseClient } from './supabaseClient';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isValidUuid(value: string): boolean {
  return UUID_REGEX.test(value);
}

export function newUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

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

function getTableForCategory(category: IngredientCategory): 'ingredientes' | 'embalagens' {
  return category === 'embalagem' ? 'embalagens' : 'ingredientes';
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

function mapIngredientToRow(item: Ingredient) {
  return {
    id: isValidUuid(item.id) ? item.id : newUuid(),
    nome: item.name,
    unidade: toDbUnit(item.packageUnit),
    preco: Number.isFinite(item.packagePrice) ? item.packagePrice : 0,
    quantidade_pacote: item.packageQty > 0 ? item.packageQty : 1,
    fornecedor: item.supplier || null,
    observacoes: item.notes || null,
    ultima_compra: item.lastPurchaseDate || null,
    ativo: item.active !== false,
    is_example: Boolean(item.isExample),
    updated_at: new Date().toISOString(),
  };
}

function isMissingLaborColumnError(message: string): boolean {
  const m = message.toLowerCase();
  return (
    m.includes('tipo_mao_de_obra') ||
    m.includes('valor_mao_de_obra_manual') ||
    m.includes('mao_de_obra_simples') ||
    m.includes('mao_de_obra_comum') ||
    m.includes('mao_de_obra_especial')
  );
}

function isMissingProductionColumnError(message: string): boolean {
  const m = message.toLowerCase();
  return (
    m.includes('tempo_fixo_ativo_min') ||
    m.includes('tempo_ativo_por_unidade_min') ||
    m.includes('tempo_descanso_min') ||
    m.includes('atalhos_producao')
  );
}

function stripOptionalRecipeCols<T extends Record<string, unknown>>(
  row: T,
  stripLabor: boolean,
  stripProduction: boolean
): Record<string, unknown> {
  const copy: Record<string, unknown> = { ...row };
  if (stripLabor) {
    delete copy.tipo_mao_de_obra;
    delete copy.valor_mao_de_obra_manual;
  }
  if (stripProduction) {
    delete copy.tempo_fixo_ativo_min;
    delete copy.tempo_ativo_por_unidade_min;
    delete copy.tempo_descanso_min;
  }
  return copy;
}

function stripOptionalSettingsCols<T extends Record<string, unknown>>(
  row: T,
  stripLabor: boolean,
  stripProduction: boolean
): Record<string, unknown> {
  const copy: Record<string, unknown> = { ...row };
  if (stripLabor) {
    delete copy.mao_de_obra_simples;
    delete copy.mao_de_obra_comum;
    delete copy.mao_de_obra_especial;
  }
  if (stripProduction) {
    delete copy.atalhos_producao;
  }
  return copy;
}

function parseLaborLevel(raw: unknown): LaborLevelKey {
  const val = String(raw ?? '').trim().toLowerCase();
  if (val === 'simples' || val === 'comum' || val === 'especial' || val === 'manual') {
    return val;
  }
  return 'global';
}

function mapRecipeToRow(recipe: Recipe, effectiveLaborRate: number) {
  const laborLevel =
    recipe.laborLevel === 'simples' ||
    recipe.laborLevel === 'comum' ||
    recipe.laborLevel === 'especial' ||
    recipe.laborLevel === 'manual'
      ? recipe.laborLevel
      : null;

  return {
    id: isValidUuid(recipe.id) ? recipe.id : newUuid(),
    nome: recipe.name,
    categoria: recipe.category || 'Doces Finos',
    is_subreceita: Boolean(recipe.isSubrecipe),
    rendimento: recipe.yieldQty > 0 ? recipe.yieldQty : 1,
    unidade_rendimento: recipe.yieldUnit || 'un',
    tempo_preparo_min: Math.round(recipe.prepTimeMinutes || 0),
    tempo_fixo_ativo_min:
      recipe.fixedActiveMinutes != null && Number.isFinite(recipe.fixedActiveMinutes)
        ? Math.max(0, recipe.fixedActiveMinutes)
        : null,
    tempo_ativo_por_unidade_min:
      recipe.activeMinutesPerUnit != null && Number.isFinite(recipe.activeMinutesPerUnit)
        ? Math.max(0, recipe.activeMinutesPerUnit)
        : null,
    tempo_descanso_min:
      recipe.restMinutes != null && Number.isFinite(recipe.restMinutes)
        ? Math.max(0, recipe.restMinutes)
        : null,
    nivel_operacional: recipe.operationalLevel || 'moderada',
    custo_op_manual: Number.isFinite(recipe.manualOperationalRate) ? recipe.manualOperationalRate : 0,
    tipo_mao_de_obra: laborLevel,
    valor_mao_de_obra_manual:
      laborLevel === 'manual' && Number.isFinite(recipe.manualLaborRate)
        ? Math.max(0, recipe.manualLaborRate as number)
        : null,
    mao_de_obra: Number(
      (effectiveLaborRate * (Math.max(0, recipe.prepTimeMinutes || 0) / 60)).toFixed(2)
    ),
    margem:
      typeof recipe.profitPercent === 'number' && Number.isFinite(recipe.profitPercent)
        ? Math.max(0, recipe.profitPercent)
        : 70,
    preco_atual: Number.isFinite(recipe.currentRetailPrice) ? recipe.currentRetailPrice : 0,
    preco_atacado: Number.isFinite(recipe.currentWholesalePrice) ? recipe.currentWholesalePrice : 0,
    perda_percent: Number.isFinite(recipe.wastePercent) ? recipe.wastePercent : 0,
    entrega_por_unidade: Number.isFinite(recipe.deliveryCostPerUnit) ? recipe.deliveryCostPerUnit : 0,
    taxa_pagamento_percent: Number.isFinite(recipe.paymentFeePercent) ? recipe.paymentFeePercent : 0,
    foto_url: recipe.photoUrl || null,
    modo_preparo: recipe.instructions || null,
    observacoes: recipe.notes || null,
    ativa: true,
    is_example: Boolean(recipe.isExample),
    updated_at: new Date().toISOString(),
  };
}

function mapSettingsToRow(settings: Settings) {
  const globalRate =
    settings.monthlyWorkHours > 0
      ? settings.desiredMonthlyIncome / settings.monthlyWorkHours
      : settings.hourlyLaborRate || 25;

  return {
    id: 1,
    custo_leve: settings.operationalLevels.leve,
    custo_moderada: settings.operationalLevels.moderada,
    custo_intensa: settings.operationalLevels.intensa,
    margens: settings.defaultMargins,
    atalhos_producao:
      Array.isArray(settings.productionShortcuts) && settings.productionShortcuts.length > 0
        ? settings.productionShortcuts
        : null,
    renda_desejada: settings.desiredMonthlyIncome,
    horas_mes: settings.monthlyWorkHours,
    mao_de_obra_simples: Number.isFinite(settings.laborRates?.simples)
      ? Math.max(0, settings.laborRates!.simples)
      : globalRate,
    mao_de_obra_comum: Number.isFinite(settings.laborRates?.comum)
      ? Math.max(0, settings.laborRates!.comum)
      : globalRate,
    mao_de_obra_especial: Number.isFinite(settings.laborRates?.especial)
      ? Math.max(0, settings.laborRates!.especial)
      : globalRate,
    nome_negocio: settings.businessName || 'Flor de Baunilha',
    updated_at: new Date().toISOString(),
  };
}

export interface LoadNormalizedResult {
  data: AppData | null;
  migrated: boolean;
  tablesReady: boolean;
  updatedAt: string | null;
  error: string | null;
}

/**
 * Ensures all records inside `source` have valid UUIDs and consistent FK references.
 */
function remapDataToUuids(source: AppData): {
  data: AppData;
  ingIdMap: Map<string, string>;
  recIdMap: Map<string, string>;
} {
  const ingIdMap = new Map<string, string>();
  const recIdMap = new Map<string, string>();

  const ingredients: Ingredient[] = source.ingredients.map((ing) => {
    const targetId = isValidUuid(ing.id) ? ing.id : newUuid();
    ingIdMap.set(ing.id, targetId);
    return { ...ing, id: targetId };
  });

  const recipesWithIds = source.recipes.map((rec) => {
    const targetId = isValidUuid(rec.id) ? rec.id : newUuid();
    recIdMap.set(rec.id, targetId);
    return { ...rec, id: targetId };
  });

  const recipes: Recipe[] = recipesWithIds.map((rec) => ({
    ...rec,
    ingredients: rec.ingredients
      .map((line) => ({
        ...line,
        ingredientId: ingIdMap.get(line.ingredientId) ?? line.ingredientId,
      }))
      .filter((line) => isValidUuid(line.ingredientId)),
    packaging: rec.packaging
      .map((line) => ({
        ...line,
        ingredientId: ingIdMap.get(line.ingredientId) ?? line.ingredientId,
      }))
      .filter((line) => isValidUuid(line.ingredientId)),
    subrecipes: rec.subrecipes
      .map((line) => ({
        ...line,
        recipeId: recIdMap.get(line.recipeId) ?? line.recipeId,
      }))
      .filter((line) => isValidUuid(line.recipeId)),
  }));

  return {
    data: { ...source, ingredients, recipes },
    ingIdMap,
    recIdMap,
  };
}

/**
 * Writes a full AppData snapshot into the normalized tables (used strictly for
 * one-time migration from `flor_calculadora`, first-time account seed, JSON import, or reset).
 */
async function writeSnapshotToTables(
  config: SupabaseConfig,
  raw: AppData,
  userEmail: string
): Promise<{ data: AppData; error: string | null }> {
  const client = getSupabaseClient(config);
  if (!client) return { data: raw, error: 'Supabase não configurado.' };

  const { data } = remapDataToUuids(raw);

  const ingRows = data.ingredients
    .filter((i) => i.category === 'ingrediente')
    .map(mapIngredientToRow);
  const embRows = data.ingredients
    .filter((i) => i.category === 'embalagem')
    .map(mapIngredientToRow);

  if (ingRows.length > 0) {
    const { error } = await client.from('ingredientes').upsert(ingRows, { onConflict: 'id' });
    if (error) return { data, error: `ingredientes: ${error.message}` };
  }

  if (embRows.length > 0) {
    const { error } = await client.from('embalagens').upsert(embRows, { onConflict: 'id' });
    if (error) return { data, error: `embalagens: ${error.message}` };
  }

  const recipeRows = data.recipes.map((r) =>
    mapRecipeToRow(r, getRecipeLaborRate(r, data.settings))
  );
  if (recipeRows.length > 0) {
    let { error } = await client.from('receitas').upsert(recipeRows, { onConflict: 'id' });
    let strippedLabor = false;
    let strippedProduction = false;
    while (error) {
      const needLabor = !strippedLabor && isMissingLaborColumnError(error.message);
      const needProd = !strippedProduction && isMissingProductionColumnError(error.message);
      if (!needLabor && !needProd) break;
      if (needLabor) strippedLabor = true;
      if (needProd) strippedProduction = true;
      const fallbackRows = recipeRows.map((row) =>
        stripOptionalRecipeCols(row, strippedLabor, strippedProduction)
      );
      ({ error } = await client.from('receitas').upsert(fallbackRows, { onConflict: 'id' }));
    }
    if (error) return { data, error: `receitas: ${error.message}` };
  }

  const itemRows: Array<{
    receita_id: string;
    tipo: 'ingrediente' | 'embalagem' | 'subreceita';
    ingrediente_id: string | null;
    embalagem_id: string | null;
    subreceita_id: string | null;
    quantidade: number;
    unidade: string | null;
  }> = [];

  const validIngIds = new Set(ingRows.map((i) => i.id));
  const validEmbIds = new Set(embRows.map((e) => e.id));
  const validRecIds = new Set(recipeRows.map((r) => r.id));

  for (const r of data.recipes) {
    for (const line of r.ingredients) {
      if (validIngIds.has(line.ingredientId)) {
        itemRows.push({
          receita_id: r.id,
          tipo: 'ingrediente',
          ingrediente_id: line.ingredientId,
          embalagem_id: null,
          subreceita_id: null,
          quantidade: line.qty,
          unidade: toDbUnit(line.unit),
        });
      } else if (validEmbIds.has(line.ingredientId)) {
        itemRows.push({
          receita_id: r.id,
          tipo: 'embalagem',
          ingrediente_id: null,
          embalagem_id: line.ingredientId,
          subreceita_id: null,
          quantidade: line.qty,
          unidade: toDbUnit(line.unit),
        });
      }
    }

    for (const line of r.packaging) {
      if (validEmbIds.has(line.ingredientId)) {
        itemRows.push({
          receita_id: r.id,
          tipo: 'embalagem',
          ingrediente_id: null,
          embalagem_id: line.ingredientId,
          subreceita_id: null,
          quantidade: line.qty,
          unidade: toDbUnit(line.unit),
        });
      } else if (validIngIds.has(line.ingredientId)) {
        itemRows.push({
          receita_id: r.id,
          tipo: 'ingrediente',
          ingrediente_id: line.ingredientId,
          embalagem_id: null,
          subreceita_id: null,
          quantidade: line.qty,
          unidade: toDbUnit(line.unit),
        });
      }
    }

    for (const sub of r.subrecipes) {
      if (validRecIds.has(sub.recipeId)) {
        itemRows.push({
          receita_id: r.id,
          tipo: 'subreceita',
          ingrediente_id: null,
          embalagem_id: null,
          subreceita_id: sub.recipeId,
          quantidade: sub.qty,
          unidade: 'un',
        });
      }
    }
  }

  if (itemRows.length > 0) {
    const { error } = await client.from('receita_itens').insert(itemRows);
    if (error) return { data, error: `receita_itens: ${error.message}` };
  }

  // Price history rows
  const histRows: Array<{
    ingrediente_id: string | null;
    embalagem_id: string | null;
    preco_antigo: number;
    preco_novo: number;
    quantidade_pacote: number;
    unidade: string;
    fornecedor: string | null;
    alterado_por: string;
    created_at: string;
  }> = [];

  for (const ing of data.ingredients) {
    const isPkg = ing.category === 'embalagem';
    for (const entry of ing.priceHistory || []) {
      const isoDate = entry.date && entry.date.length >= 10
        ? new Date(`${entry.date.slice(0, 10)}T12:00:00Z`).toISOString()
        : new Date().toISOString();
      histRows.push({
        ingrediente_id: isPkg ? null : ing.id,
        embalagem_id: isPkg ? ing.id : null,
        preco_antigo: entry.price,
        preco_novo: ing.packagePrice,
        quantidade_pacote: entry.packageQty,
        unidade: toDbUnit(entry.unit),
        fornecedor: entry.supplier || ing.supplier || null,
        alterado_por: userEmail,
        created_at: isoDate,
      });
    }
  }

  if (histRows.length > 0) {
    const { error } = await client.from('historico_precos').insert(histRows);
    if (error) return { data, error: `historico_precos: ${error.message}` };
  }

  const cfgRow = mapSettingsToRow(data.settings);
  let { error: cfgErr } = await client
    .from('configuracoes')
    .upsert(cfgRow, { onConflict: 'id' });
  let cfgStrippedLabor = false;
  let cfgStrippedProd = false;
  while (cfgErr) {
    const needLabor = !cfgStrippedLabor && isMissingLaborColumnError(cfgErr.message);
    const needProd = !cfgStrippedProd && isMissingProductionColumnError(cfgErr.message);
    if (!needLabor && !needProd) break;
    if (needLabor) cfgStrippedLabor = true;
    if (needProd) cfgStrippedProd = true;
    ({ error: cfgErr } = await client
      .from('configuracoes')
      .upsert(stripOptionalSettingsCols(cfgRow, cfgStrippedLabor, cfgStrippedProd), {
        onConflict: 'id',
      }));
  }
  if (cfgErr) return { data, error: `configuracoes: ${cfgErr.message}` };

  return { data, error: null };
}

/**
 * Reads all 6 relational tables and reconstructs AppData.
 * If the tables exist and are completely empty, migrates safely from `flor_calculadora`
 * WITHOUT modifying or deleting `flor_calculadora`.
 */
export async function loadNormalizedData(
  config: SupabaseConfig,
  userEmail: string
): Promise<LoadNormalizedResult> {
  const client = getSupabaseClient(config);
  if (!client) {
    return { data: null, migrated: false, tablesReady: false, updatedAt: null, error: 'Supabase não configurado.' };
  }

  try {
    const [ingRes, embRes, recRes, itemsRes, histRes, cfgRes] = await Promise.all([
      client.from('ingredientes').select('*').order('nome', { ascending: true }),
      client.from('embalagens').select('*').order('nome', { ascending: true }),
      client.from('receitas').select('*').order('created_at', { ascending: false }),
      client.from('receita_itens').select('*'),
      client.from('historico_precos').select('*').order('created_at', { ascending: false }),
      client.from('configuracoes').select('*').eq('id', 1).maybeSingle(),
    ]);

    // Check if any table doesn't exist yet (SQL not executed) -> gracefully fall back to legacy JSON
    const firstMissing = [ingRes.error, embRes.error, recRes.error, itemsRes.error, histRes.error, cfgRes.error].find(
      isMissingTableError
    );

    if (firstMissing) {
      const legacy = await fetchRemoteData(config);
      if (legacy.error) {
        return { data: null, migrated: false, tablesReady: false, updatedAt: null, error: legacy.error };
      }
      return {
        data: legacy.row?.data ?? createSeedData(),
        migrated: false,
        tablesReady: false,
        updatedAt: legacy.row?.updated_at ?? null,
        error: null,
      };
    }

    const firstError =
      ingRes.error || embRes.error || recRes.error || itemsRes.error || histRes.error || cfgRes.error;
    if (firstError) {
      return { data: null, migrated: false, tablesReady: true, updatedAt: null, error: firstError.message };
    }

    const ingRows = (ingRes.data ?? []) as Array<Record<string, unknown>>;
    const embRows = (embRes.data ?? []) as Array<Record<string, unknown>>;
    const recRows = (recRes.data ?? []) as Array<Record<string, unknown>>;
    const itemRows = (itemsRes.data ?? []) as Array<Record<string, unknown>>;
    const histRows = (histRes.data ?? []) as Array<Record<string, unknown>>;
    const cfgRow = cfgRes.data as Record<string, unknown> | null;

    // Empty relational tables (and no configuracoes row yet) -> run safe one-time migration from `flor_calculadora` (never twice!)
    if (ingRows.length === 0 && embRows.length === 0 && recRows.length === 0 && !cfgRow) {
      const legacy = await fetchRemoteData(config);
      if (!legacy.error && legacy.row?.data) {
        const migratedRes = await writeSnapshotToTables(config, legacy.row.data, userEmail);
        if (migratedRes.error) {
          return {
            data: null,
            migrated: false,
            tablesReady: true,
            updatedAt: null,
            error: `Erro na migração automática: ${migratedRes.error}`,
          };
        }
        return {
          data: migratedRes.data,
          migrated: true,
          tablesReady: true,
          updatedAt: new Date().toISOString(),
          error: null,
        };
      }

      // Brand-new account with empty tables and empty legacy row -> seed marked fictional examples
      const seed = createSeedData();
      const seededRes = await writeSnapshotToTables(config, seed, userEmail);
      if (seededRes.error) {
        return {
          data: null,
          migrated: false,
          tablesReady: true,
          updatedAt: null,
          error: seededRes.error,
        };
      }
      return {
        data: seededRes.data,
        migrated: false,
        tablesReady: true,
        updatedAt: new Date().toISOString(),
        error: null,
      };
    }

    // Group price history by ingredient_id / embalagem_id
    const histByIng = new Map<string, PriceHistoryEntry[]>();
    const histByEmb = new Map<string, PriceHistoryEntry[]>();
    for (const h of histRows) {
      const entry: PriceHistoryEntry = {
        date: String(h.created_at ?? '').slice(0, 10),
        price: toNum(h.preco_antigo, 0),
        packageQty: toNum(h.quantidade_pacote, 1),
        unit: fromDbUnit(h.unidade ?? 'un'),
        supplier: h.fornecedor ? String(h.fornecedor) : undefined,
      };
      if (h.ingrediente_id) {
        const k = String(h.ingrediente_id);
        histByIng.set(k, [...(histByIng.get(k) ?? []), entry]);
      } else if (h.embalagem_id) {
        const k = String(h.embalagem_id);
        histByEmb.set(k, [...(histByEmb.get(k) ?? []), entry]);
      }
    }

    const ingredients: Ingredient[] = [
      ...ingRows.map((row) => {
        const id = String(row.id);
        return {
          id,
          name: String(row.nome ?? ''),
          category: 'ingrediente' as const,
          packageQty: toNum(row.quantidade_pacote, 1),
          packageUnit: fromDbUnit(row.unidade),
          packagePrice: toNum(row.preco, 0),
          supplier: String(row.fornecedor ?? ''),
          notes: String(row.observacoes ?? ''),
          lastPurchaseDate: String(row.ultima_compra ?? row.updated_at ?? '').slice(0, 10),
          active: row.ativo !== false,
          isExample: Boolean(row.is_example),
          priceHistory: histByIng.get(id) ?? [],
        };
      }),
      ...embRows.map((row) => {
        const id = String(row.id);
        return {
          id,
          name: String(row.nome ?? ''),
          category: 'embalagem' as const,
          packageQty: toNum(row.quantidade_pacote, 1),
          packageUnit: fromDbUnit(row.unidade),
          packagePrice: toNum(row.preco, 0),
          supplier: String(row.fornecedor ?? ''),
          notes: String(row.observacoes ?? ''),
          lastPurchaseDate: String(row.ultima_compra ?? row.updated_at ?? '').slice(0, 10),
          active: row.ativo !== false,
          isExample: Boolean(row.is_example),
          priceHistory: histByEmb.get(id) ?? [],
        };
      }),
    ];

    // Group recipe items
    const itemsByRecipe = new Map<
      string,
      {
        ingredients: RecipeIngredientItem[];
        packaging: RecipeIngredientItem[];
        subrecipes: RecipeSubrecipeItem[];
      }
    >();

    for (const item of itemRows) {
      const rid = String(item.receita_id ?? '');
      if (!rid) continue;
      const bucket = itemsByRecipe.get(rid) ?? {
        ingredients: [],
        packaging: [],
        subrecipes: [],
      };
      const tipo = String(item.tipo ?? 'ingrediente');
      const qty = toNum(item.quantidade, 0);
      const unit = fromDbUnit(item.unidade ?? 'un');

      if (tipo === 'ingrediente' && item.ingrediente_id) {
        bucket.ingredients.push({ ingredientId: String(item.ingrediente_id), qty, unit });
      } else if (tipo === 'embalagem' && item.embalagem_id) {
        bucket.packaging.push({ ingredientId: String(item.embalagem_id), qty, unit });
      } else if (tipo === 'subreceita' && item.subreceita_id) {
        bucket.subrecipes.push({ recipeId: String(item.subreceita_id), qty });
      }
      itemsByRecipe.set(rid, bucket);
    }

    const recipes: Recipe[] = recRows.map((row) => {
      const id = String(row.id);
      const bucket = itemsByRecipe.get(id) ?? {
        ingredients: [],
        packaging: [],
        subrecipes: [],
      };
      return {
        id,
        name: String(row.nome ?? ''),
        category: String(row.categoria ?? 'Doces Finos'),
        isSubrecipe: Boolean(row.is_subreceita),
        yieldQty: toNum(row.rendimento, 1),
        yieldUnit: String(row.unidade_rendimento ?? 'un'),
        prepTimeMinutes: toNum(row.tempo_preparo_min, 60),
        fixedActiveMinutes:
          row.tempo_fixo_ativo_min != null
            ? Math.max(0, toNum(row.tempo_fixo_ativo_min, 0))
            : null,
        activeMinutesPerUnit:
          row.tempo_ativo_por_unidade_min != null
            ? Math.max(0, toNum(row.tempo_ativo_por_unidade_min, 0))
            : null,
        restMinutes:
          row.tempo_descanso_min != null
            ? Math.max(0, toNum(row.tempo_descanso_min, 0))
            : null,
        operationalLevel: (String(row.nivel_operacional ?? 'moderada') as OperationalLevelKey) || 'moderada',
        manualOperationalRate: toNum(row.custo_op_manual, 8),
        laborLevel: parseLaborLevel(row.tipo_mao_de_obra),
        manualLaborRate:
          row.valor_mao_de_obra_manual != null
            ? Math.max(0, toNum(row.valor_mao_de_obra_manual, 0))
            : null,
        wastePercent: toNum(row.perda_percent, 0),
        deliveryCostPerUnit: toNum(row.entrega_por_unidade, 0),
        paymentFeePercent: toNum(row.taxa_pagamento_percent, 0),
        profitPercent: row.margem != null ? Math.max(0, toNum(row.margem, 70)) : 70,
        currentRetailPrice: toNum(row.preco_atual, 0),
        currentWholesalePrice: toNum(row.preco_atacado, 0),
        photoUrl: String(row.foto_url ?? ''),
        instructions: String(row.modo_preparo ?? ''),
        notes: String(row.observacoes ?? ''),
        isExample: Boolean(row.is_example),
        ingredients: bucket.ingredients,
        packaging: bucket.packaging,
        subrecipes: bucket.subrecipes,
        updatedAt: String(row.updated_at ?? new Date().toISOString()),
      };
    });

    const desiredIncome = cfgRow ? toNum(cfgRow.renda_desejada, 4000) : 4000;
    const workHours = cfgRow ? toNum(cfgRow.horas_mes, 160) : 160;
    const marginsRaw = cfgRow?.margens;
    const defaultMargins: [number, number, number] =
      Array.isArray(marginsRaw) && marginsRaw.length === 3
        ? [toNum(marginsRaw[0], 50), toNum(marginsRaw[1], 70), toNum(marginsRaw[2], 100)]
        : [50, 70, 100];

    const globalRate = workHours > 0 ? desiredIncome / workHours : 25;

    const settings: Settings = {
      businessName: String(cfgRow?.nome_negocio ?? 'Flor de Baunilha'),
      desiredMonthlyIncome: desiredIncome,
      monthlyWorkHours: workHours,
      hourlyLaborRate: globalRate,
      laborRates: {
        simples:
          cfgRow?.mao_de_obra_simples != null
            ? Math.max(0, toNum(cfgRow.mao_de_obra_simples, globalRate))
            : globalRate,
        comum:
          cfgRow?.mao_de_obra_comum != null
            ? Math.max(0, toNum(cfgRow.mao_de_obra_comum, globalRate))
            : globalRate,
        especial:
          cfgRow?.mao_de_obra_especial != null
            ? Math.max(0, toNum(cfgRow.mao_de_obra_especial, globalRate))
            : globalRate,
      },
      operationalLevels: {
        leve: cfgRow ? toNum(cfgRow.custo_leve, 4.5) : 4.5,
        moderada: cfgRow ? toNum(cfgRow.custo_moderada, 8.0) : 8.0,
        intensa: cfgRow ? toNum(cfgRow.custo_intensa, 14.0) : 14.0,
      },
      defaultMargins,
      productionShortcuts: Array.isArray(cfgRow?.atalhos_producao)
        ? cfgRow.atalhos_producao
            .map((v) => toNum(v, 0))
            .filter((n) => Number.isFinite(n) && n > 0)
        : undefined,
    };

    return {
      data: {
        version: DATA_SCHEMA_VERSION,
        ingredients,
        recipes,
        settings,
      },
      migrated: false,
      tablesReady: true,
      updatedAt: String(cfgRow?.updated_at ?? new Date().toISOString()),
      error: null,
    };
  } catch (err) {
    return {
      data: null,
      migrated: false,
      tablesReady: true,
      updatedAt: null,
      error: err instanceof Error ? err.message : 'Erro ao conectar às tabelas do Supabase.',
    };
  }
}

export async function upsertIngredientRow(
  config: SupabaseConfig,
  item: Ingredient,
  isNew: boolean,
  original: Ingredient | null,
  userEmail: string
): Promise<{ ok: boolean; error: string | null }> {
  const client = getSupabaseClient(config);
  if (!client) return { ok: false, error: 'Supabase não configurado.' };

  const table = getTableForCategory(item.category);
  const row = mapIngredientToRow(item);

  // If category changed between ingrediente <-> embalagem, move FK references and remove old row
  const changingCategory = !isNew && original && original.category !== item.category;
  const { error } = await client.from(table).upsert(row, { onConflict: 'id' });
  if (error) return { ok: false, error: error.message };

  if (changingCategory && original) {
    const oldTable = getTableForCategory(original.category);
    const oldIsPkg = original.category === 'embalagem';
    const newIsPkg = item.category === 'embalagem';

    const { error: moveRefErr } = await client
      .from('receita_itens')
      .update({
        tipo: newIsPkg ? 'embalagem' : 'ingrediente',
        ingrediente_id: newIsPkg ? null : row.id,
        embalagem_id: newIsPkg ? row.id : null,
      })
      .eq(oldIsPkg ? 'embalagem_id' : 'ingrediente_id', original.id);
    if (moveRefErr) return { ok: false, error: moveRefErr.message };

    const { error: moveHistErr } = await client
      .from('historico_precos')
      .update({
        ingrediente_id: newIsPkg ? null : row.id,
        embalagem_id: newIsPkg ? row.id : null,
      })
      .eq(oldIsPkg ? 'embalagem_id' : 'ingrediente_id', original.id);
    if (moveHistErr) return { ok: false, error: moveHistErr.message };

    const { error: delOldErr } = await client.from(oldTable).delete().eq('id', original.id);
    if (delOldErr) return { ok: false, error: delOldErr.message };
  }

  const priceOrPackChanged =
    !isNew &&
    original &&
    (Math.abs(original.packagePrice - item.packagePrice) >= 0.005 ||
      original.packageQty !== item.packageQty ||
      original.packageUnit !== item.packageUnit);

  if (priceOrPackChanged && original) {
    const isPkg = item.category === 'embalagem';
    const { error: histErr } = await client.from('historico_precos').insert({
      ingrediente_id: isPkg ? null : row.id,
      embalagem_id: isPkg ? row.id : null,
      preco_antigo: original.packagePrice,
      preco_novo: item.packagePrice,
      quantidade_pacote: original.packageQty,
      unidade: toDbUnit(original.packageUnit),
      fornecedor: original.supplier || null,
      alterado_por: userEmail,
    });
    if (histErr) return { ok: false, error: histErr.message };
  }

  return { ok: true, error: null };
}

export async function deleteIngredientRow(
  config: SupabaseConfig,
  item: Ingredient
): Promise<{ ok: boolean; error: string | null }> {
  const client = getSupabaseClient(config);
  if (!client) return { ok: false, error: 'Supabase não configurado.' };

  const isPkg = item.category === 'embalagem';
  const fkCol = isPkg ? 'embalagem_id' : 'ingrediente_id';
  const table = getTableForCategory(item.category);

  const { error: refErr } = await client.from('receita_itens').delete().eq(fkCol, item.id);
  if (refErr) return { ok: false, error: refErr.message };

  const { error } = await client.from(table).delete().eq('id', item.id);
  if (error) return { ok: false, error: error.message };

  return { ok: true, error: null };
}

export async function upsertRecipeRow(
  config: SupabaseConfig,
  recipe: Recipe,
  allIngredients: Ingredient[],
  hourlyRate: number
): Promise<{ ok: boolean; id?: string; error: string | null }> {
  const client = getSupabaseClient(config);
  if (!client) return { ok: false, error: 'Supabase não configurado.' };

  const row = mapRecipeToRow(recipe, hourlyRate);
  let { error: recErr } = await client.from('receitas').upsert(row, { onConflict: 'id' });
  let strippedLabor = false;
  let strippedProduction = false;
  while (recErr) {
    const needLabor = !strippedLabor && isMissingLaborColumnError(recErr.message);
    const needProd = !strippedProduction && isMissingProductionColumnError(recErr.message);
    if (!needLabor && !needProd) break;

    if (needLabor && row.tipo_mao_de_obra != null) {
      return {
        ok: false,
        error:
          'Execute o SQL supabase/mao_de_obra_por_receita.sql no Supabase para salvar a mão de obra individual da receita.',
      };
    }

    const hasProdValues =
      row.tempo_fixo_ativo_min != null ||
      row.tempo_ativo_por_unidade_min != null ||
      row.tempo_descanso_min != null;
    if (needProd && hasProdValues) {
      return {
        ok: false,
        error:
          'Execute o SQL supabase/producao_por_quantidade.sql no Supabase para salvar os tempos de produção da receita.',
      };
    }

    if (needLabor) strippedLabor = true;
    if (needProd) strippedProduction = true;
    ({ error: recErr } = await client
      .from('receitas')
      .upsert(stripOptionalRecipeCols(row, strippedLabor, strippedProduction), {
        onConflict: 'id',
      }));
  }
  if (recErr) return { ok: false, error: recErr.message };

  // Replace only this recipe's items
  const { error: delErr } = await client.from('receita_itens').delete().eq('receita_id', row.id);
  if (delErr) return { ok: false, error: delErr.message };

  const catMap = new Map(allIngredients.map((i) => [i.id, i.category]));
  const itemsToInsert: Array<{
    receita_id: string;
    tipo: 'ingrediente' | 'embalagem' | 'subreceita';
    ingrediente_id: string | null;
    embalagem_id: string | null;
    subreceita_id: string | null;
    quantidade: number;
    unidade: string | null;
  }> = [];

  for (const line of recipe.ingredients) {
    const isPkg = catMap.get(line.ingredientId) === 'embalagem';
    itemsToInsert.push({
      receita_id: row.id,
      tipo: isPkg ? 'embalagem' : 'ingrediente',
      ingrediente_id: isPkg ? null : line.ingredientId,
      embalagem_id: isPkg ? line.ingredientId : null,
      subreceita_id: null,
      quantidade: line.qty,
      unidade: toDbUnit(line.unit),
    });
  }

  for (const line of recipe.packaging) {
    const isPkg = catMap.get(line.ingredientId) !== 'ingrediente';
    itemsToInsert.push({
      receita_id: row.id,
      tipo: isPkg ? 'embalagem' : 'ingrediente',
      ingrediente_id: isPkg ? null : line.ingredientId,
      embalagem_id: isPkg ? line.ingredientId : null,
      subreceita_id: null,
      quantidade: line.qty,
      unidade: toDbUnit(line.unit),
    });
  }

  for (const sub of recipe.subrecipes) {
    itemsToInsert.push({
      receita_id: row.id,
      tipo: 'subreceita',
      ingrediente_id: null,
      embalagem_id: null,
      subreceita_id: sub.recipeId,
      quantidade: sub.qty,
      unidade: 'un',
    });
  }

  if (itemsToInsert.length > 0) {
    const { error: insErr } = await client.from('receita_itens').insert(itemsToInsert);
    if (insErr) return { ok: false, error: insErr.message };
  }

  return { ok: true, id: row.id, error: null };
}

export async function deleteRecipeRow(
  config: SupabaseConfig,
  recipeId: string
): Promise<{ ok: boolean; error: string | null }> {
  const client = getSupabaseClient(config);
  if (!client) return { ok: false, error: 'Supabase não configurado.' };

  const { error: subErr } = await client.from('receita_itens').delete().eq('subreceita_id', recipeId);
  if (subErr) return { ok: false, error: subErr.message };

  const { error } = await client.from('receitas').delete().eq('id', recipeId);
  if (error) return { ok: false, error: error.message };

  return { ok: true, error: null };
}

export async function saveSettingsRow(
  config: SupabaseConfig,
  settings: Settings
): Promise<{ ok: boolean; error: string | null }> {
  const client = getSupabaseClient(config);
  if (!client) return { ok: false, error: 'Supabase não configurado.' };

  const fullRow = mapSettingsToRow(settings);
  let { error } = await client
    .from('configuracoes')
    .upsert(fullRow, { onConflict: 'id' });

  let strippedLabor = false;
  let strippedProduction = false;
  while (error) {
    const needLabor = !strippedLabor && isMissingLaborColumnError(error.message);
    const needProd = !strippedProduction && isMissingProductionColumnError(error.message);
    if (!needLabor && !needProd) break;
    if (needLabor) strippedLabor = true;
    if (needProd) strippedProduction = true;
    ({ error } = await client
      .from('configuracoes')
      .upsert(stripOptionalSettingsCols(fullRow, strippedLabor, strippedProduction), {
        onConflict: 'id',
      }));
    if (!error) {
      if (strippedProduction) {
        return {
          ok: false,
          error:
            'Execute o SQL supabase/producao_por_quantidade.sql no Supabase para salvar os atalhos de produção.',
        };
      }
      return {
        ok: false,
        error:
          'Execute o SQL supabase/mao_de_obra_por_receita.sql no Supabase para salvar as tarifas simples, comum e especial.',
      };
    }
  }

  if (error) return { ok: false, error: error.message };
  return { ok: true, error: null };
}

export async function saveBatchPrices(
  config: SupabaseConfig,
  changes: BatchPriceChange[],
  userEmail: string
): Promise<{ ok: boolean; updatedCount: number; historyCount: number; error: string | null }> {
  const client = getSupabaseClient(config);
  if (!client) return { ok: false, updatedCount: 0, historyCount: 0, error: 'Supabase não configurado.' };

  const historyRows: Array<{
    ingrediente_id: string | null;
    embalagem_id: string | null;
    preco_antigo: number;
    preco_novo: number;
    quantidade_pacote: number;
    unidade: string;
    fornecedor: string | null;
    alterado_por: string;
  }> = [];

  for (const { original, updated } of changes) {
    const table = getTableForCategory(updated.category);
    const { error } = await client
      .from(table)
      .update({
        nome: updated.name,
        unidade: toDbUnit(updated.packageUnit),
        quantidade_pacote: updated.packageQty > 0 ? updated.packageQty : 1,
        preco: Number.isFinite(updated.packagePrice) ? updated.packagePrice : 0,
        fornecedor: updated.supplier || null,
        ultima_compra:
          Math.abs(original.packagePrice - updated.packagePrice) >= 0.005
            ? new Date().toISOString().slice(0, 10)
            : updated.lastPurchaseDate || null,
        is_example: false,
        updated_at: new Date().toISOString(),
      })
      .eq('id', updated.id);

    if (error) {
      return {
        ok: false,
        updatedCount: 0,
        historyCount: 0,
        error: `Erro ao salvar "${updated.name}": ${error.message}`,
      };
    }

    if (Math.abs(original.packagePrice - updated.packagePrice) >= 0.005) {
      const isPkg = updated.category === 'embalagem';
      historyRows.push({
        ingrediente_id: isPkg ? null : updated.id,
        embalagem_id: isPkg ? updated.id : null,
        preco_antigo: original.packagePrice,
        preco_novo: updated.packagePrice,
        quantidade_pacote: original.packageQty,
        unidade: toDbUnit(original.packageUnit),
        fornecedor: original.supplier || null,
        alterado_por: userEmail,
      });
    }
  }

  if (historyRows.length > 0) {
    const { error: histErr } = await client.from('historico_precos').insert(historyRows);
    if (histErr) {
      return {
        ok: false,
        updatedCount: changes.length,
        historyCount: 0,
        error: `Preços atualizados, mas falha ao gravar histórico: ${histErr.message}`,
      };
    }
  }

  return {
    ok: true,
    updatedCount: changes.length,
    historyCount: historyRows.length,
    error: null,
  };
}

export async function replaceAllInTables(
  config: SupabaseConfig,
  nextData: AppData,
  userEmail: string
): Promise<{ data: AppData; error: string | null }> {
  const client = getSupabaseClient(config);
  if (!client) return { data: nextData, error: 'Supabase não configurado.' };

  // Clear dependent tables before parents
  const tablesToClear = [
    'receita_itens',
    'historico_precos',
    'receitas',
    'ingredientes',
    'embalagens',
  ] as const;

  for (const tbl of tablesToClear) {
    const { error } = await client
      .from(tbl)
      .delete()
      .neq('id', '00000000-0000-0000-0000-000000000000');
    if (error) return { data: nextData, error: `Erro ao limpar ${tbl}: ${error.message}` };
  }

  return writeSnapshotToTables(config, nextData, userEmail);
}
