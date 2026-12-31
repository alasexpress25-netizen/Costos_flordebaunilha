import assert from 'node:assert/strict';
import test from 'node:test';
import { calculateRecipeBreakdown } from './calc';
import {
  buildProductionLogNote,
  calculateProductionPlan,
  computePieQtyFromDiameter,
  computeProductionTime,
  computeRecipeBatchFinancials,
  formatBRLRange,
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
  manualLaborRate: 40, // individual labor rate R$ 40/h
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
  assert.equal(plan12.ingredientLines[0].scaledQty, 400); // 1600 * 0.25 = 400g
  assert.equal(plan12.ingredientLines[1].scaledQty, 200); // 800 * 0.25 = 200ml
  assert.equal(plan12.ingredientLines[2].scaledQty, 2); // 8 * 0.25 = 2 ovos
  assert.equal(plan12.packagingLines[0].scaledQty, 1); // 4 * 0.25 = 1 caixa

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

test('Donuts production time: 30 min fixed + 2.5 min/unit + 120 min rest (excluded from labor)', () => {
  const t12 = computeProductionTime(donutsBase48, 12);
  assert.equal(t12.usesStructuredTime, true);
  assert.equal(t12.activeMinutes, 60); // 30 + 2.5 * 12
  assert.equal(t12.restMinutes, 120);
  assert.equal(t12.totalElapsedMinutes, 180);

  const t24 = computeProductionTime(donutsBase48, 24);
  assert.equal(t24.activeMinutes, 90); // 30 + 2.5 * 24
  assert.equal(t24.restMinutes, 120);

  const t48 = computeProductionTime(donutsBase48, 48);
  assert.equal(t48.activeMinutes, 150); // 30 + 2.5 * 48
  assert.equal(t48.restMinutes, 120);

  const t96 = computeProductionTime(donutsBase48, 96);
  assert.equal(t96.activeMinutes, 270); // 30 + 2.5 * 96
  assert.equal(t96.restMinutes, 120);

  // Verify rest time is NOT billed as labor or operational cost
  // And direct cost strictly EXCLUDES labor!
  const plan12 = calculateProductionPlan(donutsBase48, 12, sampleIngredients, [donutsBase48], baseSettings, {});
  assert.equal(plan12.costs.laborRatePerHour, 40);
  assert.equal(plan12.costs.laborCost, 40); // 60 min (1h) * R$ 40/h — NOT 180 min!
  assert.equal(plan12.costs.operationalCost, 8); // 60 min (1h) * R$ 8/h
  // Direct cost = Ingredients (20 * 0.25 = 5) + Packaging (20 * 0.25 = 5) + Op (8) = 18 (NO labor!)
  assert.equal(plan12.costs.directCost, 18);
  assert.equal(plan12.costs.totalCost, 18);
  assert.equal(Number(plan12.costs.unitCost.toFixed(4)), Number((18 / 12).toFixed(4)));
  // Reference total with labor = 18 + 40 = 58
  assert.equal(plan12.costs.totalWithLaborCost, 58);
});

test('Stock shortage comparison converts units (kg/g, L/ml) and flags shortages accurately', () => {
  // Available: 1 kg farinha (1000g), 0.3 L leite (300ml), 10 ovos, 1 caixa
  const balances = { farinha: 1, leite: 0.3, ovos: 10, 'caixa-12': 1 };

  // For 24 donuts we need: 800g farinha (ok), 400ml leite (short 100ml), 4 ovos (ok), 2 caixas (short 1)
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

test('Legacy recipe without structured times preserves exact existing pricing calculation', () => {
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
  assert.equal(plan24.time.activeMinutes, 120); // 60 * 2
  assert.equal(plan24.costs.laborRatePerHour, 25); // global rate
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

  // Produce 20 slices (2x torta) -> needs 2x sub-creme (1000ml leite) + 200ml direct leite = 1.2L leite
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

  // 20cm -> 30cm increases area by (30/20)^2 = 2.25x -> 10 * 2.25 = 22.5 slices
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

test('Financial summary separates cost without labor, labor, total cost, total sale, net profit, and take-home', () => {
  const balances = { farinha: 5, leite: 5, ovos: 60, 'caixa-12': 10 };

  // Donuts 12 un: direct = 5+5+8 = 18, labor = 40 (1h * 40), totalCost = 58, retail sale = 12 * 10 = 120
  const plan12 = calculateProductionPlan(donutsBase48, 12, sampleIngredients, [donutsBase48], baseSettings, balances);
  assert.equal(plan12.financials.channel, 'varejo');
  assert.equal(plan12.financials.hasSalePrice, true);
  assert.equal(plan12.financials.directCostWithoutLabor, 18);
  assert.equal(plan12.financials.laborCost, 40);
  assert.equal(plan12.financials.totalCostWithLabor, 58);
  assert.equal(plan12.financials.totalSale, 120);
  assert.equal(plan12.financials.netProfit, 62); // 120 - 58
  assert.equal(plan12.financials.totalGainWithLabor, 102); // 62 + 40 = 120 - 18
  assert.equal(plan12.financials.netMarginPercent, 51.7);
  assert.equal(plan12.financials.totalGainMarginPercent, 85);

  // Wholesale channel on 48 un: direct = 20+20+20 = 60, labor = 100 (2.5h * 40), totalCost = 160, sale = 48 * 8 = 384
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
  assert.equal(plan48Wholesale.financials.totalCostWithLabor, 160);
  assert.equal(plan48Wholesale.financials.netProfit, 224);
  assert.equal(plan48Wholesale.financials.totalGainWithLabor, 324); // 224 + 100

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
  // directCost = 60, profitPercent = 100% -> sale = 120, lucro (no bolso) = 60, MO = 100, sobra = -40
  assert.equal(planFallback.financials.directCostWithoutLabor, 60);
  assert.equal(planFallback.financials.totalSale, 120);
  assert.equal(planFallback.financials.profitAfterDirect, 60);
  assert.equal(planFallback.financials.leftoverAfterLabor, -40);
  assert.equal(planFallback.financials.scenarios.pessimisticUncovered, true);
});

test('Financial summary handles delivery, payment fees, and negative net profit while still positive take-home', () => {
  const lowPriceRecipe: Recipe = {
    ...donutsBase48,
    currentRetailPrice: 5, // 12 * 5 = R$ 60 sale
    deliveryCostPerUnit: 0.5, // 12 * 0.5 = R$ 6 delivery
    paymentFeePercent: 10, // 10% of 60 = R$ 6 fee
  };

  // direct = 18, labor = 40, totalCost = 58, sale = 60, delivery = 6, fee = 6
  // netProfit = 60 - 58 - 6 - 6 = -10 (doesn't pay full R$ 40/h labor rate!)
  // totalGainWithLabor = -10 + 40 = +30 (still puts R$ 30 in pocket!)
  const plan = calculateProductionPlan(lowPriceRecipe, 12, sampleIngredients, [lowPriceRecipe], baseSettings, {});
  assert.equal(plan.financials.totalSale, 60);
  assert.equal(plan.financials.deliveryCostTotal, 6);
  assert.equal(plan.financials.paymentFeeTotal, 6);
  assert.equal(plan.financials.netProfit, -10);
  assert.equal(plan.financials.totalGainWithLabor, 30);
});

test('Production log note formats and parses cost, sale, net profit (including negative), and take-home', () => {
  const note = buildProductionLogNote({
    recipeName: 'Donuts Artesanais',
    desiredQty: 12,
    yieldUnit: 'un',
    factor: 0.25,
    activeMinutes: 60,
    restMinutes: 120,
    totalCost: 58,
    totalSale: 60,
    netProfit: -10,
    totalGainWithLabor: 30,
    hasSalePrice: true,
    userNotes: 'Encomenda Maria',
  });

  const parsed = parseProductionLogNote(note);
  assert.equal(parsed.header, 'Produção: Donuts Artesanais — 12 un');
  assert.equal(parsed.cost, 58);
  assert.equal(parsed.sale, 60);
  assert.equal(parsed.netProfit, -10);
  assert.equal(parsed.totalGain, 30);
  assert.equal(parsed.extraNotes, 'Encomenda Maria');

  // Legacy note without financial tags falls back gracefully
  const legacyParsed = parseProductionLogNote('Produção antiga sem valores');
  assert.equal(legacyParsed.header, 'Produção antiga sem valores');
  assert.equal(legacyParsed.cost, null);
  assert.equal(legacyParsed.sale, null);
});

test('Recipe batch financials match existing RecipeCostBreakdown direct-cost-first totals', () => {
  const breakdown = calculateRecipeBreakdown(donutsBase48, sampleIngredients, [donutsBase48], baseSettings);
  const f = computeRecipeBatchFinancials(donutsBase48, breakdown);

  assert.equal(f.directCostWithoutLabor, Number(breakdown.directBatchCost.toFixed(4)));
  assert.equal(f.laborCost, Number(breakdown.laborCost.toFixed(4)));
  assert.equal(f.totalCostWithLabor, Number(breakdown.totalWithLaborBatchCost.toFixed(4)));
  assert.equal(f.totalSale, 480);
  assert.equal(f.profitAfterDirect, Number((480 - breakdown.directBatchCost).toFixed(4)));
  assert.equal(f.leftoverAfterLabor, Number((480 - breakdown.directBatchCost - breakdown.laborCost).toFixed(4)));
  assert.equal(f.totalGainWithLabor, f.profitAfterDirect);
});

test('Three labor scenarios (otimista -20%, realista base, pessimista +30%) produce profit range and constant noBolso', () => {
  // Donuts 48 un: directCost = 60, baseLabor = 100 (150 min * R$ 40/h), retail sale = 480
  const plan = calculateProductionPlan(donutsBase48, 48, sampleIngredients, [donutsBase48], baseSettings, {});
  const s = plan.financials.scenarios;

  // Otimista: 0.8x = 120 min, MO = 80, totalCost = 140, profit = 340, noBolso = 420
  assert.equal(s.otimista.laborMinutes, 120);
  assert.equal(s.otimista.laborCost, 80);
  assert.equal(s.otimista.totalCost, 140);
  assert.equal(s.otimista.netProfit, 340);
  assert.equal(s.otimista.noBolso, 420);
  assert.equal(s.otimista.coversLabor, true);

  // Realista: 1.0x = 150 min, MO = 100, totalCost = 160, profit = 320, noBolso = 420
  assert.equal(s.realista.laborMinutes, 150);
  assert.equal(s.realista.laborCost, 100);
  assert.equal(s.realista.totalCost, 160);
  assert.equal(s.realista.netProfit, 320);
  assert.equal(s.realista.noBolso, 420);
  assert.equal(s.realista.coversLabor, true);

  // Pessimista: 1.3x = 195 min, MO = 130, totalCost = 190, profit = 290, noBolso = 420
  assert.equal(s.pessimista.laborMinutes, 195);
  assert.equal(s.pessimista.laborCost, 130);
  assert.equal(s.pessimista.totalCost, 190);
  assert.equal(s.pessimista.netProfit, 290);
  assert.equal(s.pessimista.noBolso, 420);
  assert.equal(s.pessimista.coversLabor, true);

  // Range summary & flags
  assert.equal(s.profitMin, 290);
  assert.equal(s.profitMax, 340);
  assert.equal(s.laborMin, 80);
  assert.equal(s.laborMax, 130);
  assert.equal(s.pessimisticUncovered, false);
  assert.equal(s.realisticUncovered, false);
  assert.equal(s.directCostUncovered, false);
  assert.match(formatBRLRange(290, 340), /290,00.*a.*340,00/);
  assert.doesNotMatch(formatBRLRange(100, 100), / a /);
});

test('Warning triggers when sale covers realista MO but NOT pessimista MO, with accurate break-even price', () => {
  // 48 un * 3.645833... = R$ 175 sale; direct = 60, realista MO = 100 (profit +15), pessimista MO = 130 (profit -15)
  const tightRecipe: Recipe = {
    ...donutsBase48,
    currentRetailPrice: 175 / 48,
    deliveryCostPerUnit: 0,
    paymentFeePercent: 0,
  };
  const plan = calculateProductionPlan(tightRecipe, 48, sampleIngredients, [tightRecipe], baseSettings, {});
  const s = plan.financials.scenarios;

  assert.equal(s.otimista.coversLabor, true);
  assert.equal(s.realista.coversLabor, true);
  assert.equal(s.pessimista.coversLabor, false);
  assert.equal(s.pessimisticUncovered, true);
  assert.equal(s.realisticUncovered, false);
  assert.equal(s.directCostUncovered, false);
  assert.equal(Number(s.pessimisticShortfall.toFixed(2)), 15);
  assert.equal(Number(s.realista.noBolso.toFixed(2)), 115);

  // Verify break-even price with fees & delivery actually gives netProfit ≈ 0 in pessimistic scenario
  const feeRecipe: Recipe = {
    ...donutsBase48,
    currentRetailPrice: 3.5,
    deliveryCostPerUnit: 0.5,
    paymentFeePercent: 10,
  };
  const feePlan = calculateProductionPlan(feeRecipe, 48, sampleIngredients, [feeRecipe], baseSettings, {});
  const breakEven = feePlan.financials.scenarios.minUnitPriceForPessimistic;
  const breakEvenCheck = calculateProductionPlan(
    { ...feeRecipe, currentRetailPrice: breakEven },
    48,
    sampleIngredients,
    [{ ...feeRecipe, currentRetailPrice: breakEven }],
    baseSettings,
    {}
  );
  assert.ok(Math.abs(breakEvenCheck.financials.scenarios.pessimista.netProfit) < 0.05);
});

test('Mandatory verification example: direct R$ 12,00, 100% profit -> suggested R$ 24,00, profit R$ 12,00, MO R$ 5,00 -> sobra R$ 7,00', () => {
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
    manualLaborRate: 5, // MO estimada R$ 5,00
    wastePercent: 0,
    deliveryCostPerUnit: 0,
    paymentFeePercent: 0,
    profitPercent: 100, // 100% sobre custo direto
    currentRetailPrice: 24,
    currentWholesalePrice: 18,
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
  assert.equal(b.laborUnitCost, 5);
  assert.equal(b.suggestedLeftoverUnit, 7);

  // Varejo (R$ 24,00): lucro R$ 12,00 (= no bolso), MO R$ 5,00, sobra R$ 7,00
  assert.ok(b.retail);
  assert.equal(b.retail.profitAfterDirect, 12);
  assert.equal(b.retail.noBolso, 12);
  assert.equal(b.retail.laborCostUnit, 5);
  assert.equal(b.retail.leftoverAfterLabor, 7);

  // Atacado (R$ 18,00): lucro R$ 6,00 (= no bolso), MO R$ 5,00, sobra R$ 1,00; pessimista MO = R$ 6,50 -> warning!
  assert.ok(b.wholesale);
  assert.equal(b.wholesale.profitAfterDirect, 6);
  assert.equal(b.wholesale.noBolso, 6);
  assert.equal(b.wholesale.leftoverAfterLabor, 1);

  const wholesalePlan = calculateProductionPlan(
    exampleRecipe,
    1,
    [exampleIng],
    [exampleRecipe],
    baseSettings,
    {},
    'atacado'
  );
  assert.equal(wholesalePlan.financials.profitAfterDirect, 6);
  assert.equal(wholesalePlan.financials.leftoverAfterLabor, 1);
  assert.equal(wholesalePlan.financials.scenarios.otimista.laborCost, 4);
  assert.equal(wholesalePlan.financials.scenarios.otimista.leftover, 2);
  assert.equal(wholesalePlan.financials.scenarios.realista.laborCost, 5);
  assert.equal(wholesalePlan.financials.scenarios.realista.leftover, 1);
  assert.equal(wholesalePlan.financials.scenarios.pessimista.laborCost, 6.5);
  assert.equal(wholesalePlan.financials.scenarios.pessimista.leftover, -0.5);
  assert.equal(wholesalePlan.financials.scenarios.pessimisticUncovered, true);
  assert.equal(wholesalePlan.financials.scenarios.minUnitPriceForPessimistic, 18.5);

  // Changing labor rate MUST NOT change direct cost, suggested price, or profit (lucro)!
  const higherLaborRecipe: Recipe = { ...exampleRecipe, manualLaborRate: 10 };
  const b2 = calculateRecipeBreakdown(higherLaborRecipe, [exampleIng], [higherLaborRecipe], baseSettings);
  assert.equal(b2.directUnitCost, 12);
  assert.equal(b2.suggestedPrice, 24);
  assert.equal(b2.suggestedProfitUnit, 12);
  assert.equal(b2.laborUnitCost, 10);
  assert.equal(b2.suggestedLeftoverUnit, 2);

  // Panorama includes [50, 70, 100, 150, 200] with 100% highlighted
  assert.deepEqual(
    b.suggestedTiers.map((t) => t.marginPercent),
    [50, 70, 100, 150, 200]
  );
  const chosen = b.suggestedTiers.find((t) => t.isChosen)!;
  assert.equal(chosen.marginPercent, 100);
  assert.equal(chosen.perUnit, 24);
  assert.equal(chosen.profitPerUnit, 12);
  assert.equal(chosen.leftoverPerUnit, 7);

  // Per-recipe percentage differs (e.g., donut with custom 150% vs torta with 100%)
  const donut150: Recipe = { ...exampleRecipe, id: 'donut-150', name: 'Donut', profitPercent: 150 };
  const bDonut = calculateRecipeBreakdown(donut150, [exampleIng], [donut150], baseSettings);
  assert.equal(bDonut.chosenProfitPercent, 150);
  assert.equal(bDonut.suggestedPrice, 30); // 12 + 150% = 30
  assert.equal(bDonut.suggestedProfitUnit, 18); // 30 - 12 = 18
  assert.equal(bDonut.suggestedLeftoverUnit, 13); // 18 - 5 = 13

  // Custom non-preset % (e.g. 125%) is merged into panorama and highlighted
  const custom125: Recipe = { ...exampleRecipe, id: 'custom-125', profitPercent: 125 };
  const bCustom = calculateRecipeBreakdown(custom125, [exampleIng], [custom125], baseSettings);
  assert.deepEqual(
    bCustom.suggestedTiers.map((t) => t.marginPercent),
    [50, 70, 100, 125, 150, 200]
  );
  assert.equal(bCustom.suggestedTiers.find((t) => t.isChosen)?.marginPercent, 125);
});

test('Subrecipe contributes only its direct cost (no labor leak) to parent recipe', () => {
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
    manualLaborRate: 50, // labor R$ 50 must NOT leak into parent's direct cost!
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
    manualLaborRate: 5,
    ingredients: [],
    subrecipes: [{ recipeId: 'sub-massa', qty: 1 }],
  };

  const b = calculateRecipeBreakdown(parent, [ing], [sub, parent], baseSettings);
  assert.equal(b.subrecipesCost, 12); // direct cost only, NOT 62!
  assert.equal(b.directUnitCost, 12);
  assert.equal(b.suggestedPrice, 24);
  assert.equal(b.laborUnitCost, 5);
  assert.equal(b.suggestedLeftoverUnit, 7);
});
