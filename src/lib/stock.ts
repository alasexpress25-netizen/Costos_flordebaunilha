import { areUnitsCompatible, getUnitFamily, toBaseUnitQty } from './calc';
import type {
  Ingredient,
  Recipe,
  ShoppingSuggestion,
  StockDeductionLine,
  StockMovement,
  Unit,
} from '../types';

/**
 * Converts a quantity from `fromUnit` to `toUnit` within the same family (g↔kg, ml↔L, un↔un).
 * Returns null if units belong to incompatible families.
 */
export function convertUnitQty(qty: number, fromUnit: Unit, toUnit: Unit): number | null {
  if (fromUnit === toUnit) return qty;
  if (!areUnitsCompatible(fromUnit, toUnit)) return null;

  const base = toBaseUnitQty(qty, fromUnit);
  const family = getUnitFamily(toUnit);
  if (family === 'mass') return toUnit === 'kg' ? base / 1000 : base;
  if (family === 'volume') return toUnit === 'L' ? base / 1000 : base;
  return qty;
}

/**
 * Calculates current balance per item ID strictly by summing movements converted
 * into each item's catalog unit (`packageUnit`). Saldo is never stored statically.
 */
export function computeStockBalances(
  ingredients: Ingredient[],
  movements: StockMovement[],
  serverBalances?: Record<string, number>
): Record<string, number> {
  const ingMap = new Map(ingredients.map((i) => [i.id, i]));
  const result: Record<string, number> = {};

  for (const ing of ingredients) {
    result[ing.id] = 0;
  }

  for (const mov of movements) {
    const ing = ingMap.get(mov.itemId);
    if (!ing) continue;
    const converted = convertUnitQty(mov.quantity, mov.unit, ing.packageUnit);
    if (converted === null) continue;
    result[mov.itemId] = (result[mov.itemId] ?? 0) + converted;
  }

  // If server view returned authoritative values and local movements match, prefer normalized view values
  if (serverBalances) {
    for (const [id, val] of Object.entries(serverBalances)) {
      if (id in result && Number.isFinite(val)) {
        result[id] = val;
      }
    }
  }

  // Clean floating point dust (e.g., -1e-12 -> 0)
  for (const key of Object.keys(result)) {
    if (Math.abs(result[key]) < 1e-6) {
      result[key] = 0;
    }
  }

  return result;
}

/**
 * Computes unit cost in the item's catalog unit (`R$ per packageUnit`).
 */
export function getCatalogUnitCost(ing: Ingredient): number {
  if (ing.packageQty <= 0) return 0;
  return ing.packagePrice / ing.packageQty;
}

/**
 * Formats stock quantity neatly (up to 3 decimals for kg/L, up to 2 for g/ml/un).
 */
export function formatStockQty(value: number, unit: Unit): string {
  const cleaned = Math.abs(value) < 1e-6 ? 0 : value;
  const maxDecimals = unit === 'kg' || unit === 'L' ? 3 : 2;
  return `${cleaned.toLocaleString('pt-BR', {
    minimumFractionDigits: 0,
    maximumFractionDigits: maxDecimals,
  })} ${unit}`;
}

export function getMovementTypeLabel(type: StockMovement['movementType']): string {
  switch (type) {
    case 'entrada_compra':
      return 'Entrada (compra)';
    case 'saida_producao':
      return 'Saída (produção)';
    case 'ajuste':
      return 'Ajuste';
    case 'perda':
      return 'Perda';
  }
}

/**
 * Builds the list of ingredients and packaging to deduct for a production run.
 * Expands subrecipes recursively (cycle-safe) so raw items used via subrecipes are also included.
 */
export function buildProductionDeductionPlan(
  recipe: Recipe,
  multiplier: number,
  ingredients: Ingredient[],
  allRecipes: Recipe[],
  balances: Record<string, number>
): StockDeductionLine[] {
  const ingMap = new Map(ingredients.map((i) => [i.id, i]));
  const recipeMap = new Map(allRecipes.map((r) => [r.id, r]));

  const aggregated = new Map<
    string,
    {
      ing: Ingredient;
      qty: number;
      fromSubrecipes: Set<string>;
      incompatibleUnit: boolean;
    }
  >();

  const visit = (current: Recipe, factor: number, sourceLabel: string | null, stack: Set<string>) => {
    if (stack.has(current.id)) return;
    const nextStack = new Set(stack);
    nextStack.add(current.id);

    const lines = [...current.ingredients, ...current.packaging];
    for (const line of lines) {
      const ing = ingMap.get(line.ingredientId);
      if (!ing) continue;

      const converted = convertUnitQty(line.qty * factor, line.unit, ing.packageUnit);
      const existing = aggregated.get(ing.id) ?? {
        ing,
        qty: 0,
        fromSubrecipes: new Set<string>(),
        incompatibleUnit: false,
      };

      if (converted === null) {
        existing.incompatibleUnit = true;
      } else {
        existing.qty += converted;
      }
      if (sourceLabel) existing.fromSubrecipes.add(sourceLabel);
      aggregated.set(ing.id, existing);
    }

    for (const sub of current.subrecipes) {
      const subRecipe = recipeMap.get(sub.recipeId);
      if (!subRecipe) continue;
      const subYield = subRecipe.yieldQty > 0 ? subRecipe.yieldQty : 1;
      const subFactor = factor * (sub.qty / subYield);
      visit(subRecipe, subFactor, subRecipe.name, nextStack);
    }
  };

  visit(recipe, Math.max(0, multiplier), null, new Set());

  const lines: StockDeductionLine[] = [];
  for (const entry of aggregated.values()) {
    const qty = Number(entry.qty.toFixed(4));
    if (qty <= 0 && !entry.incompatibleUnit) continue;

    const currentBalance = balances[entry.ing.id] ?? 0;
    const projectedBalance = Number((currentBalance - qty).toFixed(4));
    lines.push({
      itemId: entry.ing.id,
      itemType: entry.ing.category,
      name: entry.ing.name,
      catalogUnit: entry.ing.packageUnit,
      deductionQty: qty,
      unitCost: getCatalogUnitCost(entry.ing) || null,
      currentBalance,
      projectedBalance,
      willGoNegative: projectedBalance < -0.0001,
      fromSubrecipes: Array.from(entry.fromSubrecipes),
      incompatibleUnit: entry.incompatibleUnit,
    });
  }

  return lines.sort((a, b) => {
    if (a.itemType !== b.itemType) return a.itemType === 'ingrediente' ? -1 : 1;
    return a.name.localeCompare(b.name, 'pt-BR');
  });
}

/**
 * Generates suggested shopping list from active items below their configured minimum.
 * Suggested quantity brings the balance back up to 2x minimum.
 */
export function buildSuggestedShoppingList(
  ingredients: Ingredient[],
  balances: Record<string, number>,
  minimums: Record<string, number>
): ShoppingSuggestion[] {
  const list: ShoppingSuggestion[] = [];

  for (const ing of ingredients) {
    if (ing.active === false) continue;
    const minimum = minimums[ing.id] ?? 0;
    if (minimum <= 0) continue;

    const balance = balances[ing.id] ?? 0;
    if (balance >= minimum - 1e-6) continue;

    const target = minimum * 2;
    const rawSuggested = Math.max(0, target - balance);
    const decimals = ing.packageUnit === 'kg' || ing.packageUnit === 'L' ? 3 : 2;
    const suggestedQty = Number(rawSuggested.toFixed(decimals));

    list.push({
      itemId: ing.id,
      itemType: ing.category,
      name: ing.name,
      unit: ing.packageUnit,
      supplier: ing.supplier ?? '',
      balance,
      minimum,
      suggestedQty,
    });
  }

  return list.sort((a, b) => {
    if (a.itemType !== b.itemType) return a.itemType === 'ingrediente' ? -1 : 1;
    return a.name.localeCompare(b.name, 'pt-BR');
  });
}

export function formatShoppingListText(items: ShoppingSuggestion[], businessName: string): string {
  const today = new Date().toLocaleDateString('pt-BR');
  const lines = [`Lista de compras — ${businessName} (${today})`, ''];

  const ingredients = items.filter((i) => i.itemType === 'ingrediente');
  const packaging = items.filter((i) => i.itemType === 'embalagem');

  if (ingredients.length > 0) {
    lines.push('Ingredientes:');
    for (const item of ingredients) {
      const sup = item.supplier ? ` (${item.supplier})` : '';
      lines.push(
        `- ${item.name}${sup}: comprar ${formatStockQty(item.suggestedQty, item.unit)} (saldo ${formatStockQty(item.balance, item.unit)} / mín. ${formatStockQty(item.minimum, item.unit)})`
      );
    }
    lines.push('');
  }

  if (packaging.length > 0) {
    lines.push('Embalagens:');
    for (const item of packaging) {
      const sup = item.supplier ? ` (${item.supplier})` : '';
      lines.push(
        `- ${item.name}${sup}: comprar ${formatStockQty(item.suggestedQty, item.unit)} (saldo ${formatStockQty(item.balance, item.unit)} / mín. ${formatStockQty(item.minimum, item.unit)})`
      );
    }
  }

  return lines.join('\n').trim();
}
