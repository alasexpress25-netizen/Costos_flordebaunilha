import type {
  AppData,
  Ingredient,
  IngredientLineCost,
  PriceComparison,
  Recipe,
  RecipeCostBreakdown,
  RecipeImpact,
  Settings,
  SubrecipeLineCost,
  SuggestedTier,
  Unit,
  UnitFamily,
} from '../types';

export function getUnitFamily(unit: Unit): UnitFamily {
  if (unit === 'g' || unit === 'kg') return 'mass';
  if (unit === 'ml' || unit === 'L') return 'volume';
  return 'count';
}

export function areUnitsCompatible(a: Unit, b: Unit): boolean {
  return getUnitFamily(a) === getUnitFamily(b);
}

export function getCompatibleUnits(unit: Unit): Unit[] {
  const family = getUnitFamily(unit);
  if (family === 'mass') return ['g', 'kg'];
  if (family === 'volume') return ['ml', 'L'];
  return ['un'];
}

export function toBaseUnitQty(qty: number, unit: Unit): number {
  if (unit === 'kg') return qty * 1000;
  if (unit === 'L') return qty * 1000;
  return qty;
}

export function getBaseUnitLabel(unit: Unit): string {
  const family = getUnitFamily(unit);
  if (family === 'mass') return 'g';
  if (family === 'volume') return 'ml';
  return 'un';
}

export function calculateIngredientUnitCost(
  ingredient: Ingredient,
  usedQty: number,
  usedUnit: Unit
): { cost: number; incompatible: boolean; costPerBaseUnit: number } {
  if (!ingredient || ingredient.packageQty <= 0) {
    return { cost: 0, incompatible: false, costPerBaseUnit: 0 };
  }

  const compatible = areUnitsCompatible(ingredient.packageUnit, usedUnit);
  if (!compatible) {
    return { cost: 0, incompatible: true, costPerBaseUnit: 0 };
  }

  const packageBaseQty = toBaseUnitQty(ingredient.packageQty, ingredient.packageUnit);
  const usedBaseQty = toBaseUnitQty(usedQty, usedUnit);
  const costPerBaseUnit = packageBaseQty > 0 ? ingredient.packagePrice / packageBaseQty : 0;

  return {
    cost: costPerBaseUnit * usedBaseQty,
    incompatible: false,
    costPerBaseUnit,
  };
}

export function getOperationalRate(recipe: Recipe, settings: Settings): number {
  switch (recipe.operationalLevel) {
    case 'leve':
      return settings.operationalLevels.leve;
    case 'moderada':
      return settings.operationalLevels.moderada;
    case 'intensa':
      return settings.operationalLevels.intensa;
    case 'manual':
    default:
      return Number.isFinite(recipe.manualOperationalRate) ? recipe.manualOperationalRate : 0;
  }
}

export function getLaborRate(settings: Settings): number {
  if (settings.monthlyWorkHours > 0) {
    return settings.desiredMonthlyIncome / settings.monthlyWorkHours;
  }
  return settings.hourlyLaborRate || 0;
}

export function getRecipeLaborRate(recipe: Recipe, settings: Settings): number {
  const globalRate = getLaborRate(settings);
  switch (recipe.laborLevel) {
    case 'simples':
      return Number.isFinite(settings.laborRates?.simples)
        ? Math.max(0, settings.laborRates!.simples)
        : globalRate;
    case 'comum':
      return Number.isFinite(settings.laborRates?.comum)
        ? Math.max(0, settings.laborRates!.comum)
        : globalRate;
    case 'especial':
      return Number.isFinite(settings.laborRates?.especial)
        ? Math.max(0, settings.laborRates!.especial)
        : globalRate;
    case 'manual':
      return Number.isFinite(recipe.manualLaborRate)
        ? Math.max(0, recipe.manualLaborRate as number)
        : globalRate;
    case 'global':
    default:
      return globalRate;
  }
}

/**
 * Checks if adding `candidateSubrecipeId` inside `targetRecipeId` creates a cycle.
 * Returns true if a cycle would be formed.
 */
export function wouldCreateCycle(
  targetRecipeId: string,
  candidateSubrecipeId: string,
  allRecipes: Recipe[]
): boolean {
  if (targetRecipeId === candidateSubrecipeId) return true;

  const recipeMap = new Map(allRecipes.map((r) => [r.id, r]));
  const visited = new Set<string>();

  function dfs(currentId: string): boolean {
    if (currentId === targetRecipeId) return true;
    if (visited.has(currentId)) return false;
    visited.add(currentId);

    const node = recipeMap.get(currentId);
    if (!node) return false;

    for (const sub of node.subrecipes) {
      if (dfs(sub.recipeId)) return true;
    }
    return false;
  }

  return dfs(candidateSubrecipeId);
}

export function getRecipesUsingIngredient(ingredientId: string, recipes: Recipe[]): Recipe[] {
  return recipes.filter(
    (r) =>
      r.ingredients.some((i) => i.ingredientId === ingredientId) ||
      r.packaging.some((p) => p.ingredientId === ingredientId)
  );
}

export function getRecipesUsingSubrecipe(subrecipeId: string, recipes: Recipe[]): Recipe[] {
  return recipes.filter((r) => r.subrecipes.some((s) => s.recipeId === subrecipeId));
}

export const PANORAMA_PROFIT_PERCENTS: readonly number[] = [50, 70, 100, 150, 200];

export const DEFAULT_RECIPE_PROFIT_PERCENT = 70;

export function getRecipeProfitPercent(recipe: Pick<Recipe, 'profitPercent'>): number {
  const raw = recipe.profitPercent;
  if (typeof raw === 'number' && Number.isFinite(raw) && raw >= 0) {
    return raw;
  }
  return DEFAULT_RECIPE_PROFIT_PERCENT;
}

function buildPriceComparison(
  price: number,
  directUnitCost: number,
  laborUnitCost: number,
  deliveryCostPerUnit: number,
  paymentFeePercent: number,
  suggestedPrice: number,
  suggested70: number
): PriceComparison | null {
  if (!price || price <= 0) return null;
  const paymentFeeAmount = price * (Math.max(0, paymentFeePercent) / 100);
  const grossProfit = price - directUnitCost;
  const profitAfterDirect = price - directUnitCost - deliveryCostPerUnit - paymentFeeAmount;
  const leftoverAfterLabor = profitAfterDirect - laborUnitCost;
  const markupOnCostPercent =
    directUnitCost > 0 ? ((price - directUnitCost) / directUnitCost) * 100 : 0;
  const netMarginOnPricePercent = price > 0 ? (profitAfterDirect / price) * 100 : 0;
  const diffVsSuggested = price - suggestedPrice;
  const diffVsSuggested70 = price - suggested70;

  return {
    price,
    grossProfit,
    netProfit: profitAfterDirect,
    profitAfterDirect,
    noBolso: profitAfterDirect,
    laborCostUnit: laborUnitCost,
    leftoverAfterLabor,
    paymentFeeAmount,
    markupOnCostPercent,
    netMarginOnPricePercent,
    diffVsSuggested,
    diffVsSuggested70,
  };
}

export function calculateRecipeBreakdown(
  recipe: Recipe,
  ingredients: Ingredient[],
  allRecipes: Recipe[],
  settings: Settings,
  visitedStack: Set<string> = new Set()
): RecipeCostBreakdown {
  const ingredientMap = new Map(ingredients.map((i) => [i.id, i]));
  const recipeMap = new Map(allRecipes.map((r) => [r.id, r]));

  const nextStack = new Set(visitedStack);
  nextStack.add(recipe.id);

  let hasCycle = false;
  let hasIncompatibleUnit = false;

  const ingredientLines: IngredientLineCost[] = recipe.ingredients.map((line) => {
    const ing = ingredientMap.get(line.ingredientId);
    if (!ing) {
      return {
        ingredientId: line.ingredientId,
        name: 'Ingrediente removido',
        qty: line.qty,
        unit: line.unit,
        unitCostDisplay: '—',
        totalCost: 0,
        incompatibleUnit: false,
        missing: true,
      };
    }

    const res = calculateIngredientUnitCost(ing, line.qty, line.unit);
    if (res.incompatible) hasIncompatibleUnit = true;

    const baseLabel = getBaseUnitLabel(ing.packageUnit);
    const displayRate =
      baseLabel === 'g' || baseLabel === 'ml'
        ? `${formatBRL(res.costPerBaseUnit * 100)}/100${baseLabel}`
        : `${formatBRL(res.costPerBaseUnit)}/${baseLabel}`;

    return {
      ingredientId: ing.id,
      name: ing.name,
      qty: line.qty,
      unit: line.unit,
      unitCostDisplay: res.incompatible ? 'Unidade incompatível' : displayRate,
      totalCost: res.cost,
      incompatibleUnit: res.incompatible,
      missing: false,
    };
  });

  const subrecipeLines: SubrecipeLineCost[] = recipe.subrecipes.map((line) => {
    const sub = recipeMap.get(line.recipeId);
    if (!sub) {
      return {
        recipeId: line.recipeId,
        name: 'Subreceita removida',
        qty: line.qty,
        yieldUnit: 'un',
        costPerUnit: 0,
        totalCost: 0,
        cycleDetected: false,
        missing: true,
      };
    }

    if (nextStack.has(sub.id)) {
      hasCycle = true;
      return {
        recipeId: sub.id,
        name: sub.name,
        qty: line.qty,
        yieldUnit: sub.yieldUnit,
        costPerUnit: 0,
        totalCost: 0,
        cycleDetected: true,
        missing: false,
      };
    }

    const subBreakdown = calculateRecipeBreakdown(sub, ingredients, allRecipes, settings, nextStack);
    if (subBreakdown.hasCycle) hasCycle = true;
    if (subBreakdown.hasIncompatibleUnit) hasIncompatibleUnit = true;

    const costPerUnit = subBreakdown.directUnitCost;
    return {
      recipeId: sub.id,
      name: sub.name,
      qty: line.qty,
      yieldUnit: sub.yieldUnit,
      costPerUnit,
      totalCost: costPerUnit * line.qty,
      cycleDetected: false,
      missing: false,
    };
  });

  const packagingLines: IngredientLineCost[] = recipe.packaging.map((line) => {
    const pkg = ingredientMap.get(line.ingredientId);
    if (!pkg) {
      return {
        ingredientId: line.ingredientId,
        name: 'Embalagem removida',
        qty: line.qty,
        unit: line.unit,
        unitCostDisplay: '—',
        totalCost: 0,
        incompatibleUnit: false,
        missing: true,
      };
    }

    const res = calculateIngredientUnitCost(pkg, line.qty, line.unit);
    if (res.incompatible) hasIncompatibleUnit = true;

    const baseLabel = getBaseUnitLabel(pkg.packageUnit);
    return {
      ingredientId: pkg.id,
      name: pkg.name,
      qty: line.qty,
      unit: line.unit,
      unitCostDisplay: res.incompatible ? 'Unidade incompatível' : `${formatBRL(res.costPerBaseUnit)}/${baseLabel}`,
      totalCost: res.cost,
      incompatibleUnit: res.incompatible,
      missing: false,
    };
  });

  const ingredientsRawCost = ingredientLines.reduce((acc, item) => acc + item.totalCost, 0);
  const subrecipesCost = subrecipeLines.reduce((acc, item) => acc + item.totalCost, 0);
  const wasteRate = Math.max(0, recipe.wastePercent || 0) / 100;
  const wasteCost = (ingredientsRawCost + subrecipesCost) * wasteRate;
  const ingredientsWithWasteCost = ingredientsRawCost + subrecipesCost + wasteCost;

  const packagingCost = packagingLines.reduce((acc, item) => acc + item.totalCost, 0);

  const prepHours = Math.max(0, recipe.prepTimeMinutes || 0) / 60;
  const operationalRatePerHour = getOperationalRate(recipe, settings);
  const operationalCost = operationalRatePerHour * prepHours;

  // Mão de obra estimada — NÃO entra no custo direto! Sai do lucro.
  const laborRatePerHour = getRecipeLaborRate(recipe, settings);
  const laborCost = laborRatePerHour * prepHours;

  // CUSTO DIRETO = ingredientes (+ subreceitas diretas + perda) + embalagens + operacional
  const directBatchCost = ingredientsWithWasteCost + packagingCost + operationalCost;
  const yieldQty = Math.max(0.01, recipe.yieldQty || 1);
  const directUnitCost = directBatchCost / yieldQty;
  const laborUnitCost = laborCost / yieldQty;
  const totalWithLaborBatchCost = directBatchCost + laborCost;
  const unitWithLaborCost = totalWithLaborBatchCost / yieldQty;

  const deliveryCost = Math.max(0, recipe.deliveryCostPerUnit || 0);
  const paymentFeeRate = Math.min(99, Math.max(0, recipe.paymentFeePercent || 0)) / 100;
  const unitCostWithDelivery = directUnitCost + deliveryCost;

  const chosenProfitPercent = getRecipeProfitPercent(recipe);
  const tierSet = new Set<number>(PANORAMA_PROFIT_PERCENTS);
  tierSet.add(chosenProfitPercent);
  const sortedPercents = Array.from(tierSet).sort((a, b) => a - b);

  const buildTier = (marginPercent: number): SuggestedTier => {
    const perUnit = directUnitCost * (1 + marginPercent / 100);
    // Se entrega ou taxa existirem, calcula preço para manter o lucro sobre custo direto após ambos
    const perUnitWithFees =
      paymentFeeRate < 1 ? (perUnit + deliveryCost) / (1 - paymentFeeRate) : perUnit + deliveryCost;
    const profitPerUnit = perUnit - directUnitCost;
    const profitBatch = profitPerUnit * yieldQty;
    const leftoverPerUnit = profitPerUnit - laborUnitCost;
    const leftoverBatch = profitBatch - laborCost;

    return {
      marginPercent,
      isChosen: Math.abs(marginPercent - chosenProfitPercent) < 0.0001,
      perUnit,
      perUnitWithFees,
      perBox6: perUnit * 6,
      perDozen: perUnit * 12,
      profitPerUnit,
      profitBatch,
      laborUnit: laborUnitCost,
      leftoverPerUnit,
      leftoverBatch,
    };
  };

  const suggestedTiers: SuggestedTier[] = sortedPercents.map(buildTier);
  const chosenTier =
    suggestedTiers.find((t) => t.isChosen) || buildTier(chosenProfitPercent);
  const tier70 =
    suggestedTiers.find((t) => Math.abs(t.marginPercent - 70) < 0.0001) || chosenTier;
  const suggested70 = tier70.perUnit;

  const retail = buildPriceComparison(
    recipe.currentRetailPrice,
    directUnitCost,
    laborUnitCost,
    deliveryCost,
    recipe.paymentFeePercent || 0,
    chosenTier.perUnit,
    suggested70
  );

  const wholesale = buildPriceComparison(
    recipe.currentWholesalePrice,
    directUnitCost,
    laborUnitCost,
    deliveryCost,
    recipe.paymentFeePercent || 0,
    chosenTier.perUnit,
    suggested70
  );

  return {
    ingredientsRawCost,
    subrecipesCost,
    wasteCost,
    ingredientsWithWasteCost,
    packagingCost,
    operationalRatePerHour,
    operationalCost,
    laborRatePerHour,
    laborCost,
    laborUnitCost,
    directBatchCost,
    directUnitCost,
    totalWithLaborBatchCost,
    unitWithLaborCost,
    totalBatchCost: directBatchCost,
    unitCost: directUnitCost,
    unitCostWithDelivery,
    box6Cost: directUnitCost * 6,
    dozenCost: directUnitCost * 12,
    chosenProfitPercent,
    suggestedPrice: chosenTier.perUnit,
    suggestedPriceWithFees: chosenTier.perUnitWithFees,
    suggestedProfitUnit: chosenTier.profitPerUnit,
    suggestedProfitBatch: chosenTier.profitBatch,
    suggestedLeftoverUnit: chosenTier.leftoverPerUnit,
    suggestedLeftoverBatch: chosenTier.leftoverBatch,
    ingredientLines,
    subrecipeLines,
    packagingLines,
    suggestedTiers,
    retail,
    wholesale,
    hasCycle,
    hasIncompatibleUnit,
  };
}

/**
 * Calculates how changing an ingredient affects every recipe (including indirectly through subrecipes).
 */
export function calculateIngredientPriceImpact(
  data: AppData,
  updatedIngredient: Ingredient
): RecipeImpact[] {
  const newIngredients = data.ingredients.map((i) =>
    i.id === updatedIngredient.id ? updatedIngredient : i
  );

  const impacts: RecipeImpact[] = [];

  for (const recipe of data.recipes) {
    const oldBreakdown = calculateRecipeBreakdown(recipe, data.ingredients, data.recipes, data.settings);
    const newBreakdown = calculateRecipeBreakdown(recipe, newIngredients, data.recipes, data.settings);
    const diffUnitCost = newBreakdown.unitCost - oldBreakdown.unitCost;

    if (Math.abs(diffUnitCost) >= 0.0001) {
      const diffPercent =
        oldBreakdown.unitCost > 0 ? (diffUnitCost / oldBreakdown.unitCost) * 100 : 0;

      impacts.push({
        recipeId: recipe.id,
        recipeName: recipe.name,
        isSubrecipe: recipe.isSubrecipe,
        oldUnitCost: oldBreakdown.unitCost,
        newUnitCost: newBreakdown.unitCost,
        diffUnitCost,
        diffPercent,
      });
    }
  }

  return impacts.sort((a, b) => Math.abs(b.diffUnitCost) - Math.abs(a.diffUnitCost));
}

export function formatBRL(value: number): string {
  const safe = Number.isFinite(value) ? value : 0;
  return safe.toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export function formatSignedBRL(value: number): string {
  const sign = value > 0.0001 ? '+' : value < -0.0001 ? '-' : '';
  return `${sign}${formatBRL(Math.abs(value))}`;
}

export function formatPercent(value: number, decimals = 1): string {
  const safe = Number.isFinite(value) ? value : 0;
  return `${safe.toLocaleString('pt-BR', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}%`;
}

export function formatQty(value: number): string {
  const safe = Number.isFinite(value) ? value : 0;
  return safe.toLocaleString('pt-BR', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  });
}

export function formatDateBR(isoDate: string): string {
  if (!isoDate) return '—';
  const parts = isoDate.split('T')[0].split('-');
  if (parts.length !== 3) return isoDate;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}
