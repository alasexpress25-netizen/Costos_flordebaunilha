import assert from 'node:assert/strict';
import test from 'node:test';
import { calculateRecipeBreakdown } from './calc';
import {
  buildProductionLogNote,
  calculateProductionPlan,
  computePieQtyFromDiameter,
  computeProductionTime,
  computeRecipeBatchFinancials,
  formatDurationMinutes,
  getEffectiveProductionShortcuts,
  isPieOrCakeRecipe,
  parseProductionLogNote,
  parseShortcutsInput,
} from './production';
import type { Ingredient, Recipe, Settings } from '../types';

const baseSettings: Settings = {
  businessName: 'Flor de Baunilha',
  desiredMonthlyIncome: 4000,
  monthlyWorkHours: 160,
  hourlyLaborRate: 25,
  laborRates: {
    simples: 20,
    comum: 30,
    especial: 45,
  },
  operationalLevels: {
    leve: 4,
    moderada: 8,
    intensa: 14,
  },
  defaultMargins: [50, 70, 100],
  productionShortcuts: [12, 24, 48, 96],
};

const sampleIngredients: Ingredient[] = [
  {
    id: 'farinha',
    name: 'Farinha de trigo',
    category: 'ingrediente',
    packageQty: 1,
    packageUnit: 'kg',
    packagePrice: 6.0,
    supplier: 'Atacadão',
    lastPurchaseDate: '2026-12-01',
    priceHistory: [],
  },
  {
    id: 'leite',
    name: 'Leite integral',
    category: 'ingrediente',
    packageQty: 1,
    packageUnit: 'L',
    packagePrice: 5.0,
    supplier: 'Laticínio',
    lastPurchaseDate: '2026-12-01',
    priceHistory: [],
  },
  {
    id: 'ovos',
    name: 'Ovos',
    category: 'ingrediente',
    packageQty: 30,
    packageUnit: 'un',
    packagePrice: 24.0,
    supplier: 'Granja',
    lastPurchaseDate: '2026-12-01',
    priceHistory: [],
  },
  {
    id: 'caixa-12',
    name: 'Caixa 12 un',
    category: 'embalagem',
    packageQty: 10,
    packageUnit: 'un',
    packagePrice: 50.0,
    supplier: 'Embalagens',
    lastPurchaseDate: '2026-12-01',
    priceHistory: [],
  },
];

const donutsBase48: Recipe = {
  id: 'donuts-48',
  name: 'Donuts Artesanais',
  category: 'Doces Finos',
  isSubrecipe: false,
  yieldQty: 48,
  yieldUnit: 'un',
  prepTimeMinutes: 150,
  fixedActiveMinutes: 30,
  activeMinutesPerUnit: 2.5,
  restMinutes: 120,
  operationalLevel: 'moderada', // R$ 8/h
  manualOperationalRate: 8,
  laborLevel: 'manual',
  manualLaborRate: 40, // kept in DB unused — MUST NOT affect any calculation
  wastePercent: 0,
  deliveryCostPerUnit: 0,
  paymentFeePercent: 0,
  currentRetailPrice: 10,
  currentWholesalePrice: 8,
  photoUrl: '',
  instructions: '',
  notes: '',
  ingredients: [
    { ingredientId: 'farinha', qty: 1600, unit: 'g' }, // 1.6 kg -> R$ 9.60
    { ingredientId: 'leite', qty: 800, unit: 'ml' }, // 0.8 L -> R$ 4.00
    { ingredientId: 'ovos', qty: 8, unit: 'un' }, // R$ 6.40
  ],
  subrecipes: [],
  packaging: [
    { ingredientId: 'caixa-12', qty: 4, unit: 'un' }, // R$ 20.00
  ],
  updatedAt: '2026-12-27T00:00:00.000Z',
};

test('Donuts base 48: 12 = 25%, 24 = 50%, 48 = 100%, 96 = 200%', () => {
  const balances = { farinha: 2, leite: 1, ovos: 12, 'caixa-12': 5 };

  const plan12 = calculateProductionPlan(donutsBase48, 12, sampleIngredients, [donutsBase48], baseSettings, balances);
  assert.equal(plan12.factor, 0.25);
  assert.equal(plan12.factorPercent, 25);
  assert.equal(plan12.ingredientLines[0].scaledQty, 400);
  assert.equal(plan12.ingredientLines[1].scaledQty, 200);
  assert.equal(plan12.ingredientLines[2].scaledQty, 2);
  assert.equal(plan12.packagingLines[0].scaledQty, 1);

  const plan24 = calculateProductionPlan(donutsBase48, 24, sampleIngredients, [donutsBase48], baseSettings, balances);
  assert.equal(plan24.factor, 0.5);
  assert.equal(plan24.factorPercent, 50);
  assert.equal(plan24.ingredientLines[0].scaledQty, 800);
  assert.equal(plan24.ingredientLines[1].scaledQty, 400);
  assert.equal(plan24.ingredientLines[2].scaledQty, 4);
  assert.equal(plan24.packagingLines[0].scaledQty, 2);

  const plan96 = calculateProductionPlan(donutsBase48, 96, sampleIngredients, [donutsBase48], baseSettings, balances);
  assert.equal(plan96.factor, 2);
  assert.equal(plan96.factorPercent, 200);
  assert.equal(plan96.ingredientLines[0].scaledQty, 3200);
  assert.equal(plan96.ingredientLines[1].scaledQty, 1600);
  assert.equal(plan96.ingredientLines[2].scaledQty, 16);
  assert.equal(plan96.packagingLines[0].scaledQty, 8);
});

test('Donuts production time: 30 min fixed + 2.5 min/unit + 120 min rest (excluded from operational cost)', () => {
  const t12 = computeProductionTime(donutsBase48, 12);
  assert.equal(t12.usesStructuredTime, true);
  assert.equal(t12.activeMinutes, 60);
  assert.equal(t12.restMinutes, 120);
  assert.equal(t12.totalElapsedMinutes, 180);

  const t24 = computeProductionTime(donutsBase48, 24);
  assert.equal(t24.activeMinutes, 90);
  assert.equal(t24.restMinutes, 120);

  const t48 = computeProductionTime(donutsBase48, 48);
  assert.equal(t48.activeMinutes, 150);
  assert.equal(t48.restMinutes, 120);

  const t96 = computeProductionTime(donutsBase48, 96);
  assert.equal(t96.activeMinutes, 270);
  assert.equal(t96.restMinutes, 120);

  // Rest time is NOT billed as operational cost, and no labor enters direct cost
  const plan12 = calculateProductionPlan(donutsBase48, 12, sampleIngredients, [donutsBase48], baseSettings, {});
  assert.equal(plan12.costs.operationalCost, 8); // 60 min (1h) * R$ 8/h
  // Direct cost = Ingredients (20 * 0.25 = 5) + Packaging (20 * 0.25 = 5) + Op (8) = 18
  assert.equal(plan12.costs.directCost, 18);
  assert.equal(plan12.costs.totalCost, 18);
  assert.equal(Number(plan12.costs.unitCost.toFixed(4)), Number((18 / 12).toFixed(4)));
});

test('Stock shortage comparison converts units (kg/g, L/ml) and flags shortages accurately', () => {
  const balances = { farinha: 1, leite: 0.3, ovos: 10, 'caixa-12': 1 };

  const plan = calculateProductionPlan(donutsBase48, 24, sampleIngredients, [donutsBase48], baseSettings, balances);

  const farinha = plan.ingredientLines.find((l) => l.ingredientId === 'farinha')!;
  assert.equal(farinha.isShortage, false);
  assert.equal(farinha.stockAvailableInRecipeUnit, 1000);
  assert.equal(farinha.remainingInRecipeUnit, 200);

  const leite = plan.ingredientLines.find((l) => l.ingredientId === 'leite')!;
  assert.equal(leite.isShortage, true);
  assert.equal(leite.stockAvailableInRecipeUnit, 300);
  assert.equal(leite.missingQtyInRecipeUnit, 100);
  assert.equal(leite.missingQtyInCatalogUnit, 0.1);

  const caixa = plan.packagingLines.find((l) => l.ingredientId === 'caixa-12')!;
  assert.equal(caixa.isShortage, true);
  assert.equal(caixa.missingQtyInRecipeUnit, 1);

  assert.equal(plan.shortageCount, 2);
});

test('Legacy recipe without structured times matches RecipeCostBreakdown direct totals', () => {
  const legacy: Recipe = {
    ...donutsBase48,
    id: 'legacy-donut',
    yieldQty: 12,
    prepTimeMinutes: 60,
    fixedActiveMinutes: null,
    activeMinutesPerUnit: null,
    restMinutes: null,
    laborLevel: 'global',
    manualLaborRate: null,
  };

  const baseBreakdown = calculateRecipeBreakdown(legacy, sampleIngredients, [legacy], baseSettings);
  const plan24 = calculateProductionPlan(legacy, 24, sampleIngredients, [legacy], baseSettings, {});

  assert.equal(plan24.time.usesStructuredTime, false);
  assert.equal(plan24.time.activeMinutes, 120);
  assert.equal(Number(plan24.costs.totalCost.toFixed(6)), Number((baseBreakdown.totalBatchCost * 2).toFixed(6)));
  assert.equal(Number(plan24.costs.unitCost.toFixed(6)), Number(baseBreakdown.unitCost.toFixed(6)));
});

test('Consulting production plan never mutates recipe or stock balances', () => {
  const recipeSnapshot = JSON.stringify(donutsBase48);
  const balances = { farinha: 1.5, leite: 1, ovos: 12, 'caixa-12': 4 };
  const balancesSnapshot = JSON.stringify(balances);

  calculateProductionPlan(donutsBase48, 12, sampleIngredients, [donutsBase48], baseSettings, balances);
  calculateProductionPlan(donutsBase48, 96, sampleIngredients, [donutsBase48], baseSettings, balances);

  assert.equal(JSON.stringify(donutsBase48), recipeSnapshot);
  assert.equal(JSON.stringify(balances), balancesSnapshot);
});

test('Subrecipes scale properly and expand into consolidated stock deduction lines', () => {
  const subCreme: Recipe = {
    id: 'sub-creme',
    name: 'Creme Base',
    category: 'Recheios e Coberturas',
    isSubrecipe: true,
    yieldQty: 1,
    yieldUnit: 'receita',
    prepTimeMinutes: 20,
    operationalLevel: 'leve',
    manualOperationalRate: 4,
    wastePercent: 0,
    deliveryCostPerUnit: 0,
    paymentFeePercent: 0,
    currentRetailPrice: 0,
    currentWholesalePrice: 0,
    photoUrl: '',
    instructions: '',
    notes: '',
    ingredients: [
      { ingredientId: 'leite', qty: 500, unit: 'ml' },
    ],
    subrecipes: [],
    packaging: [],
    updatedAt: '2026-12-27T00:00:00.000Z',
  };

  const torta: Recipe = {
    ...donutsBase48,
    id: 'torta-10',
    name: 'Torta de Creme',
    category: 'Bolos e Tortas',
    yieldQty: 10,
    yieldUnit: 'fatia',
    fixedActiveMinutes: null,
    activeMinutesPerUnit: null,
    restMinutes: 240,
    ingredients: [{ ingredientId: 'leite', qty: 100, unit: 'ml' }],
    subrecipes: [{ recipeId: 'sub-creme', qty: 1 }],
    packaging: [],
  };

  const plan = calculateProductionPlan(torta, 20, sampleIngredients, [subCreme, torta], baseSettings, { leite: 1 });
  assert.equal(plan.factor, 2);
  assert.equal(plan.subrecipeLines[0].scaledQty, 2);
  const leiteDed = plan.deductionLines.find((d) => d.itemId === 'leite')!;
  assert.equal(leiteDed.deductionQty, 1.2);
  assert.equal(leiteDed.willGoNegative, true);
  assert.equal(leiteDed.fromSubrecipes.includes('Creme Base'), true);
});

test('Pie/cake detection, diameter scaling, shortcuts, and duration formatting', () => {
  assert.equal(isPieOrCakeRecipe({ category: 'Bolos e Tortas', yieldUnit: 'fatia', name: 'Torta' }), true);
  assert.equal(isPieOrCakeRecipe({ category: 'Doces Finos', yieldUnit: 'un', name: 'Donuts' }), false);

  assert.equal(computePieQtyFromDiameter(10, 20, 30), 22.5);
  assert.equal(computePieQtyFromDiameter(10, 20, 15), 5.63);

  assert.deepEqual(parseShortcutsInput('96, 12, 24 48, 24'), [12, 24, 48, 96]);
  assert.deepEqual(
    getEffectiveProductionShortcuts({ category: 'Bolos e Tortas', yieldUnit: 'fatia', name: 'Torta' }, {}),
    [6, 10, 12, 16, 24]
  );

  assert.equal(formatDurationMinutes(60), '60 min');
  assert.equal(formatDurationMinutes(90), '1h 30min');
  assert.equal(formatDurationMinutes(120), '2h');
  assert.equal(formatDurationMinutes(150), '2h 30min');
});

test('Financial summary calculates direct cost, sale, profit, and markup without labor', () => {
  const balances = { farinha: 5, leite: 5, ovos: 60, 'caixa-12': 10 };

  // Donuts 12 un: direct = 5+5+8 = 18, retail sale = 12 * 10 = 120, profit = 102
  const plan12 = calculateProductionPlan(donutsBase48, 12, sampleIngredients, [donutsBase48], baseSettings, balances);
  assert.equal(plan12.financials.channel, 'varejo');
  assert.equal(plan12.financials.hasSalePrice, true);
  assert.equal(plan12.financials.directCost, 18);
  assert.equal(plan12.financials.directUnitCost, 1.5);
  assert.equal(plan12.financials.totalSale, 120);
  assert.equal(plan12.financials.profit, 102);
  assert.equal(plan12.financials.unitProfit, 8.5);
  assert.equal(plan12.financials.profitMarkupPercent, 566.7);
  assert.equal(plan12.financials.profitMarginOnSalePercent, 85);
  assert.equal(plan12.financials.belowDirectCost, false);

  // Wholesale channel on 48 un: direct = 20+20+20 = 60, sale = 48 * 8 = 384, profit = 324
  const plan48Wholesale = calculateProductionPlan(
    donutsBase48,
    48,
    sampleIngredients,
    [donutsBase48],
    baseSettings,
    balances,
    'atacado'
  );
  assert.equal(plan48Wholesale.financials.channel, 'atacado');
  assert.equal(plan48Wholesale.financials.totalSale, 384);
  assert.equal(plan48Wholesale.financials.directCost, 60);
  assert.equal(plan48Wholesale.financials.profit, 324);
  assert.equal(plan48Wholesale.financials.unitProfit, 6.75);
  assert.equal(plan48Wholesale.financials.belowDirectCost, false);

  // Suggested per-recipe % fallback when no retail/wholesale price is set
  const noPriceRecipe: Recipe = {
    ...donutsBase48,
    profitPercent: 100,
    currentRetailPrice: 0,
    currentWholesalePrice: 0,
  };
  const planFallback = calculateProductionPlan(noPriceRecipe, 48, sampleIngredients, [noPriceRecipe], baseSettings, balances);
  assert.equal(planFallback.financials.channel, 'sugerido70');
  assert.equal(planFallback.financials.channelLabel, 'Sug. 100%');
  assert.equal(planFallback.financials.hasSalePrice, true);
  // directCost = 60, profitPercent = 100% -> sale = 120, profit = 60
  assert.equal(planFallback.financials.directCost, 60);
  assert.equal(planFallback.financials.totalSale, 120);
  assert.equal(planFallback.financials.profit, 60);
  assert.equal(planFallback.financials.belowDirectCost, false);
});

test('Below-direct-cost warning triggers accurately including delivery and payment fees', () => {
  const ing: Ingredient = {
    id: 'ing-direct-12',
    name: 'Insumos',
    category: 'ingrediente',
    packageQty: 1,
    packageUnit: 'un',
    packagePrice: 12,
    supplier: '',
    lastPurchaseDate: '2026-12-30',
    priceHistory: [],
  };
  const belowRecipe: Recipe = {
    ...donutsBase48,
    id: 'below-cost',
    yieldQty: 1,
    prepTimeMinutes: 30,
    fixedActiveMinutes: null,
    activeMinutesPerUnit: null,
    restMinutes: null,
    operationalLevel: 'manual',
    manualOperationalRate: 0,
    wastePercent: 0,
    ingredients: [{ ingredientId: 'ing-direct-12', qty: 1, unit: 'un' }],
    packaging: [],
    subrecipes: [],
    currentRetailPrice: 10, // below R$ 12 direct cost
    currentWholesalePrice: 12,
    deliveryCostPerUnit: 0,
    paymentFeePercent: 0,
  };

  const planBelow = calculateProductionPlan(belowRecipe, 1, [ing], [belowRecipe], baseSettings, {});
  assert.equal(planBelow.financials.directCost, 12);
  assert.equal(planBelow.financials.totalSale, 10);
  assert.equal(planBelow.financials.profit, -2);
  assert.equal(planBelow.financials.belowDirectCost, true);
  assert.equal(planBelow.financials.directCostShortfall, 2);
  assert.equal(planBelow.financials.minUnitPriceForDirectCost, 12);

  // With delivery R$ 1 + 10% fee, break-even price is (12 + 1) / 0.9 = 14.444... -> ceil to 14.45
  const withFees: Recipe = {
    ...belowRecipe,
    currentRetailPrice: 13,
    deliveryCostPerUnit: 1,
    paymentFeePercent: 10,
  };
  const planFees = calculateProductionPlan(withFees, 1, [ing], [withFees], baseSettings, {});
  assert.equal(planFees.financials.belowDirectCost, true);
  assert.equal(planFees.financials.profit, -1.3); // 13 - 12 - 1 - 1.3 = -1.3
  const minPrice = planFees.financials.minUnitPriceForDirectCost;
  const breakEvenCheck = calculateProductionPlan(
    { ...withFees, currentRetailPrice: minPrice },
    1,
    [ing],
    [{ ...withFees, currentRetailPrice: minPrice }],
    baseSettings,
    {}
  );
  assert.ok(breakEvenCheck.financials.profit >= -0.001);
  assert.ok(breakEvenCheck.financials.profit < 0.02);
  assert.equal(breakEvenCheck.financials.belowDirectCost, false);
});

test('Production log note formats and parses cost, sale, profit (and legacy notes)', () => {
  const note = buildProductionLogNote({
    recipeName: 'Donuts Artesanais',
    desiredQty: 12,
    yieldUnit: 'un',
    factor: 0.25,
    activeMinutes: 60,
    restMinutes: 120,
    totalCost: 18,
    totalSale: 120,
    profit: 102,
    hasSalePrice: true,
    userNotes: 'Encomenda Maria',
  });

  const parsed = parseProductionLogNote(note);
  assert.equal(parsed.header, 'Produção: Donuts Artesanais — 12 un');
  assert.equal(parsed.cost, 18);
  assert.equal(parsed.sale, 120);
  assert.equal(parsed.profit, 102);
  assert.equal(parsed.extraNotes, 'Encomenda Maria');

  // Legacy note with "No bolso R$" still parses profit gracefully
  const legacyWithNoBolso = parseProductionLogNote(
    'Produção: Bolo — 1 un | Tempo ativo: 1h | Custo R$ 20,00 · Venda R$ 50,00 · No bolso R$ 30,00 · Lucro líq. R$ 10,00'
  );
  assert.equal(legacyWithNoBolso.cost, 20);
  assert.equal(legacyWithNoBolso.sale, 50);
  assert.equal(legacyWithNoBolso.profit, 30);

  // Legacy note without financial tags falls back gracefully
  const legacyParsed = parseProductionLogNote('Produção antiga sem valores');
  assert.equal(legacyParsed.header, 'Produção antiga sem valores');
  assert.equal(legacyParsed.cost, null);
  assert.equal(legacyParsed.sale, null);
  assert.equal(legacyParsed.profit, null);
});

test('Recipe batch financials match RecipeCostBreakdown direct totals', () => {
  const breakdown = calculateRecipeBreakdown(donutsBase48, sampleIngredients, [donutsBase48], baseSettings);
  const f = computeRecipeBatchFinancials(donutsBase48, breakdown);

  assert.equal(f.directCost, Number(breakdown.directBatchCost.toFixed(4)));
  assert.equal(f.totalSale, 480);
  assert.equal(f.profit, Number((480 - breakdown.directBatchCost).toFixed(4)));
  assert.equal(f.unitProfit, Number(((480 - breakdown.directBatchCost) / 48).toFixed(4)));
  assert.equal(f.belowDirectCost, false);
});

test('Unused labor fields on Recipe and Settings NEVER affect any price, cost, or profit calculation', () => {
  const sLow: Settings = {
    ...baseSettings,
    desiredMonthlyIncome: 0,
    monthlyWorkHours: 160,
    hourlyLaborRate: 0,
    laborRates: { simples: 0, comum: 0, especial: 0 },
  };
  const sHigh: Settings = {
    ...baseSettings,
    desiredMonthlyIncome: 99000,
    monthlyWorkHours: 100,
    hourlyLaborRate: 990,
    laborRates: { simples: 500, comum: 750, especial: 1500 },
  };

  const rLow: Recipe = { ...donutsBase48, laborLevel: 'simples', manualLaborRate: 0 };
  const rHigh: Recipe = { ...donutsBase48, laborLevel: 'manual', manualLaborRate: 500 };

  const bLow = calculateRecipeBreakdown(rLow, sampleIngredients, [rLow], sLow);
  const bHigh = calculateRecipeBreakdown(rHigh, sampleIngredients, [rHigh], sHigh);
  assert.deepEqual(bLow, bHigh);

  const fLow = computeRecipeBatchFinancials(rLow, bLow, 'varejo');
  const fHigh = computeRecipeBatchFinancials(rHigh, bHigh, 'varejo');
  assert.deepEqual(fLow, fHigh);

  const pLow = calculateProductionPlan(rLow, 24, sampleIngredients, [rLow], sLow, {}, 'atacado');
  const pHigh = calculateProductionPlan(rHigh, 24, sampleIngredients, [rHigh], sHigh, {}, 'atacado');
  assert.deepEqual(pLow.costs, pHigh.costs);
  assert.deepEqual(pLow.financials, pHigh.financials);
});

test('Mandatory verification example: direct R$ 12,00, 100% profit -> suggested R$ 24,00, profit R$ 12,00, zero labor fields', () => {
  const exampleIng: Ingredient = {
    id: 'ing-12',
    name: 'Insumos diretos',
    category: 'ingrediente',
    packageQty: 1,
    packageUnit: 'un',
    packagePrice: 12.0,
    supplier: 'Fornecedor',
    lastPurchaseDate: '2026-12-30',
    priceHistory: [],
  };

  const exampleRecipe: Recipe = {
    id: 'ex-conferencia',
    name: 'Torta Conferência',
    category: 'Bolos e Tortas',
    isSubrecipe: false,
    yieldQty: 1,
    yieldUnit: 'un',
    prepTimeMinutes: 60,
    operationalLevel: 'manual',
    manualOperationalRate: 0, // direct cost strictly R$ 12,00
    laborLevel: 'manual',
    manualLaborRate: 50, // unused — must have ZERO effect
    wastePercent: 0,
    deliveryCostPerUnit: 0,
    paymentFeePercent: 0,
    profitPercent: 100,
    currentRetailPrice: 24,
    currentWholesalePrice: 10, // below direct cost -> triggers warning
    photoUrl: '',
    instructions: '',
    notes: '',
    ingredients: [{ ingredientId: 'ing-12', qty: 1, unit: 'un' }],
    subrecipes: [],
    packaging: [],
    updatedAt: '2026-12-30T00:00:00.000Z',
  };

  const b = calculateRecipeBreakdown(exampleRecipe, [exampleIng], [exampleRecipe], baseSettings);
  assert.equal(b.directUnitCost, 12);
  assert.equal(b.directBatchCost, 12);
  assert.equal(b.chosenProfitPercent, 100);
  assert.equal(b.suggestedPrice, 24);
  assert.equal(b.suggestedProfitUnit, 12);
  assert.equal(b.suggestedProfitBatch, 12);

  // Confirm no labor properties leak onto breakdown or price comparisons
  assert.equal('laborCost' in b, false);
  assert.equal('laborUnitCost' in b, false);
  assert.equal('suggestedLeftoverUnit' in b, false);

  // Varejo (R$ 24,00): lucro R$ 12,00, sem aviso
  assert.ok(b.retail);
  assert.equal(b.retail.profitAfterDirect, 12);
  assert.equal(b.retail.belowDirectCost, false);
  assert.equal('noBolso' in b.retail, false);
  assert.equal('leftoverAfterLabor' in b.retail, false);
  assert.equal('laborCostUnit' in b.retail, false);

  // Atacado (R$ 10,00): abaixo do custo direto -> aviso + mínimo R$ 12,00
  assert.ok(b.wholesale);
  assert.equal(b.wholesale.profitAfterDirect, -2);
  assert.equal(b.wholesale.belowDirectCost, true);
  assert.equal(b.wholesale.minUnitPrice, 12);

  const wholesalePlan = calculateProductionPlan(
    exampleRecipe,
    1,
    [exampleIng],
    [exampleRecipe],
    baseSettings,
    {},
    'atacado'
  );
  assert.equal(wholesalePlan.financials.directCost, 12);
  assert.equal(wholesalePlan.financials.totalSale, 10);
  assert.equal(wholesalePlan.financials.profit, -2);
  assert.equal(wholesalePlan.financials.belowDirectCost, true);
  assert.equal(wholesalePlan.financials.directCostShortfall, 2);
  assert.equal(wholesalePlan.financials.minUnitPriceForDirectCost, 12);

  // Panorama includes [50, 70, 100, 150, 200] with 100% highlighted
  assert.deepEqual(
    b.suggestedTiers.map((t) => t.marginPercent),
    [50, 70, 100, 150, 200]
  );
  const chosen = b.suggestedTiers.find((t) => t.isChosen)!;
  assert.equal(chosen.marginPercent, 100);
  assert.equal(chosen.perUnit, 24);
  assert.equal(chosen.profitPerUnit, 12);
  assert.equal(chosen.profitBatch, 12);
  assert.equal('laborUnit' in chosen, false);
  assert.equal('leftoverPerUnit' in chosen, false);

  // Per-recipe percentage differs (e.g., donut with custom 150% vs torta with 100%)
  const donut150: Recipe = { ...exampleRecipe, id: 'donut-150', name: 'Donut', profitPercent: 150 };
  const bDonut = calculateRecipeBreakdown(donut150, [exampleIng], [donut150], baseSettings);
  assert.equal(bDonut.chosenProfitPercent, 150);
  assert.equal(bDonut.suggestedPrice, 30);
  assert.equal(bDonut.suggestedProfitUnit, 18);

  // Custom non-preset % (e.g. 125%) is merged into panorama and highlighted
  const custom125: Recipe = { ...exampleRecipe, id: 'custom-125', profitPercent: 125 };
  const bCustom = calculateRecipeBreakdown(custom125, [exampleIng], [custom125], baseSettings);
  assert.deepEqual(
    bCustom.suggestedTiers.map((t) => t.marginPercent),
    [50, 70, 100, 125, 150, 200]
  );
  assert.equal(bCustom.suggestedTiers.find((t) => t.isChosen)?.marginPercent, 125);
});

test('Subrecipe contributes only its direct cost to parent recipe', () => {
  const ing: Ingredient = {
    id: 'farinha-sub',
    name: 'Farinha',
    category: 'ingrediente',
    packageQty: 1,
    packageUnit: 'kg',
    packagePrice: 10,
    supplier: '',
    lastPurchaseDate: '2026-12-30',
    priceHistory: [],
  };
  const sub: Recipe = {
    id: 'sub-massa',
    name: 'Massa',
    category: 'Bases e Massas',
    isSubrecipe: true,
    yieldQty: 1,
    yieldUnit: 'un',
    prepTimeMinutes: 60,
    operationalLevel: 'manual',
    manualOperationalRate: 2, // direct cost = 10 + 2 = 12
    laborLevel: 'manual',
    manualLaborRate: 999,
    wastePercent: 0,
    deliveryCostPerUnit: 0,
    paymentFeePercent: 0,
    profitPercent: 100,
    currentRetailPrice: 0,
    currentWholesalePrice: 0,
    photoUrl: '',
    instructions: '',
    notes: '',
    ingredients: [{ ingredientId: 'farinha-sub', qty: 1, unit: 'kg' }],
    subrecipes: [],
    packaging: [],
    updatedAt: '2026-12-30T00:00:00.000Z',
  };
  const parent: Recipe = {
    ...sub,
    id: 'parent-torta',
    name: 'Torta Final',
    isSubrecipe: false,
    manualOperationalRate: 0,
    manualLaborRate: 500,
    ingredients: [],
    subrecipes: [{ recipeId: 'sub-massa', qty: 1 }],
  };

  const b = calculateRecipeBreakdown(parent, [ing], [sub, parent], baseSettings);
  assert.equal(b.subrecipesCost, 12);
  assert.equal(b.directUnitCost, 12);
  assert.equal(b.suggestedPrice, 24);
  assert.equal(b.suggestedProfitUnit, 12);
});
