export type Unit = 'g' | 'kg' | 'ml' | 'L' | 'un';

export type UnitFamily = 'mass' | 'volume' | 'count';

export type IngredientCategory = 'ingrediente' | 'embalagem';

export type OperationalLevelKey = 'leve' | 'moderada' | 'intensa' | 'manual';

export type LaborLevelKey = 'global' | 'simples' | 'comum' | 'especial' | 'manual';

export interface PriceHistoryEntry {
  date: string; // ISO date string (YYYY-MM-DD)
  price: number; // package price in R$
  packageQty: number;
  unit: Unit;
  supplier?: string;
}

export interface Ingredient {
  id: string;
  name: string;
  category: IngredientCategory;
  packageQty: number;
  packageUnit: Unit;
  packagePrice: number;
  supplier: string;
  lastPurchaseDate: string; // YYYY-MM-DD
  priceHistory: PriceHistoryEntry[];
  notes?: string;
  active?: boolean;
  isExample?: boolean;
}

export interface BatchPriceChange {
  original: Ingredient;
  updated: Ingredient;
}

export interface RecipeIngredientItem {
  ingredientId: string;
  qty: number;
  unit: Unit;
}

export interface RecipeSubrecipeItem {
  recipeId: string;
  qty: number; // units of the subrecipe output (can be fractional like 0.5 or 1.5)
}

export interface Recipe {
  id: string;
  name: string;
  category: string;
  isSubrecipe: boolean;
  yieldQty: number;
  yieldUnit: string; // e.g., 'un', 'fatia', 'disco', 'receita', 'dúzia'
  prepTimeMinutes: number;
  fixedActiveMinutes?: number | null; // tempo fixo ativo (min) para preparo base (tela Produzi)
  activeMinutesPerUnit?: number | null; // tempo ativo por unidade/porção (min) (tela Produzi)
  restMinutes?: number | null; // tempo de descanso/espera (min), separado e não conta como mão de obra
  operationalLevel: OperationalLevelKey;
  manualOperationalRate: number; // R$/hora when level === 'manual'
  laborLevel?: LaborLevelKey; // 'global' (ou indefinido) mantém tarifa global em receitas antigas
  manualLaborRate?: number | null; // R$/hora when laborLevel === 'manual'
  wastePercent: number; // % sobre ingredientes (e subreceitas de massa/recheio)
  deliveryCostPerUnit: number; // R$ por unidade
  paymentFeePercent: number; // % sobre o preço de venda
  profitPercent?: number; // % de lucro sobre o custo direto (editável por receita; salvo em receitas.margem)
  currentRetailPrice: number; // Varejo por unidade (0 = não informado)
  currentWholesalePrice: number; // Atacado por unidade (0 = não informado)
  photoUrl: string; // compressed data URL or bundled asset path
  instructions: string; // modo de preparo
  notes: string; // observações
  ingredients: RecipeIngredientItem[];
  subrecipes: RecipeSubrecipeItem[];
  packaging: RecipeIngredientItem[];
  updatedAt: string;
  isExample?: boolean;
}

export interface OperationalLevelsConfig {
  leve: number; // R$/hora
  moderada: number; // R$/hora
  intensa: number; // R$/hora
}

export interface LaborRatesConfig {
  simples: number; // R$/hora
  comum: number; // R$/hora
  especial: number; // R$/hora
}

export interface Settings {
  desiredMonthlyIncome: number; // R$
  monthlyWorkHours: number; // horas/mês
  hourlyLaborRate: number; // calculado = desiredMonthlyIncome / monthlyWorkHours
  laborRates?: LaborRatesConfig;
  operationalLevels: OperationalLevelsConfig;
  defaultMargins: [number, number, number]; // default [50, 70, 100]
  productionShortcuts?: number[]; // atalhos de quantidade na tela Produzi (ex.: [12, 24, 48, 96])
  businessName: string;
}

export interface AppData {
  ingredients: Ingredient[];
  recipes: Recipe[];
  settings: Settings;
  version: number;
}

export interface SupabaseConfig {
  supabaseUrl: string;
  supabaseAnonKey: string;
}

export type SyncStatus =
  | { state: 'local'; message: string }
  | { state: 'saving'; message: string }
  | { state: 'saved'; message: string; timestamp: string }
  | { state: 'offline'; message: string }
  | { state: 'error'; message: string }
  | { state: 'conflict'; message: string; serverUpdatedAt: string; serverUpdatedBy?: string };

export interface PriceComparison {
  price: number;
  grossProfit: number; // price - directUnitCost (antes de entrega e taxa)
  netProfit: number; // lucro = price - directUnitCost - delivery - paymentFee (= noBolso)
  profitAfterDirect: number; // mesmo que netProfit: lucro real sobre o custo direto
  noBolso: number; // lucro inteiro (mão de obra + sobra)
  laborCostUnit: number; // mão de obra estimada (realista) por unidade
  leftoverAfterLabor: number; // sobra depois da mão de obra = profitAfterDirect - laborCostUnit
  paymentFeeAmount: number;
  markupOnCostPercent: number; // (price - directUnitCost) / directUnitCost * 100
  netMarginOnPricePercent: number; // profitAfterDirect / price * 100
  diffVsSuggested: number; // price - suggestedPrice (no % da receita)
  diffVsSuggested70: number; // alias legado para compatibilidade
}

export interface SuggestedTier {
  marginPercent: number; // % sobre o custo direto (ex.: 50, 70, 100, 150, 200)
  isChosen: boolean; // true quando coincide com o percentual escolhido na receita
  perUnit: number; // directUnitCost * (1 + marginPercent / 100)
  perUnitWithFees: number; // ajustado para preservar o lucro líquido sobre o custo direto após entrega e taxa
  perBox6: number;
  perDozen: number;
  profitPerUnit: number; // perUnit - directUnitCost
  profitBatch: number; // profitPerUnit * yieldQty
  laborUnit: number; // mão de obra estimada (realista) por unidade
  leftoverPerUnit: number; // profitPerUnit - laborUnit
  leftoverBatch: number; // profitBatch - laborCost
}

export interface IngredientLineCost {
  ingredientId: string;
  name: string;
  qty: number;
  unit: Unit;
  unitCostDisplay: string;
  totalCost: number;
  incompatibleUnit: boolean;
  missing: boolean;
}

export interface SubrecipeLineCost {
  recipeId: string;
  name: string;
  qty: number;
  yieldUnit: string;
  costPerUnit: number;
  totalCost: number;
  cycleDetected: boolean;
  missing: boolean;
}

export interface RecipeCostBreakdown {
  ingredientsRawCost: number;
  subrecipesCost: number;
  wasteCost: number;
  ingredientsWithWasteCost: number;
  packagingCost: number;
  operationalRatePerHour: number;
  operationalCost: number;
  laborRatePerHour: number;
  laborCost: number; // estimada realista do lote (NÃO entra no custo direto)
  laborUnitCost: number; // estimada realista por unidade
  directBatchCost: number; // ingredientes + subreceitas + perda + embalagens + operacional (SEM MO)
  directUnitCost: number; // directBatchCost / yieldQty (SEM MO)
  totalWithLaborBatchCost: number; // referência: directBatchCost + laborCost
  unitWithLaborCost: number; // referência: totalWithLaborBatchCost / yieldQty
  totalBatchCost: number; // igual a directBatchCost (custo direto, sem mão de obra)
  unitCost: number; // igual a directUnitCost (custo direto por unidade, sem mão de obra)
  unitCostWithDelivery: number; // directUnitCost + deliveryCost
  box6Cost: number;
  dozenCost: number;
  chosenProfitPercent: number; // % de lucro sobre custo direto salvo na receita
  suggestedPrice: number; // directUnitCost * (1 + chosenProfitPercent / 100)
  suggestedPriceWithFees: number; // ajustado para entrega + taxa
  suggestedProfitUnit: number; // suggestedPrice - directUnitCost
  suggestedProfitBatch: number; // suggestedProfitUnit * yieldQty
  suggestedLeftoverUnit: number; // suggestedProfitUnit - laborUnitCost
  suggestedLeftoverBatch: number; // suggestedProfitBatch - laborCost
  ingredientLines: IngredientLineCost[];
  subrecipeLines: SubrecipeLineCost[];
  packagingLines: IngredientLineCost[];
  suggestedTiers: SuggestedTier[]; // panorama de percentuais (50, 70, 100, 150, 200 + custom da receita)
  retail: PriceComparison | null;
  wholesale: PriceComparison | null;
  hasCycle: boolean;
  hasIncompatibleUnit: boolean;
}

export interface RecipeImpact {
  recipeId: string;
  recipeName: string;
  isSubrecipe: boolean;
  oldUnitCost: number;
  newUnitCost: number;
  diffUnitCost: number;
  diffPercent: number;
}

export type OrderStatus = 'pendiente' | 'confirmado' | 'entregado' | 'cancelado';

export interface OrderItem {
  name: string;
  qty: number;
  unitPrice?: number;
  subtotal?: number;
}

export interface OrderRecord {
  id: string | number;
  createdAt: string;
  customerName: string;
  customerPhone: string;
  items: OrderItem[];
  total: number;
  channel: string;
  paymentMethod: string;
  status: OrderStatus;
  statusColumn: 'status' | 'estado';
}

export type StockMovementType = 'entrada_compra' | 'saida_producao' | 'ajuste' | 'perda';

export interface StockMovement {
  id: string;
  itemType: IngredientCategory;
  itemId: string;
  movementType: StockMovementType;
  quantity: number; // positivo na entrada, negativo na saída/perda/ajuste para baixo
  unit: Unit;
  unitCost: number | null;
  recipeId: string | null;
  orderId: string | null;
  notes: string;
  createdBy: string;
  createdAt: string;
}

export interface StockDeductionLine {
  itemId: string;
  itemType: IngredientCategory;
  name: string;
  catalogUnit: Unit;
  deductionQty: number; // quantidade positiva a ser baixada na unidade do cadastro
  unitCost: number | null;
  currentBalance: number;
  projectedBalance: number;
  willGoNegative: boolean;
  fromSubrecipes: string[];
  incompatibleUnit: boolean;
}

export interface ShoppingSuggestion {
  itemId: string;
  itemType: IngredientCategory;
  name: string;
  unit: Unit;
  supplier: string;
  balance: number;
  minimum: number;
  suggestedQty: number;
}

export interface Customer {
  id: string;
  name: string;
  phone: string;
  address: string;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export type AgendaStatus = 'pendente' | 'em_producao' | 'entregue' | 'cancelado';

export interface AgendaItem {
  id: string;
  customerId: string | null;
  orderId: string | null;
  title: string;
  deliveryDate: string; // YYYY-MM-DD
  deliveryTime: string; // HH:MM or ''
  description: string;
  status: AgendaStatus;
  createdAt: string;
  updatedAt: string;
}

export type FinanceEntryType = 'receita' | 'despesa';

export interface FinanceEntry {
  id: string;
  type: FinanceEntryType;
  category: string;
  description: string;
  amount: number;
  date: string; // YYYY-MM-DD
  paid: boolean;
  orderId: string | null;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export type ActiveRoute =
  | 'dashboard'
  | 'recipes'
  | 'ingredients'
  | 'stock'
  | 'orders'
  | 'customers'
  | 'agenda'
  | 'finance'
  | 'labels'
  | 'settings'
  | 'editor'
  | 'sheet'
  | 'produce';
