import { calculateRecipeBreakdown, getOperationalRate } from './calc';
import { buildProductionDeductionPlan, convertUnitQty } from './stock';
import type {
  Ingredient,
  Recipe,
  RecipeCostBreakdown,
  Settings,
  StockDeductionLine,
  Unit,
} from '../types';

export const DEFAULT_PRODUCTION_SHORTCUTS: number[] = [12, 24, 48, 96];

export const DEFAULT_PIE_PORTION_SHORTCUTS: number[] = [6, 10, 12, 16, 24];

export interface PieSizePreset {
  id: string;
  label: string;
  diameterCm: number;
  portions: number;
  description: string;
}

export const PIE_SIZE_PRESETS: PieSizePreset[] = [
  { id: 'p', label: 'P', diameterCm: 15, portions: 6, description: 'Aro 15 cm' },
  { id: 'm', label: 'M', diameterCm: 20, portions: 10, description: 'Aro 20 cm' },
  { id: 'g', label: 'G', diameterCm: 25, portions: 16, description: 'Aro 25 cm' },
  { id: 'gg', label: 'GG', diameterCm: 30, portions: 24, description: 'Aro 30 cm' },
];

export interface ScaledProductionItemLine {
  ingredientId: string;
  itemType: 'ingrediente' | 'embalagem';
  name: string;
  baseQty: number;
  scaledQty: number;
  unit: Unit;
  catalogUnit: Unit;
  stockAvailableInRecipeUnit: number | null;
  stockAvailableInCatalogUnit: number;
  remainingInRecipeUnit: number | null;
  missingQtyInRecipeUnit: number;
  missingQtyInCatalogUnit: number;
  isShortage: boolean;
  incompatibleUnit: boolean;
  missingFromCatalog: boolean;
  unitCostTotal: number;
}

export interface ScaledSubrecipeLine {
  recipeId: string;
  name: string;
  baseQty: number;
  scaledQty: number;
  yieldUnit: string;
  totalCost: number;
  cycleDetected: boolean;
  missing: boolean;
}

export interface ProductionTimeBreakdown {
  usesStructuredTime: boolean;
  fixedActiveMinutes: number;
  activeMinutesPerUnit: number;
  variableActiveMinutes: number;
  activeMinutes: number;
  restMinutes: number;
  totalElapsedMinutes: number;
}

export interface ProductionCostSummary {
  ingredientsRawCost: number;
  subrecipesCost: number;
  wasteCost: number;
  ingredientsWithWasteCost: number;
  packagingCost: number;
  operationalRatePerHour: number;
  operationalCost: number;
  directCost: number; // custo direto = ingredientes + perda + embalagens + operacional
  directUnitCost: number; // directCost / desiredQty
  totalCost: number; // igual a directCost
  unitCost: number; // igual a directUnitCost
  baseBatchCost: number; // custo direto do lote base
  baseUnitCost: number; // custo direto por unidade no lote base
}

export type ProductionSaleChannel = 'varejo' | 'atacado' | 'sugerido70';

export interface ProductionFinancialSummary {
  channel: ProductionSaleChannel;
  channelLabel: string;
  chosenProfitPercent: number;
  hasSalePrice: boolean;
  unitSalePrice: number;
  directCost: number; // custo direto total do lote
  directUnitCost: number; // custo direto por unidade
  totalSale: number;
  deliveryCostTotal: number;
  paymentFeeTotal: number;
  profit: number; // lucro do lote = venda - custo direto - entrega - taxa
  unitProfit: number; // lucro por unidade = profit / desiredQty
  profitMarkupPercent: number; // lucro / custo direto * 100
  profitMarginOnSalePercent: number; // lucro / venda * 100
  belowDirectCost: boolean; // true quando está vendendo abaixo do custo direto
  directCostShortfall: number; // quanto falta para cobrir o custo direto no lote (0 se >= 0)
  minUnitPriceForDirectCost: number; // preço mínimo unitário para cobrir o custo direto (com entrega e taxa)
}

export interface ProductionPlan {
  recipe: Recipe;
  baseYieldQty: number;
  desiredQty: number;
  factor: number;
  factorPercent: number;
  time: ProductionTimeBreakdown;
  costs: ProductionCostSummary;
  financials: ProductionFinancialSummary;
  baseBreakdown: RecipeCostBreakdown;
  ingredientLines: ScaledProductionItemLine[];
  subrecipeLines: ScaledSubrecipeLine[];
  packagingLines: ScaledProductionItemLine[];
  deductionLines: StockDeductionLine[];
  shortageCount: number;
  hasIncompatibleUnit: boolean;
  hasCycle: boolean;
}

export function cleanFloat(value: number, decimals = 4): number {
  if (!Number.isFinite(value)) return 0;
  const rounded = Number(value.toFixed(decimals));
  return Math.abs(rounded) < 1e-9 ? 0 : rounded;
}

/**
 * Checks whether a recipe behaves like a pie/cake (torta/bolo) so the production
 * screen can surface portion/size presets using the recipe's base yield.
 */
export function isPieOrCakeRecipe(recipe: Pick<Recipe, 'category' | 'yieldUnit' | 'name'>): boolean {
  const haystack = `${recipe.category ?? ''} ${recipe.yieldUnit ?? ''} ${recipe.name ?? ''}`
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

  return (
    haystack.includes('torta') ||
    haystack.includes('bolo') ||
    haystack.includes('fatia') ||
    haystack.includes('aro')
  );
}

/**
 * Sanitizes and deduplicates a list of positive shortcut quantities, sorted ascending.
 */
export function normalizeProductionShortcuts(raw: unknown): number[] {
  if (!Array.isArray(raw)) return [...DEFAULT_PRODUCTION_SHORTCUTS];
  const valid = new Set<number>();
  for (const item of raw) {
    const n = typeof item === 'number' ? item : parseFloat(String(item).replace(',', '.'));
    if (Number.isFinite(n) && n > 0 && n <= 100000) {
      valid.add(cleanFloat(n, 2));
    }
  }
  const sorted = Array.from(valid).sort((a, b) => a - b);
  return sorted.length > 0 ? sorted : [...DEFAULT_PRODUCTION_SHORTCUTS];
}

/**
 * Parses a user-entered string like "12, 24, 48, 96" or "12 24 48" into valid shortcuts.
 */
export function parseShortcutsInput(raw: string): number[] {
  const tokens = raw
    .split(/[;\s,]+/)
    .map((t) => t.trim())
    .filter(Boolean);

  const values: number[] = [];
  for (const token of tokens) {
    const n = Number(token.replace(',', '.'));
    if (Number.isFinite(n) && n > 0 && n <= 100000) {
      values.push(cleanFloat(n, 2));
    }
  }

  const unique = Array.from(new Set(values)).sort((a, b) => a - b);
  return unique;
}

/**
 * Returns the shortcut buttons to show for a recipe.
 * Uses user-configured shortcuts from Settings if present; otherwise smart defaults.
 */
export function getEffectiveProductionShortcuts(
  recipe: Pick<Recipe, 'category' | 'yieldUnit' | 'name'>,
  settings: Pick<Settings, 'productionShortcuts'>
): number[] {
  if (Array.isArray(settings.productionShortcuts) && settings.productionShortcuts.length > 0) {
    return normalizeProductionShortcuts(settings.productionShortcuts);
  }
  return isPieOrCakeRecipe(recipe)
    ? [...DEFAULT_PIE_PORTION_SHORTCUTS]
    : [...DEFAULT_PRODUCTION_SHORTCUTS];
}

/**
 * Computes scaled pie/cake yield from pan diameter using area ratio:
 * factor = (targetDiameterCm / baseDiameterCm)^2.
 */
export function computePieQtyFromDiameter(
  baseYieldQty: number,
  baseDiameterCm: number,
  targetDiameterCm: number
): number {
  if (
    !Number.isFinite(baseYieldQty) ||
    baseYieldQty <= 0 ||
    !Number.isFinite(baseDiameterCm) ||
    baseDiameterCm <= 0 ||
    !Number.isFinite(targetDiameterCm) ||
    targetDiameterCm <= 0
  ) {
    return 0;
  }
  const factor = Math.pow(targetDiameterCm / baseDiameterCm, 2);
  return cleanFloat(baseYieldQty * factor, 2);
}

/**
 * Computes active production time and separate rest/wait time.
 *
 * When a recipe has structured times (`fixedActiveMinutes` and/or `activeMinutesPerUnit`),
 * activeMinutes = fixedActiveMinutes + activeMinutesPerUnit * desiredQty.
 * Example (Donuts 48 base): 30 fixed + 2.5 * qty:
 * - 12 donuts -> 60 min
 * - 24 donuts -> 90 min
 * - 48 donuts -> 150 min
 * - 96 donuts -> 270 min
 *
 * Otherwise, falls back to scaling the legacy `prepTimeMinutes` linearly by factor
 * so existing recipes preserve their exact per-unit cost and time behavior.
 *
 * `restMinutes` is always returned separately and NEVER counted as labor or operational time.
 */
export function computeProductionTime(
  recipe: Pick<
    Recipe,
    'yieldQty' | 'prepTimeMinutes' | 'fixedActiveMinutes' | 'activeMinutesPerUnit' | 'restMinutes'
  >,
  desiredQty: number
): ProductionTimeBreakdown {
  const safeDesired = Number.isFinite(desiredQty) && desiredQty > 0 ? desiredQty : 0;
  const baseYieldQty = recipe.yieldQty > 0 ? recipe.yieldQty : 1;
  const factor = safeDesired / baseYieldQty;

  const rawFixed = recipe.fixedActiveMinutes;
  const rawPerUnit = recipe.activeMinutesPerUnit;
  const hasStructured =
    (typeof rawFixed === 'number' && Number.isFinite(rawFixed) && rawFixed > 0) ||
    (typeof rawPerUnit === 'number' && Number.isFinite(rawPerUnit) && rawPerUnit > 0);

  const restMinutes =
    typeof recipe.restMinutes === 'number' && Number.isFinite(recipe.restMinutes)
      ? Math.max(0, recipe.restMinutes)
      : 0;

  if (hasStructured) {
    const fixedActiveMinutes =
      typeof rawFixed === 'number' && Number.isFinite(rawFixed) ? Math.max(0, rawFixed) : 0;
    const activeMinutesPerUnit =
      typeof rawPerUnit === 'number' && Number.isFinite(rawPerUnit) ? Math.max(0, rawPerUnit) : 0;
    const variableActiveMinutes = cleanFloat(activeMinutesPerUnit * safeDesired, 2);
    const activeMinutes =
      safeDesired > 0 ? cleanFloat(fixedActiveMinutes + variableActiveMinutes, 2) : 0;

    return {
      usesStructuredTime: true,
      fixedActiveMinutes: cleanFloat(fixedActiveMinutes, 2),
      activeMinutesPerUnit: cleanFloat(activeMinutesPerUnit, 4),
      variableActiveMinutes,
      activeMinutes,
      restMinutes: cleanFloat(restMinutes, 2),
      totalElapsedMinutes: safeDesired > 0 ? cleanFloat(activeMinutes + restMinutes, 2) : 0,
    };
  }

  const basePrep = Math.max(0, recipe.prepTimeMinutes || 0);
  const activeMinutes = cleanFloat(basePrep * factor, 2);

  return {
    usesStructuredTime: false,
    fixedActiveMinutes: 0,
    activeMinutesPerUnit: cleanFloat(basePrep / baseYieldQty, 4),
    variableActiveMinutes: activeMinutes,
    activeMinutes,
    restMinutes: cleanFloat(restMinutes, 2),
    totalElapsedMinutes: safeDesired > 0 ? cleanFloat(activeMinutes + restMinutes, 2) : 0,
  };
}

/**
 * Formats minutes clearly in Portuguese (e.g. "60 min", "1h 30min", "2h").
 */
export function formatDurationMinutes(minutes: number): string {
  const safe = Math.max(0, Math.round(Number.isFinite(minutes) ? minutes : 0));
  if (safe === 0) return '0 min';
  if (safe < 90) return `${safe} min`;
  const h = Math.floor(safe / 60);
  const m = safe % 60;
  if (m === 0) return `${h}h`;
  return `${h}h ${m}min`;
}

/**
 * Selects the best default sale channel for a recipe: Varejo if set, else Atacado, else Sugerido da receita.
 */
export function getDefaultSaleChannel(
  recipe: Pick<Recipe, 'currentRetailPrice' | 'currentWholesalePrice'>
): ProductionSaleChannel {
  if (Number.isFinite(recipe.currentRetailPrice) && recipe.currentRetailPrice > 0) {
    return 'varejo';
  }
  if (Number.isFinite(recipe.currentWholesalePrice) && recipe.currentWholesalePrice > 0) {
    return 'atacado';
  }
  return 'sugerido70';
}

/**
 * Computes direct-cost-only production financials (no labor anywhere):
 * - directCost: ingredients (+ subrecipes + waste) + packaging + operational
 * - totalSale: unitSalePrice * desiredQty
 * - profit: totalSale - directCost - delivery - paymentFee
 * - belowDirectCost warning & minimum unit price to cover direct cost
 */
export function computeProductionFinancials(
  recipe: Pick<
    Recipe,
    | 'currentRetailPrice'
    | 'currentWholesalePrice'
    | 'deliveryCostPerUnit'
    | 'paymentFeePercent'
    | 'profitPercent'
  >,
  desiredQty: number,
  costs: ProductionCostSummary,
  baseBreakdown: Pick<RecipeCostBreakdown, 'suggestedTiers' | 'chosenProfitPercent' | 'suggestedPrice'>,
  requestedChannel?: ProductionSaleChannel
): ProductionFinancialSummary {
  const safeDesiredQty = Number.isFinite(desiredQty) && desiredQty > 0 ? desiredQty : 0;
  const channel = requestedChannel ?? getDefaultSaleChannel(recipe);
  const chosenProfitPercent =
    typeof baseBreakdown.chosenProfitPercent === 'number' &&
    Number.isFinite(baseBreakdown.chosenProfitPercent)
      ? baseBreakdown.chosenProfitPercent
      : typeof recipe.profitPercent === 'number' && Number.isFinite(recipe.profitPercent)
        ? Math.max(0, recipe.profitPercent)
        : 70;

  let channelLabel = 'Varejo';
  let unitSalePrice = 0;

  if (channel === 'varejo') {
    channelLabel = 'Varejo';
    unitSalePrice =
      Number.isFinite(recipe.currentRetailPrice) && recipe.currentRetailPrice > 0
        ? recipe.currentRetailPrice
        : 0;
  } else if (channel === 'atacado') {
    channelLabel = 'Atacado';
    unitSalePrice =
      Number.isFinite(recipe.currentWholesalePrice) && recipe.currentWholesalePrice > 0
        ? recipe.currentWholesalePrice
        : 0;
  } else {
    const pctLabel = chosenProfitPercent.toLocaleString('pt-BR', { maximumFractionDigits: 1 });
    channelLabel = `Sug. ${pctLabel}%`;
    const chosenTier = baseBreakdown.suggestedTiers.find((t) => t.isChosen);
    const directUnitForSuggested =
      safeDesiredQty > 0 ? costs.directCost / safeDesiredQty : costs.baseUnitCost;
    const computedFromChosen = directUnitForSuggested * (1 + chosenProfitPercent / 100);
    unitSalePrice =
      chosenTier && Number.isFinite(chosenTier.perUnit) && chosenTier.perUnit > 0 && costs.directCost === 0
        ? chosenTier.perUnit
        : computedFromChosen > 0
          ? computedFromChosen
          : baseBreakdown.suggestedPrice || 0;
  }

  const hasSalePrice = unitSalePrice > 0;
  const directCost = cleanFloat(
    costs.ingredientsWithWasteCost + costs.packagingCost + costs.operationalCost,
    4
  );
  const directUnitCost = safeDesiredQty > 0 ? cleanFloat(directCost / safeDesiredQty, 4) : 0;

  const totalSale = cleanFloat(unitSalePrice * safeDesiredQty, 4);
  const deliveryCostTotal = cleanFloat(
    Math.max(0, recipe.deliveryCostPerUnit || 0) * safeDesiredQty,
    4
  );
  const paymentFeeRate = Math.min(99, Math.max(0, recipe.paymentFeePercent || 0)) / 100;
  const paymentFeeTotal = cleanFloat(totalSale * paymentFeeRate, 4);

  const profit = hasSalePrice
    ? cleanFloat(totalSale - directCost - deliveryCostTotal - paymentFeeTotal, 4)
    : 0;
  const unitProfit = hasSalePrice && safeDesiredQty > 0 ? cleanFloat(profit / safeDesiredQty, 4) : 0;

  const profitMarkupPercent =
    hasSalePrice && directCost > 0
      ? cleanFloat((profit / directCost) * 100, 1)
      : 0;
  const profitMarginOnSalePercent =
    hasSalePrice && totalSale > 0 ? cleanFloat((profit / totalSale) * 100, 1) : 0;

  const belowDirectCost = hasSalePrice && profit < -0.0001;
  const directCostShortfall = belowDirectCost ? cleanFloat(Math.abs(profit), 4) : 0;
  const minUnitPriceForDirectCost =
    safeDesiredQty > 0 && paymentFeeRate < 1
      ? cleanFloat((directCost + deliveryCostTotal) / (safeDesiredQty * (1 - paymentFeeRate)), 4)
      : 0;

  return {
    channel,
    channelLabel,
    chosenProfitPercent,
    hasSalePrice,
    unitSalePrice: cleanFloat(unitSalePrice, 4),
    directCost,
    directUnitCost,
    totalSale,
    deliveryCostTotal,
    paymentFeeTotal,
    profit,
    unitProfit,
    profitMarkupPercent,
    profitMarginOnSalePercent,
    belowDirectCost,
    directCostShortfall,
    minUnitPriceForDirectCost,
  };
}

/**
 * Reuses computeProductionFinancials for a recipe's base yield using its existing RecipeCostBreakdown.
 * Keeps recetario totals 100% consistent with the direct-cost-only math in calc.ts.
 */
export function computeRecipeBatchFinancials(
  recipe: Pick<
    Recipe,
    | 'yieldQty'
    | 'profitPercent'
    | 'currentRetailPrice'
    | 'currentWholesalePrice'
    | 'deliveryCostPerUnit'
    | 'paymentFeePercent'
  >,
  breakdown: RecipeCostBreakdown,
  requestedChannel?: ProductionSaleChannel
): ProductionFinancialSummary {
  const safeYield = recipe.yieldQty > 0 ? recipe.yieldQty : 1;
  const costs: ProductionCostSummary = {
    ingredientsRawCost: breakdown.ingredientsRawCost,
    subrecipesCost: breakdown.subrecipesCost,
    wasteCost: breakdown.wasteCost,
    ingredientsWithWasteCost: breakdown.ingredientsWithWasteCost,
    packagingCost: breakdown.packagingCost,
    operationalRatePerHour: breakdown.operationalRatePerHour,
    operationalCost: breakdown.operationalCost,
    directCost: breakdown.directBatchCost,
    directUnitCost: breakdown.directUnitCost,
    totalCost: breakdown.directBatchCost,
    unitCost: breakdown.directUnitCost,
    baseBatchCost: breakdown.directBatchCost,
    baseUnitCost: breakdown.directUnitCost,
  };
  return computeProductionFinancials(
    recipe,
    safeYield,
    costs,
    breakdown,
    requestedChannel
  );
}

function formatNoteCurrency(value: number): string {
  const safe = Number.isFinite(value) ? value : 0;
  return safe.toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function parseBRCurrencyToken(raw: string): number | null {
  const cleaned = raw
    .trim()
    .replace(/\s+/g, '')
    .replace(/R\$/gi, '')
    .replace(/\./g, '')
    .replace(',', '.');
  if (!cleaned) return null;
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : null;
}

export interface ParsedProductionLog {
  header: string;
  cost: number | null;
  sale: number | null;
  profit: number | null;
  extraNotes: string | null;
}

/**
 * Formats a compact, readable production history note with direct cost, sale, and profit.
 * Stored inside stock_movements.notes so no database migration is required.
 */
export function buildProductionLogNote(params: {
  recipeName: string;
  desiredQty: number;
  yieldUnit: string;
  factor: number;
  activeMinutes: number;
  restMinutes: number;
  totalCost: number;
  totalSale?: number;
  profit?: number;
  hasSalePrice?: boolean;
  userNotes?: string;
}): string {
  const qtyLabel = params.desiredQty.toLocaleString('pt-BR', { maximumFractionDigits: 2 });
  const factorPct = (params.factor * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 });
  const timeLabel = formatDurationMinutes(params.activeMinutes);
  const restLabel =
    params.restMinutes > 0 ? ` + ${formatDurationMinutes(params.restMinutes)} descanso` : '';

  const parts: string[] = [
    `${factorPct}%`,
    `${timeLabel} ativo${restLabel}`,
    `Custo ${formatNoteCurrency(params.totalCost)}`,
  ];

  if (params.hasSalePrice && typeof params.totalSale === 'number') {
    parts.push(`Venda ${formatNoteCurrency(params.totalSale)}`);
    if (typeof params.profit === 'number') {
      parts.push(`Lucro ${formatNoteCurrency(params.profit)}`);
    }
  }

  const baseNote = `Produção: ${params.recipeName} — ${qtyLabel} ${params.yieldUnit} (${parts.join(' · ')})`;
  const trimmedUser = (params.userNotes ?? '').trim();
  return trimmedUser ? `${baseNote} · ${trimmedUser}` : baseNote;
}

/**
 * Parses financial totals from a production movement note saved by buildProductionLogNote.
 * Falls back gracefully for older notes that recorded legacy tags or plain text.
 */
export function parseProductionLogNote(rawNotes: string): ParsedProductionLog {
  const text = (rawNotes ?? '').trim();
  if (!text) {
    return { header: '', cost: null, sale: null, profit: null, extraNotes: null };
  }

  const extract = (labelRegex: RegExp): number | null => {
    const match = text.match(labelRegex);
    if (!match || !match[1]) return null;
    return parseBRCurrencyToken(match[1]);
  };

  const cost = extract(/Custo\s+(-?\s*R\$\s*[\d.,]+)/i);
  const sale = extract(/Venda\s+(-?\s*R\$\s*[\d.,]+)/i);
  const profit =
    extract(/Lucro\s+(?!l[ií]q\.)(-?\s*R\$\s*[\d.,]+)/i) ??
    extract(/No\s+bolso\s+(-?\s*R\$\s*[\d.,]+)/i) ??
    extract(/Lucro\s+l[ií]q\.\s+(-?\s*R\$\s*[\d.,]+)/i);

  const hasFinancialTags = cost !== null || sale !== null || profit !== null;
  if (!hasFinancialTags) {
    return { header: text, cost: null, sale: null, profit: null, extraNotes: null };
  }

  const closeIdx = text.indexOf(')');
  const openIdx = text.indexOf('(');
  const header =
    openIdx > 0
      ? text.slice(0, openIdx).trim()
      : text;

  let extraNotes: string | null = null;
  if (closeIdx >= 0 && closeIdx < text.length - 1) {
    const after = text.slice(closeIdx + 1).replace(/^\s*·\s*/, '').trim();
    if (after) extraNotes = after;
  }

  return { header, cost, sale, profit, extraNotes };
}

/**
 * Pure, read-only calculation of a production run by desired quantity.
 * Never mutates the recipe, ingredients, settings, or stock balances.
 */
export function calculateProductionPlan(
  recipe: Recipe,
  desiredQty: number,
  ingredients: Ingredient[],
  allRecipes: Recipe[],
  settings: Settings,
  balances: Record<string, number>,
  saleChannel?: ProductionSaleChannel
): ProductionPlan {
  const baseYieldQty = recipe.yieldQty > 0 ? recipe.yieldQty : 1;
  const safeDesiredQty = Number.isFinite(desiredQty) && desiredQty > 0 ? desiredQty : 0;
  const factor = safeDesiredQty / baseYieldQty;
  const factorPercent = cleanFloat(factor * 100, 2);

  // Merge target recipe into list in case user clicked "Produzi" from unsaved editor draft
  const allRecipesWithCurrent = allRecipes.some((r) => r.id === recipe.id)
    ? allRecipes.map((r) => (r.id === recipe.id ? recipe : r))
    : [...allRecipes, recipe];

  const baseBreakdown = calculateRecipeBreakdown(
    recipe,
    ingredients,
    allRecipesWithCurrent,
    settings
  );

  const ingredientMap = new Map(ingredients.map((i) => [i.id, i]));

  const buildScaledItemLines = (
    rawLines: Recipe['ingredients'],
    costLines: RecipeCostBreakdown['ingredientLines'],
    fallbackType: 'ingrediente' | 'embalagem'
  ): ScaledProductionItemLine[] => {
    return rawLines.map((line, index) => {
      const ing = ingredientMap.get(line.ingredientId);
      const costLine = costLines[index];
      const scaledQty = cleanFloat(line.qty * factor, 4);

      if (!ing) {
        return {
          ingredientId: line.ingredientId,
          itemType: fallbackType,
          name: costLine?.name || (fallbackType === 'embalagem' ? 'Embalagem removida' : 'Ingrediente removido'),
          baseQty: line.qty,
          scaledQty,
          unit: line.unit,
          catalogUnit: line.unit,
          stockAvailableInRecipeUnit: null,
          stockAvailableInCatalogUnit: 0,
          remainingInRecipeUnit: null,
          missingQtyInRecipeUnit: 0,
          missingQtyInCatalogUnit: 0,
          isShortage: false,
          incompatibleUnit: false,
          missingFromCatalog: true,
          unitCostTotal: (costLine?.totalCost ?? 0) * factor,
        };
      }

      const catalogBalance = balances[ing.id] ?? 0;
      const availableInRecipeUnit = convertUnitQty(catalogBalance, ing.packageUnit, line.unit);
      const requiredInCatalogUnit = convertUnitQty(scaledQty, line.unit, ing.packageUnit);
      const incompatibleUnit = availableInRecipeUnit === null || requiredInCatalogUnit === null;

      if (incompatibleUnit) {
        return {
          ingredientId: ing.id,
          itemType: ing.category,
          name: ing.name,
          baseQty: line.qty,
          scaledQty,
          unit: line.unit,
          catalogUnit: ing.packageUnit,
          stockAvailableInRecipeUnit: null,
          stockAvailableInCatalogUnit: catalogBalance,
          remainingInRecipeUnit: null,
          missingQtyInRecipeUnit: 0,
          missingQtyInCatalogUnit: 0,
          isShortage: false,
          incompatibleUnit: true,
          missingFromCatalog: false,
          unitCostTotal: 0,
        };
      }

      const remainingInRecipeUnit = cleanFloat(availableInRecipeUnit - scaledQty, 4);
      const remainingInCatalogUnit = cleanFloat(catalogBalance - requiredInCatalogUnit, 4);
      const isShortage = scaledQty > 0 && remainingInCatalogUnit < -0.0001;

      return {
        ingredientId: ing.id,
        itemType: ing.category,
        name: ing.name,
        baseQty: line.qty,
        scaledQty,
        unit: line.unit,
        catalogUnit: ing.packageUnit,
        stockAvailableInRecipeUnit: cleanFloat(availableInRecipeUnit, 4),
        stockAvailableInCatalogUnit: cleanFloat(catalogBalance, 4),
        remainingInRecipeUnit,
        missingQtyInRecipeUnit: isShortage ? cleanFloat(Math.abs(remainingInRecipeUnit), 4) : 0,
        missingQtyInCatalogUnit: isShortage ? cleanFloat(Math.abs(remainingInCatalogUnit), 4) : 0,
        isShortage,
        incompatibleUnit: false,
        missingFromCatalog: false,
        unitCostTotal: cleanFloat((costLine?.totalCost ?? 0) * factor, 4),
      };
    });
  };

  const ingredientLines = buildScaledItemLines(
    recipe.ingredients,
    baseBreakdown.ingredientLines,
    'ingrediente'
  );

  const packagingLines = buildScaledItemLines(
    recipe.packaging,
    baseBreakdown.packagingLines,
    'embalagem'
  );

  const subrecipeLines: ScaledSubrecipeLine[] = recipe.subrecipes.map((line, index) => {
    const costLine = baseBreakdown.subrecipeLines[index];
    return {
      recipeId: line.recipeId,
      name: costLine?.name || 'Subreceita removida',
      baseQty: line.qty,
      scaledQty: cleanFloat(line.qty * factor, 4),
      yieldUnit: costLine?.yieldUnit || 'un',
      totalCost: cleanFloat((costLine?.totalCost ?? 0) * factor, 4),
      cycleDetected: Boolean(costLine?.cycleDetected),
      missing: Boolean(costLine?.missing),
    };
  });

  // Consolidated deduction plan (recursively expands subrecipes and aggregates duplicate raw items)
  const deductionLines =
    factor > 0
      ? buildProductionDeductionPlan(recipe, factor, ingredients, allRecipesWithCurrent, balances)
      : [];

  const time = computeProductionTime(recipe, safeDesiredQty);
  const activeHours = time.activeMinutes / 60;

  const ingredientsRawCost = baseBreakdown.ingredientsRawCost * factor;
  const subrecipesCost = baseBreakdown.subrecipesCost * factor;
  const wasteCost = baseBreakdown.wasteCost * factor;
  const ingredientsWithWasteCost = baseBreakdown.ingredientsWithWasteCost * factor;
  const packagingCost = baseBreakdown.packagingCost * factor;

  // Operational rate applied strictly to active time (never rest time). No labor anywhere.
  const operationalRatePerHour = getOperationalRate(recipe, settings);
  const operationalCost = operationalRatePerHour * activeHours;

  // Custo direto = ingredientes (+ perda) + embalagens + operacional
  const directCost = ingredientsWithWasteCost + packagingCost + operationalCost;
  const directUnitCost = safeDesiredQty > 0 ? directCost / safeDesiredQty : 0;

  const costs: ProductionCostSummary = {
    ingredientsRawCost,
    subrecipesCost,
    wasteCost,
    ingredientsWithWasteCost,
    packagingCost,
    operationalRatePerHour,
    operationalCost,
    directCost,
    directUnitCost,
    totalCost: directCost,
    unitCost: directUnitCost,
    baseBatchCost: baseBreakdown.directBatchCost,
    baseUnitCost: baseBreakdown.directUnitCost,
  };

  const financials = computeProductionFinancials(
    recipe,
    safeDesiredQty,
    costs,
    baseBreakdown,
    saleChannel
  );

  const shortageCount = deductionLines.filter((l) => l.willGoNegative).length;

  return {
    recipe,
    baseYieldQty,
    desiredQty: safeDesiredQty,
    factor,
    factorPercent,
    time,
    costs,
    financials,
    baseBreakdown,
    ingredientLines,
    subrecipeLines,
    packagingLines,
    deductionLines,
    shortageCount,
    hasIncompatibleUnit: baseBreakdown.hasIncompatibleUnit,
    hasCycle: baseBreakdown.hasCycle,
  };
}
