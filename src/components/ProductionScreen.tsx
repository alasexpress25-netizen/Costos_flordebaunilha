import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  History,
  Pencil,
  RefreshCw,
  SlidersHorizontal,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { formatBRL, formatPercent, formatQty } from '../lib/calc';
import {
  PIE_SIZE_PRESETS,
  calculateProductionPlan,
  computePieQtyFromDiameter,
  formatBRLRange,
  formatDurationMinutes,
  getDefaultSaleChannel,
  getEffectiveProductionShortcuts,
  getLaborLevelLabel,
  isPieOrCakeRecipe,
  parseProductionLogNote,
  parseShortcutsInput,
} from '../lib/production';
import type { ProductionSaleChannel, ScaledProductionItemLine } from '../lib/production';
import { formatStockQty } from '../lib/stock';
import type { AppData, Recipe, StockDeductionLine, StockMovement } from '../types';

interface ProductionScreenProps {
  recipe: Recipe;
  data: AppData;
  balances: Record<string, number>;
  movements: StockMovement[];
  tablesReady: boolean;
  onBack: () => void;
  onEditRecipe: () => void;
  onSaveShortcuts: (shortcuts: number[]) => void;
  onConfirmProduction: (params: {
    recipe: Recipe;
    desiredQty: number;
    factor: number;
    activeMinutes: number;
    restMinutes: number;
    estimatedTotalCost: number;
    estimatedTotalSale?: number;
    estimatedNetProfit?: number;
    estimatedTotalGainWithLabor?: number;
    hasSalePrice?: boolean;
    lines: StockDeductionLine[];
    notes: string;
  }) => Promise<{ ok: boolean; error: string | null }>;
}

function parseLocaleNumber(raw: string): number {
  const cleaned = raw.trim().replace(',', '.');
  if (!cleaned) return NaN;
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : NaN;
}

function formatFactor(value: number): string {
  return value.toLocaleString('pt-BR', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  });
}

function formatDateTimeBR(iso: string): string {
  try {
    return new Date(iso).toLocaleString('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

export function ProductionScreen({
  recipe,
  data,
  balances,
  movements,
  tablesReady,
  onBack,
  onEditRecipe,
  onSaveShortcuts,
  onConfirmProduction,
}: ProductionScreenProps) {
  const isPie = useMemo(() => isPieOrCakeRecipe(recipe), [recipe]);
  const baseYieldQty = recipe.yieldQty > 0 ? recipe.yieldQty : 1;

  const shortcuts = useMemo(
    () => getEffectiveProductionShortcuts(recipe, data.settings),
    [recipe, data.settings]
  );

  // Input state (pure local state — never mutates recipe or stock!)
  const [inputMode, setInputMode] = useState<'qty' | 'pie'>('qty');
  const [qtyInput, setQtyInput] = useState<string>(String(baseYieldQty));
  const [baseDiameter, setBaseDiameter] = useState<string>('20');
  const [targetDiameter, setTargetDiameter] = useState<string>('25');
  const [saleChannel, setSaleChannel] = useState<ProductionSaleChannel>(() =>
    getDefaultSaleChannel(recipe)
  );

  // Configurable shortcuts inline editor
  const [editingShortcuts, setEditingShortcuts] = useState(false);
  const [shortcutsDraft, setShortcutsDraft] = useState<string>(shortcuts.join(', '));
  const [shortcutsError, setShortcutsError] = useState<string | null>(null);

  // Confirm flow state
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const parsedQty = parseLocaleNumber(qtyInput);
  const desiredQty = Number.isFinite(parsedQty) && parsedQty > 0 ? parsedQty : 0;

  const plan = useMemo(
    () =>
      calculateProductionPlan(
        recipe,
        desiredQty,
        data.ingredients,
        data.recipes,
        data.settings,
        balances,
        saleChannel
      ),
    [recipe, desiredQty, data.ingredients, data.recipes, data.settings, balances, saleChannel]
  );

  // Batch comparison list across shortcuts + base yield (or pie presets when in pie mode)
  const batchComparisonRows = useMemo(() => {
    const qtySet = new Set<number>();
    if (isPie && inputMode === 'pie') {
      for (const preset of PIE_SIZE_PRESETS) qtySet.add(preset.portions);
    } else {
      for (const q of shortcuts) qtySet.add(q);
    }
    qtySet.add(baseYieldQty);

    return Array.from(qtySet)
      .sort((a, b) => a - b)
      .map((qty) =>
        calculateProductionPlan(
          recipe,
          qty,
          data.ingredients,
          data.recipes,
          data.settings,
          balances,
          saleChannel
        )
      );
  }, [
    isPie,
    inputMode,
    shortcuts,
    baseYieldQty,
    recipe,
    data.ingredients,
    data.recipes,
    data.settings,
    balances,
    saleChannel,
  ]);

  // Recent production records for this recipe (grouped from stock movements)
  const recentProductions = useMemo(() => {
    const groups = new Map<
      string,
      { key: string; createdAt: string; notes: string; itemCount: number; createdBy: string }
    >();

    for (const mov of movements) {
      if (mov.movementType !== 'saida_producao' || mov.recipeId !== recipe.id) continue;
      const minuteBucket = mov.createdAt.slice(0, 16);
      const groupKey = `${minuteBucket}::${mov.notes}`;
      const existing = groups.get(groupKey);
      if (existing) {
        existing.itemCount += 1;
      } else {
        groups.set(groupKey, {
          key: groupKey,
          createdAt: mov.createdAt,
          notes: mov.notes,
          itemCount: 1,
          createdBy: mov.createdBy,
        });
      }
    }

    return Array.from(groups.values())
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, 6);
  }, [movements, recipe.id]);

  const setDesiredQtyValue = (next: number) => {
    setErrorMsg(null);
    setSuccessMsg(null);
    const cleaned = Number(next.toFixed(2));
    setQtyInput(String(cleaned > 0 ? cleaned : ''));
  };

  const handleOpenShortcutsEditor = () => {
    setShortcutsDraft(shortcuts.join(', '));
    setShortcutsError(null);
    setEditingShortcuts((prev) => !prev);
  };

  const handleSaveShortcuts = () => {
    const parsed = parseShortcutsInput(shortcutsDraft);
    if (parsed.length === 0) {
      setShortcutsError('Informe ao menos um número maior que zero (ex.: 12, 24, 48, 96).');
      return;
    }
    onSaveShortcuts(parsed);
    setShortcutsError(null);
    setEditingShortcuts(false);
  };

  const handleApplyDiameter = () => {
    const baseD = parseLocaleNumber(baseDiameter);
    const targetD = parseLocaleNumber(targetDiameter);
    if (!Number.isFinite(baseD) || baseD <= 0 || !Number.isFinite(targetD) || targetD <= 0) {
      return;
    }
    const nextQty = computePieQtyFromDiameter(baseYieldQty, baseD, targetD);
    if (nextQty > 0) {
      setDesiredQtyValue(nextQty);
    }
  };

  const handleConfirm = async () => {
    if (saving) return;
    setErrorMsg(null);
    setSuccessMsg(null);

    if (!tablesReady) {
      setErrorMsg('Execute supabase/estoque.sql no Supabase antes de confirmar baixas de produção.');
      return;
    }
    if (desiredQty <= 0) {
      setErrorMsg('Informe uma quantidade desejada maior que zero.');
      return;
    }
    const validLines = plan.deductionLines.filter((l) => !l.incompatibleUnit && l.deductionQty > 0);
    if (validLines.length === 0) {
      setErrorMsg('Esta receita não possui ingredientes ou embalagens válidos para baixar do estoque.');
      return;
    }

    setSaving(true);
    const res = await onConfirmProduction({
      recipe,
      desiredQty,
      factor: plan.factor,
      activeMinutes: plan.time.activeMinutes,
      restMinutes: plan.time.restMinutes,
      estimatedTotalCost: plan.costs.totalCost,
      estimatedTotalSale: plan.financials.totalSale,
      estimatedNetProfit: plan.financials.netProfit,
      estimatedTotalGainWithLabor: plan.financials.totalGainWithLabor,
      hasSalePrice: plan.financials.hasSalePrice,
      lines: validLines,
      notes: notes.trim(),
    });
    setSaving(false);

    if (!res.ok) {
      setErrorMsg(res.error || 'Não foi possível registrar a produção e baixar do estoque.');
      return;
    }

    setNotes('');
    setSuccessMsg(
      `Produção confirmada: ${formatQty(desiredQty)} ${recipe.yieldUnit} (${formatFactor(plan.factorPercent)}%). Estoque atualizado com ${validLines.length} ${validLines.length === 1 ? 'item baixado' : 'itens baixados'}.`
    );
  };

  const renderScaledTable = (
    title: string,
    lines: ScaledProductionItemLine[],
    emptyLabel: string
  ) => (
    <section className="bg-white border border-[#E6E2DB] rounded-lg overflow-hidden">
      <div className="px-5 py-3.5 border-b border-[#E6E2DB] flex items-center justify-between gap-3">
        <h2 className="font-display text-lg font-semibold text-[#1F1B18]">{title}</h2>
        <span className="text-xs text-[#6B645C] font-mono tabular-nums">
          {lines.length} {lines.length === 1 ? 'item' : 'itens'} · fator{' '}
          {formatFactor(plan.factorPercent)}%
        </span>
      </div>

      {lines.length === 0 ? (
        <p className="px-5 py-8 text-sm text-center text-[#8C847B]">{emptyLabel}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="bg-[#FAF9F7] border-b border-[#E6E2DB] text-xs font-medium text-[#6B645C]">
                <th className="py-2.5 px-4">Item</th>
                <th className="py-2.5 px-3 text-right">Base</th>
                <th className="py-2.5 px-3 text-right">Usar agora</th>
                <th className="py-2.5 px-3 text-right">Em estoque</th>
                <th className="py-2.5 px-4 text-right">Situação</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E6E2DB]">
              {lines.map((line, idx) => (
                <tr
                  key={`${line.ingredientId}-${idx}`}
                  className={line.isShortage ? 'bg-[#FDF4F4]' : ''}
                >
                  <td className="py-3 px-4">
                    <div className={`font-medium ${line.isShortage ? 'text-[#8C2323]' : 'text-[#1F1B18]'}`}>
                      {line.name}
                    </div>
                    {line.incompatibleUnit && (
                      <div className="text-xs text-[#A83232]">
                        Unidade incompatível com o cadastro ({line.catalogUnit})
                      </div>
                    )}
                    {line.missingFromCatalog && (
                      <div className="text-xs text-[#9A6B25]">Item removido do cadastro</div>
                    )}
                  </td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums text-xs text-[#8C847B] whitespace-nowrap">
                    {formatQty(line.baseQty)} {line.unit}
                  </td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums font-semibold text-[#1F1B18] whitespace-nowrap">
                    {formatStockQty(line.scaledQty, line.unit)}
                  </td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums text-[#6B645C] whitespace-nowrap">
                    {line.missingFromCatalog || line.incompatibleUnit
                      ? '—'
                      : formatStockQty(line.stockAvailableInRecipeUnit ?? 0, line.unit)}
                    {!line.missingFromCatalog &&
                      !line.incompatibleUnit &&
                      line.unit !== line.catalogUnit && (
                        <div className="text-[11px] text-[#8C847B]">
                          ({formatStockQty(line.stockAvailableInCatalogUnit, line.catalogUnit)})
                        </div>
                      )}
                  </td>
                  <td className="py-3 px-4 text-right whitespace-nowrap">
                    {line.missingFromCatalog || line.incompatibleUnit ? (
                      <span className="text-xs text-[#8C847B]">—</span>
                    ) : desiredQty <= 0 ? (
                      <span className="text-xs text-[#8C847B]">—</span>
                    ) : line.isShortage ? (
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#A83232]">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                        <span>
                          Falta {formatStockQty(line.missingQtyInRecipeUnit, line.unit)}
                        </span>
                      </span>
                    ) : (
                      <span className="text-xs font-medium text-[#1E6F4C]">
                        OK · sobra {formatStockQty(line.remainingInRecipeUnit ?? 0, line.unit)}
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );

  const laborRateLabel = getLaborLevelLabel(plan.costs.laborLevel);

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
        <div>
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-[#6B645C] hover:text-[#1F1B18] transition-colors cursor-pointer mb-2"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Voltar</span>
          </button>
          <h1 className="font-display text-3xl font-semibold tracking-tight text-[#1F1B18]">
            Produção: {recipe.name}
          </h1>
          <p className="mt-1 text-sm text-[#6B645C]">
            Receita base com rendimento de{' '}
            <strong className="font-mono text-[#1F1B18] tabular-nums">
              {formatQty(baseYieldQty)} {recipe.yieldUnit}
            </strong>
            . Escolha quanto deseja produzir para escalar ingredientes, tempo e custo sem alterar a receita.
          </p>
        </div>

        <button
          type="button"
          onClick={onEditRecipe}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium text-[#1F1B18] bg-white border border-[#E6E2DB] hover:bg-[#F3F0EB] rounded-md transition-colors whitespace-nowrap self-start cursor-pointer"
        >
          <Pencil className="w-4 h-4" />
          <span>Editar receita base</span>
        </button>
      </div>

      {/* Quantity Selector & Configurable Shortcuts */}
      <section className="bg-white border border-[#E6E2DB] rounded-lg p-5 sm:p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-semibold text-[#1F1B18]">
              Quanto deseja produzir?
            </h2>
            <p className="text-xs text-[#6B645C] mt-0.5">
              Fator = quantidade desejada ÷ rendimento base ({formatQty(baseYieldQty)}{' '}
              {recipe.yieldUnit})
            </p>
          </div>

          {isPie && (
            <div
              className="inline-flex p-1 bg-[#F3F0EB] rounded-md self-start"
              role="tablist"
              aria-label="Modo de quantidade para torta"
            >
              <button
                type="button"
                role="tab"
                aria-selected={inputMode === 'qty'}
                onClick={() => setInputMode('qty')}
                className={`px-3 py-1.5 text-xs font-medium rounded-sm transition-colors cursor-pointer whitespace-nowrap ${
                  inputMode === 'qty'
                    ? 'bg-white text-[#1F1B18] shadow-xs'
                    : 'text-[#6B645C] hover:text-[#1F1B18]'
                }`}
              >
                Porções ({recipe.yieldUnit})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={inputMode === 'pie'}
                onClick={() => setInputMode('pie')}
                className={`px-3 py-1.5 text-xs font-medium rounded-sm transition-colors cursor-pointer whitespace-nowrap ${
                  inputMode === 'pie'
                    ? 'bg-white text-[#1F1B18] shadow-xs'
                    : 'text-[#6B645C] hover:text-[#1F1B18]'
                }`}
              >
                Tamanho da torta
              </button>
            </div>
          )}
        </div>

        {/* Free Quantity Input */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-end">
          <div className="md:col-span-5">
            <label
              htmlFor="production-desired-qty"
              className="block text-xs font-medium text-[#6B645C] mb-1.5"
            >
              Quantidade desejada ({recipe.yieldUnit})
            </label>
            <div className="flex items-center gap-2">
              <button
                type="button"
                aria-label="Diminuir quantidade"
                onClick={() => {
                  const step = baseYieldQty >= 12 ? 6 : 1;
                  setDesiredQtyValue(Math.max(step, (desiredQty || baseYieldQty) - step));
                }}
                className="w-10 h-11 shrink-0 flex items-center justify-center rounded-md border border-[#E6E2DB] bg-white hover:bg-[#F3F0EB] text-[#1F1B18] text-lg font-medium cursor-pointer"
              >
                −
              </button>
              <input
                id="production-desired-qty"
                type="number"
                min="0.1"
                step="any"
                value={qtyInput}
                onChange={(e) => {
                  setErrorMsg(null);
                  setSuccessMsg(null);
                  setQtyInput(e.target.value);
                }}
                className="w-full h-11 px-3 text-lg font-mono font-semibold tabular-nums text-center bg-white border border-[#E6E2DB] focus:border-[#5C2A35] rounded-md text-[#1F1B18]"
              />
              <button
                type="button"
                aria-label="Aumentar quantidade"
                onClick={() => {
                  const step = baseYieldQty >= 12 ? 6 : 1;
                  setDesiredQtyValue((desiredQty || 0) + step);
                }}
                className="w-10 h-11 shrink-0 flex items-center justify-center rounded-md border border-[#E6E2DB] bg-white hover:bg-[#F3F0EB] text-[#1F1B18] text-lg font-medium cursor-pointer"
              >
                +
              </button>
            </div>
          </div>

          <div className="md:col-span-7 px-4 py-2.5 bg-[#FAF9F7] border border-[#E6E2DB] rounded-md flex flex-wrap items-center justify-between gap-2 text-sm">
            <span className="text-[#6B645C]">
              Cálculo:{' '}
              <span className="font-mono tabular-nums text-[#1F1B18]">
                {desiredQty > 0 ? formatQty(desiredQty) : '0'} ÷ {formatQty(baseYieldQty)}
              </span>
            </span>
            <span className="font-mono font-semibold tabular-nums text-[#5C2A35]">
              {formatFactor(plan.factor)}× ({formatFactor(plan.factorPercent)}% da receita base)
            </span>
          </div>
        </div>

        {/* Configurable Shortcuts Row */}
        <div className="space-y-2.5 pt-2 border-t border-[#E6E2DB]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-medium text-[#6B645C]">Atalhos rápidos</span>
            <button
              type="button"
              onClick={handleOpenShortcutsEditor}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[#5C2A35] hover:underline underline-offset-4 cursor-pointer"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>{editingShortcuts ? 'Fechar edição' : 'Configurar atalhos'}</span>
            </button>
          </div>

          <div className="flex flex-wrap gap-2">
            {shortcuts.map((qty) => {
              const isSelected = Math.abs(desiredQty - qty) < 0.001;
              const isBase = Math.abs(baseYieldQty - qty) < 0.001;
              return (
                <button
                  key={qty}
                  type="button"
                  onClick={() => setDesiredQtyValue(qty)}
                  className={`px-3.5 py-2 text-sm font-mono tabular-nums rounded-md border transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-[#5C2A35] border-[#5C2A35] text-white font-semibold'
                      : 'bg-white border-[#E6E2DB] text-[#1F1B18] hover:border-[#5C2A35] hover:bg-[#F6EEF0]/50'
                  }`}
                >
                  {formatQty(qty)} {recipe.yieldUnit}
                  {isBase && (
                    <span
                      className={`ml-1.5 text-[11px] font-sans font-normal ${
                        isSelected ? 'text-white/80' : 'text-[#8C847B]'
                      }`}
                    >
                      base
                    </span>
                  )}
                </button>
              );
            })}
            {!shortcuts.some((q) => Math.abs(q - baseYieldQty) < 0.001) && (
              <button
                type="button"
                onClick={() => setDesiredQtyValue(baseYieldQty)}
                className={`px-3.5 py-2 text-sm font-mono tabular-nums rounded-md border transition-colors cursor-pointer ${
                  Math.abs(desiredQty - baseYieldQty) < 0.001
                    ? 'bg-[#5C2A35] border-[#5C2A35] text-white font-semibold'
                    : 'bg-[#FAF9F7] border-[#E6E2DB] text-[#1F1B18] hover:border-[#5C2A35]'
                }`}
              >
                {formatQty(baseYieldQty)} {recipe.yieldUnit}{' '}
                <span className="ml-1 text-[11px] font-sans font-normal opacity-80">base</span>
              </button>
            )}
          </div>

          {editingShortcuts && (
            <div className="p-3.5 bg-[#FAF9F7] border border-[#E6E2DB] rounded-md space-y-2">
              <label
                htmlFor="production-shortcuts-input"
                className="block text-xs font-medium text-[#1F1B18]"
              >
                Atalhos separados por vírgula (ex.: 12, 24, 48, 96)
              </label>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  id="production-shortcuts-input"
                  type="text"
                  value={shortcutsDraft}
                  onChange={(e) => {
                    setShortcutsError(null);
                    setShortcutsDraft(e.target.value);
                  }}
                  placeholder="12, 24, 48, 96"
                  className="flex-1 h-9 px-3 text-sm font-mono bg-white border border-[#E6E2DB] rounded-md text-[#1F1B18]"
                />
                <button
                  type="button"
                  onClick={handleSaveShortcuts}
                  className="px-4 h-9 text-xs font-medium text-white bg-[#5C2A35] hover:bg-[#471F28] rounded-md cursor-pointer whitespace-nowrap"
                >
                  Salvar atalhos
                </button>
              </div>
              {shortcutsError && <p className="text-xs text-[#A83232]">{shortcutsError}</p>}
            </div>
          )}
        </div>

        {/* Pie / Cake Size Mode */}
        {isPie && inputMode === 'pie' && (
          <div className="space-y-4 pt-4 border-t border-[#E6E2DB]">
            <div>
              <div className="text-xs font-medium text-[#6B645C] mb-2">
                Tamanhos por porções (usando o rendimento base de {formatQty(baseYieldQty)}{' '}
                {recipe.yieldUnit})
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                {PIE_SIZE_PRESETS.map((preset) => {
                  const active = Math.abs(desiredQty - preset.portions) < 0.01;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => setDesiredQtyValue(preset.portions)}
                      className={`p-3 rounded-md border text-left transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#F6EEF0] border-[#5C2A35] text-[#5C2A35]'
                          : 'bg-white border-[#E6E2DB] text-[#1F1B18] hover:border-[#5C2A35]'
                      }`}
                    >
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="font-display font-semibold text-base">{preset.label}</span>
                        <span className="text-[11px] opacity-80">{preset.description}</span>
                      </div>
                      <div className="mt-1 font-mono text-xs tabular-nums">
                        {preset.portions} {recipe.yieldUnit} (
                        {formatFactor((preset.portions / baseYieldQty) * 100)}%)
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-end gap-3 pt-3 border-t border-dashed border-[#E6E2DB]">
              <div className="flex items-end gap-2">
                <div>
                  <label
                    htmlFor="pie-base-diameter"
                    className="block text-xs text-[#6B645C] mb-1"
                  >
                    Aro base (cm)
                  </label>
                  <input
                    id="pie-base-diameter"
                    type="number"
                    min="5"
                    step="1"
                    value={baseDiameter}
                    onChange={(e) => setBaseDiameter(e.target.value)}
                    className="w-24 h-9 px-2.5 text-sm font-mono tabular-nums bg-white border border-[#E6E2DB] rounded-md"
                  />
                </div>
                <span className="pb-2 text-[#8C847B]">→</span>
                <div>
                  <label
                    htmlFor="pie-target-diameter"
                    className="block text-xs text-[#6B645C] mb-1"
                  >
                    Aro desejada (cm)
                  </label>
                  <input
                    id="pie-target-diameter"
                    type="number"
                    min="5"
                    step="1"
                    value={targetDiameter}
                    onChange={(e) => setTargetDiameter(e.target.value)}
                    className="w-24 h-9 px-2.5 text-sm font-mono tabular-nums bg-white border border-[#E6E2DB] rounded-md"
                  />
                </div>
                <button
                  type="button"
                  onClick={handleApplyDiameter}
                  className="h-9 px-3.5 text-xs font-medium text-[#5C2A35] bg-[#F6EEF0] hover:bg-[#EBDBE0] border border-[#DFC6CC] rounded-md cursor-pointer whitespace-nowrap"
                >
                  Aplicar proporção
                </button>
              </div>
              <div className="flex flex-wrap gap-1.5 sm:ml-auto">
                {[0.5, 1, 1.5, 2].map((mult) => (
                  <button
                    key={mult}
                    type="button"
                    onClick={() => setDesiredQtyValue(baseYieldQty * mult)}
                    className="h-9 px-2.5 text-xs font-mono tabular-nums bg-white border border-[#E6E2DB] hover:bg-[#F3F0EB] rounded-md cursor-pointer"
                  >
                    {formatFactor(mult)}× torta
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}
      </section>

      {/* KPI Strip: Clear Cost, Sale, Net Profit (after labor), and Take-Home (profit + labor) */}
      <section
        aria-label="Resumo financeiro da produção escolhida"
        className="bg-white border border-[#E6E2DB] rounded-lg overflow-hidden"
      >
        <div className="px-4 sm:px-5 py-3 bg-[#FAF9F7] border-b border-[#E6E2DB] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#6B645C]">
            <span>
              Fator:{' '}
              <strong className="font-mono text-[#5C2A35] tabular-nums">
                {formatFactor(plan.factorPercent)}%
              </strong>{' '}
              <span className="font-mono text-[#8C847B] tabular-nums">
                ({formatFactor(plan.factor)}×)
              </span>
            </span>
            <span className="inline-flex items-center gap-1">
              <Clock className="w-3.5 h-3.5" />
              <span>
                Tempo ativo:{' '}
                <strong className="font-mono text-[#1F1B18] tabular-nums">
                  {formatDurationMinutes(plan.time.activeMinutes)}
                </strong>
              </span>
            </span>
            <span>
              Descanso:{' '}
              <strong className="font-mono text-[#1F1B18] tabular-nums">
                {plan.time.restMinutes > 0
                  ? `${formatDurationMinutes(plan.time.restMinutes)} (não cobrado)`
                  : '—'}
              </strong>
            </span>
          </div>

          <div
            className="inline-flex p-0.5 bg-[#EBE7E0] rounded-md self-start sm:self-auto"
            role="group"
            aria-label="Canal de preço de venda"
          >
            {(
              [
                {
                  id: 'varejo',
                  label: 'Varejo',
                  disabled: !(recipe.currentRetailPrice > 0),
                },
                {
                  id: 'atacado',
                  label: 'Atacado',
                  disabled: !(recipe.currentWholesalePrice > 0),
                },
                {
                  id: 'sugerido70',
                  label: 'Sug. 70%',
                  disabled: false,
                },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                disabled={opt.disabled}
                onClick={() => setSaleChannel(opt.id)}
                className={`px-2.5 py-1 text-xs font-medium rounded-sm transition-colors whitespace-nowrap ${
                  opt.disabled
                    ? 'text-[#B2AAA0] cursor-not-allowed'
                    : saleChannel === opt.id
                      ? 'bg-white text-[#1F1B18] shadow-xs cursor-pointer'
                      : 'text-[#6B645C] hover:text-[#1F1B18] cursor-pointer'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4">
          <div className="p-4 sm:p-5 border-b border-r lg:border-b-0 border-[#E6E2DB]">
            <div className="text-xs font-medium text-[#6B645C]">Custo direto certo</div>
            <div className="mt-1.5 font-mono text-lg sm:text-xl lg:text-2xl font-semibold text-[#1F1B18] tabular-nums leading-snug">
              {formatBRL(plan.financials.directCostWithoutLabor)}
            </div>
            <div className="mt-1 text-xs text-[#8C847B]">
              Ingredientes, embalagem e op.
            </div>
          </div>

          <div className="p-4 sm:p-5 border-b lg:border-b-0 lg:border-r border-[#E6E2DB]">
            <div className="text-xs font-medium text-[#6B645C]">MO estimada (faixa)</div>
            <div className="mt-1.5 font-mono text-[15px] sm:text-lg lg:text-xl font-semibold text-[#1F1B18] tabular-nums leading-snug">
              {formatBRLRange(
                plan.financials.scenarios.laborMin,
                plan.financials.scenarios.laborMax
              )}
            </div>
            <div className="mt-1 text-[11px] sm:text-xs text-[#8C847B] font-mono tabular-nums">
              Realista {formatBRL(plan.financials.scenarios.realista.laborCost)} (−20% a +30%)
            </div>
          </div>

          <div className="p-4 sm:p-5 border-r border-[#E6E2DB]">
            <div className="text-xs font-medium text-[#6B645C]">Lucro (faixa além da MO)</div>
            <div
              className={`mt-1.5 font-mono text-[15px] sm:text-lg lg:text-xl font-semibold tabular-nums leading-snug ${
                !plan.financials.hasSalePrice
                  ? 'text-[#8C847B]'
                  : plan.financials.scenarios.profitMin < 0
                    ? 'text-[#A83232]'
                    : 'text-[#1E6F4C]'
              }`}
            >
              {plan.financials.hasSalePrice
                ? formatBRLRange(
                    plan.financials.scenarios.profitMin,
                    plan.financials.scenarios.profitMax
                  )
                : '—'}
            </div>
            <div className="mt-1 text-[11px] sm:text-xs text-[#8C847B] font-mono tabular-nums">
              {plan.financials.hasSalePrice
                ? `Venda ${formatBRL(plan.financials.totalSale)} · ${formatPercent(
                    plan.financials.scenarios.profitMarginMin
                  )} a ${formatPercent(plan.financials.scenarios.profitMarginMax)}`
                : 'Defina um preço na receita'}
            </div>
          </div>

          <div className="p-4 sm:p-5 bg-[#EAF4EF]">
            <div className="text-xs font-medium text-[#17573B]">No bolso (lucro + sua MO)</div>
            <div
              className={`mt-1.5 font-mono text-lg sm:text-xl lg:text-2xl font-semibold tabular-nums leading-snug ${
                plan.financials.hasSalePrice && plan.financials.totalGainWithLabor < 0
                  ? 'text-[#A83232]'
                  : 'text-[#17573B]'
              }`}
            >
              {plan.financials.hasSalePrice
                ? formatBRL(plan.financials.totalGainWithLabor)
                : formatBRL(plan.financials.laborCost)}
            </div>
            <div className="mt-1 text-xs text-[#2D6A4F]">
              {plan.financials.hasSalePrice
                ? 'Igual nos 3 cenários'
                : 'Apenas sua mão de obra'}
            </div>
          </div>
        </div>
      </section>

      {/* Pessimistic MO / Direct Cost Coverage Warning */}
      {plan.financials.hasSalePrice && plan.financials.scenarios.pessimisticUncovered && (
        <div
          role="alert"
          className={`flex items-start gap-2.5 px-4 py-3 text-sm rounded-md border ${
            plan.financials.scenarios.directCostUncovered ||
            plan.financials.scenarios.realisticUncovered
              ? 'bg-[#FBECEC] border-[#E5BABA] text-[#8C2323]'
              : 'bg-[#FBF4E7] border-[#E6D0A7] text-[#7A5318]'
          }`}
        >
          <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
          <div className="space-y-0.5 leading-relaxed">
            {plan.financials.scenarios.directCostUncovered ? (
              <p>
                <strong>Atenção: o preço não cobre nem o custo direto certo</strong>{' '}
                (ingredientes, embalagem, operacional e taxas). Faltam{' '}
                <strong className="font-mono tabular-nums">
                  {formatBRL(Math.abs(plan.financials.totalGainWithLabor))}
                </strong>{' '}
                neste lote.
              </p>
            ) : plan.financials.scenarios.realisticUncovered ? (
              <p>
                <strong>
                  Atenção: o preço não cobre sua mão de obra nem no cenário realista nem no pessimista.
                </strong>{' '}
                Faltam{' '}
                <strong className="font-mono tabular-nums">
                  {formatBRL(Math.abs(plan.financials.scenarios.realista.netProfit))}
                </strong>{' '}
                no realista e{' '}
                <strong className="font-mono tabular-nums">
                  {formatBRL(plan.financials.scenarios.pessimisticShortfall)}
                </strong>{' '}
                no pessimista (sobra{' '}
                <strong className="font-mono tabular-nums">
                  {formatBRL(plan.financials.totalGainWithLabor)}
                </strong>{' '}
                no bolso após os custos diretos).
              </p>
            ) : (
              <p>
                <strong>
                  Aviso: no cenário pessimista (+30% de tempo), o preço não cobre toda a sua mão de obra.
                </strong>{' '}
                No realista ainda sobra lucro, mas no pessimista faltam{' '}
                <strong className="font-mono tabular-nums">
                  {formatBRL(plan.financials.scenarios.pessimisticShortfall)}
                </strong>{' '}
                para pagar sua hora ({formatBRL(plan.costs.laborRatePerHour)}/h). Ainda assim ficam{' '}
                <strong className="font-mono tabular-nums">
                  {formatBRL(plan.financials.totalGainWithLabor)}
                </strong>{' '}
                no bolso após os custos diretos.
              </p>
            )}
            {plan.financials.scenarios.minUnitPriceForPessimistic > 0 && (
              <p className="text-xs opacity-90">
                Preço mínimo para empatar no cenário pessimista (já com entrega e taxas):{' '}
                <strong className="font-mono tabular-nums">
                  {formatBRL(plan.financials.scenarios.minUnitPriceForPessimistic)}/{recipe.yieldUnit}
                </strong>
                .
              </p>
            )}
          </div>
        </div>
      )}

      {/* Alerts: Shortage / Missing SQL / OK / Confirmation Result */}
      {!tablesReady && (
        <div className="flex items-start gap-2.5 px-4 py-3 bg-[#FBF4E7] border border-[#E6D0A7] text-[#7A5318] text-sm rounded-md">
          <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
          <span>
            As tabelas de estoque ainda não foram criadas no Supabase. Você pode consultar e calcular quantidades livremente, mas execute{' '}
            <code className="font-mono text-xs">supabase/estoque.sql</code> para confirmar a baixa no estoque.
          </span>
        </div>
      )}

      {plan.shortageCount > 0 && desiredQty > 0 && (
        <div
          role="alert"
          className="flex items-start gap-2.5 px-4 py-3 bg-[#FBECEC] border border-[#E5BABA] text-[#A83232] text-sm rounded-md"
        >
          <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
          <span>
            <strong>
              Falta estoque em {plan.shortageCount}{' '}
              {plan.shortageCount === 1 ? 'item' : 'itens'} para produzir{' '}
              {formatQty(desiredQty)} {recipe.yieldUnit}.
            </strong>{' '}
            Os itens insuficientes estão destacados em vermelho abaixo. Revise antes de confirmar a produção.
          </span>
        </div>
      )}

      {tablesReady && plan.shortageCount === 0 && desiredQty > 0 && plan.deductionLines.length > 0 && (
        <div className="flex items-center gap-2 px-4 py-2.5 bg-[#EAF4EF] border border-[#BCDCC9] text-[#1E6F4C] text-sm rounded-md">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>Todos os ingredientes e embalagens têm estoque suficiente para esta produção.</span>
        </div>
      )}

      {plan.hasIncompatibleUnit && (
        <div className="flex items-start gap-2.5 px-4 py-3 bg-[#FBECEC] border border-[#E5BABA] text-[#A83232] text-xs rounded-md">
          <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
          <span>
            Um ou mais itens estão com unidade incompatível com o cadastro e serão ignorados na baixa de estoque.
          </span>
        </div>
      )}

      {errorMsg && (
        <div
          role="alert"
          className="flex items-start gap-2.5 px-4 py-3 bg-[#FBECEC] border border-[#E5BABA] text-[#A83232] text-sm rounded-md"
        >
          <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {successMsg && (
        <div
          role="status"
          className="flex items-start gap-2.5 px-4 py-3 bg-[#EAF4EF] border border-[#BCDCC9] text-[#1E6F4C] text-sm rounded-md"
        >
          <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      {/* 3 Labor Scenarios Comparison */}
      <section className="bg-white border border-[#E6E2DB] rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#E6E2DB] flex flex-col sm:flex-row sm:items-center justify-between gap-1.5">
          <div>
            <h2 className="font-display text-lg font-semibold text-[#1F1B18]">
              Cenários de mão de obra estimada
            </h2>
            <p className="text-xs text-[#6B645C] mt-0.5">
              O custo direto certo ({formatBRL(plan.financials.directCostWithoutLabor)}) e o valor{' '}
              <strong className="text-[#17573B]">no bolso</strong> são iguais nos 3 cenários — só muda quanto vai para a sua mão de obra.
            </p>
          </div>
          <span className="text-xs text-[#6B645C] whitespace-nowrap font-mono tabular-nums">
            {formatBRL(plan.costs.laborRatePerHour)}/h · {laborRateLabel}
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-[#E6E2DB]">
          {plan.financials.scenarios.list.map((sc) => {
            const isWarning =
              plan.financials.hasSalePrice && !sc.coversLabor;
            const isSevere =
              isWarning &&
              (sc.key === 'realista' ||
                sc.key === 'otimista' ||
                plan.financials.scenarios.realisticUncovered ||
                plan.financials.scenarios.directCostUncovered);
            const cardBg = isWarning
              ? isSevere
                ? 'bg-[#FDF4F4]'
                : 'bg-[#FBF4E7]/70'
              : sc.key === 'realista'
                ? 'bg-[#FAF9F7]/70'
                : 'bg-white';

            return (
              <div key={sc.key} className={`p-4 sm:p-5 space-y-3 ${cardBg}`}>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-1.5">
                      <span className="text-sm font-semibold text-[#1F1B18]">{sc.label}</span>
                      <span className="font-mono text-xs text-[#6B645C] tabular-nums">
                        {sc.deltaLabel}
                      </span>
                    </div>
                    <p className="text-xs text-[#8C847B] mt-0.5">{sc.description}</p>
                  </div>
                  <span className="font-mono text-xs text-[#6B645C] tabular-nums whitespace-nowrap">
                    {formatDurationMinutes(sc.laborMinutes)}
                  </span>
                </div>

                <div className="space-y-1.5 text-xs">
                  <div className="flex justify-between gap-2">
                    <span className="text-[#6B645C]">MO estimada</span>
                    <span className="font-mono font-medium text-[#1F1B18] tabular-nums">
                      {formatBRL(sc.laborCost)}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-[#6B645C]">Custo total (direto + MO)</span>
                    <span className="font-mono font-medium text-[#1F1B18] tabular-nums">
                      {formatBRL(sc.totalCost)}
                    </span>
                  </div>
                  <div className="pt-1.5 border-t border-dashed border-[#E6E2DB] flex items-baseline justify-between gap-2">
                    <span className="text-[#1F1B18] font-medium">Lucro líquido</span>
                    <span
                      className={`font-mono text-sm font-semibold tabular-nums ${
                        !plan.financials.hasSalePrice
                          ? 'text-[#8C847B]'
                          : sc.netProfit >= 0
                            ? 'text-[#1E6F4C]'
                            : 'text-[#A83232]'
                      }`}
                    >
                      {plan.financials.hasSalePrice ? formatBRL(sc.netProfit) : '—'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span
                      className={
                        !plan.financials.hasSalePrice
                          ? 'text-[#8C847B]'
                          : sc.coversLabor
                            ? 'text-[#1E6F4C]'
                            : isSevere
                              ? 'text-[#A83232] font-medium'
                              : 'text-[#7A5318] font-medium'
                      }
                    >
                      {!plan.financials.hasSalePrice
                        ? 'Sem preço de venda'
                        : sc.coversLabor
                          ? 'Cobre 100% da MO'
                          : `Falta ${formatBRL(Math.abs(sc.netProfit))} p/ cobrir MO`}
                    </span>
                    {plan.financials.hasSalePrice && (
                      <span className="font-mono text-[#8C847B] tabular-nums">
                        {formatPercent(sc.netMarginPercent)}
                      </span>
                    )}
                  </div>
                </div>

                <div className="pt-2 border-t border-[#E6E2DB] flex items-baseline justify-between gap-2 text-xs">
                  <span className="font-medium text-[#17573B]">No bolso</span>
                  <span
                    className={`font-mono font-semibold tabular-nums ${
                      plan.financials.hasSalePrice && sc.noBolso < 0
                        ? 'text-[#A83232]'
                        : 'text-[#17573B]'
                    }`}
                  >
                    {plan.financials.hasSalePrice
                      ? formatBRL(sc.noBolso)
                      : formatBRL(sc.laborCost)}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Batch Comparison List: Certain direct cost, MO range, Sale, Profit range, and Take-Home */}
      <section className="bg-white border border-[#E6E2DB] rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#E6E2DB] flex flex-col sm:flex-row sm:items-center justify-between gap-1.5">
          <div>
            <h2 className="font-display text-lg font-semibold text-[#1F1B18]">
              Comparativo por lote (custo, venda e faixa de lucro)
            </h2>
            <p className="text-xs text-[#6B645C] mt-0.5">
              Faixa de lucro vai do cenário pessimista (+30% MO) ao otimista (−20% MO). No bolso = lucro + sua MO (constante).
            </p>
          </div>
          <span className="text-xs text-[#6B645C] whitespace-nowrap">
            Canal: <strong className="text-[#1F1B18]">{plan.financials.channelLabel}</strong>
          </span>
        </div>

        {/* Mobile stacked cards so costs, sale, profit range, and no bolso are readable without horizontal scroll */}
        <ul className="sm:hidden divide-y divide-[#E6E2DB]">
          {batchComparisonRows.map((row) => {
            const isSelected = Math.abs(desiredQty - row.desiredQty) < 0.001;
            const isBase = Math.abs(baseYieldQty - row.desiredQty) < 0.001;
            const rsc = row.financials.scenarios;
            const hasPessWarning = row.financials.hasSalePrice && rsc.pessimisticUncovered;
            const isSevere = rsc.directCostUncovered || rsc.realisticUncovered;
            return (
              <li key={row.desiredQty}>
                <button
                  type="button"
                  onClick={() => setDesiredQtyValue(row.desiredQty)}
                  className={`w-full text-left px-4 py-3.5 space-y-2 transition-colors cursor-pointer ${
                    isSelected ? 'bg-[#F6EEF0]' : 'bg-white active:bg-[#FAF9F7]'
                  }`}
                >
                  <div className="flex flex-col gap-0.5">
                    <span
                      className={`font-mono text-sm font-semibold tabular-nums whitespace-nowrap flex items-center gap-1.5 ${
                        isSelected ? 'text-[#5C2A35]' : 'text-[#1F1B18]'
                      }`}
                    >
                      <span>
                        {formatQty(row.desiredQty)} {recipe.yieldUnit}
                        {isBase && (
                          <span className="ml-1.5 font-sans text-[11px] font-normal text-[#8C847B]">
                            base
                          </span>
                        )}
                      </span>
                      {hasPessWarning && (
                        <AlertTriangle
                          className={`w-3.5 h-3.5 shrink-0 ${
                            isSevere ? 'text-[#A83232]' : 'text-[#9A6B25]'
                          }`}
                          aria-label="Não cobre MO no cenário pessimista"
                        />
                      )}
                    </span>
                    <span className="font-mono text-[11px] text-[#6B645C] tabular-nums">
                      {formatDurationMinutes(row.time.activeMinutes)} · MO est.{' '}
                      {formatBRLRange(rsc.laborMin, rsc.laborMax)}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-x-4 gap-y-2 text-xs">
                    <div>
                      <div className="text-[#6B645C]">Direto certo</div>
                      <div className="font-mono font-semibold text-[#1F1B18] tabular-nums">
                        {formatBRL(row.financials.directCostWithoutLabor)}
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="text-[#6B645C]">Total venda</div>
                      <div className="font-mono font-medium text-[#5C2A35] tabular-nums">
                        {row.financials.hasSalePrice ? formatBRL(row.financials.totalSale) : '—'}
                      </div>
                    </div>
                    <div className="col-span-2 flex justify-between gap-2 pt-1.5 border-t border-dashed border-[#E6E2DB]">
                      <span className="text-[#6B645C]">Lucro (faixa)</span>
                      <span
                        className={`font-mono font-semibold tabular-nums text-right ${
                          !row.financials.hasSalePrice
                            ? 'text-[#8C847B]'
                            : rsc.profitMin < 0
                              ? 'text-[#A83232]'
                              : 'text-[#1E6F4C]'
                        }`}
                      >
                        {row.financials.hasSalePrice
                          ? formatBRLRange(rsc.profitMin, rsc.profitMax)
                          : '—'}
                      </span>
                    </div>
                    <div className="col-span-2 flex justify-between gap-2 pt-1 border-t border-dashed border-[#E6E2DB]">
                      <span className="text-[#17573B] font-medium">No bolso (lucro + MO)</span>
                      <span
                        className={`font-mono font-semibold tabular-nums ${
                          row.financials.hasSalePrice && row.financials.totalGainWithLabor < 0
                            ? 'text-[#A83232]'
                            : 'text-[#17573B]'
                        }`}
                      >
                        {row.financials.hasSalePrice
                          ? formatBRL(row.financials.totalGainWithLabor)
                          : formatBRL(row.financials.laborCost)}
                      </span>
                    </div>
                  </div>
                </button>
              </li>
            );
          })}
        </ul>

        <div className="hidden sm:block overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="bg-[#FAF9F7] border-b border-[#E6E2DB] text-xs font-medium text-[#6B645C]">
                <th className="py-2.5 px-4">Lote</th>
                <th className="py-2.5 px-3 text-right whitespace-nowrap">Direto certo</th>
                <th className="py-2.5 px-3 text-right whitespace-nowrap">MO est. (faixa)</th>
                <th className="py-2.5 px-3 text-right whitespace-nowrap">Total venda</th>
                <th className="py-2.5 px-3 text-right whitespace-nowrap">Lucro (faixa)</th>
                <th className="py-2.5 px-4 text-right whitespace-nowrap">No bolso</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E6E2DB]">
              {batchComparisonRows.map((row) => {
                const isSelected = Math.abs(desiredQty - row.desiredQty) < 0.001;
                const isBase = Math.abs(baseYieldQty - row.desiredQty) < 0.001;
                const rsc = row.financials.scenarios;
                const hasPessWarning = row.financials.hasSalePrice && rsc.pessimisticUncovered;
                const isSevere = rsc.directCostUncovered || rsc.realisticUncovered;
                return (
                  <tr
                    key={row.desiredQty}
                    onClick={() => setDesiredQtyValue(row.desiredQty)}
                    className={`cursor-pointer transition-colors ${
                      isSelected ? 'bg-[#F6EEF0]' : 'hover:bg-[#FAF9F7]'
                    }`}
                  >
                    <td className="py-3 px-4 whitespace-nowrap">
                      <div className="flex items-center gap-1.5">
                        <span
                          className={`font-mono tabular-nums font-semibold ${
                            isSelected ? 'text-[#5C2A35]' : 'text-[#1F1B18]'
                          }`}
                        >
                          {formatQty(row.desiredQty)} {recipe.yieldUnit}
                        </span>
                        {isBase && (
                          <span className="text-[11px] text-[#8C847B]">base</span>
                        )}
                        {hasPessWarning && (
                          <AlertTriangle
                            className={`w-3.5 h-3.5 shrink-0 ${
                              isSevere ? 'text-[#A83232]' : 'text-[#9A6B25]'
                            }`}
                            aria-label="Não cobre MO no cenário pessimista"
                          />
                        )}
                      </div>
                      <div className="font-mono text-[11px] text-[#8C847B] tabular-nums">
                        {formatDurationMinutes(row.time.activeMinutes)} ativo
                      </div>
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums font-medium text-[#1F1B18] whitespace-nowrap">
                      {formatBRL(row.financials.directCostWithoutLabor)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-xs text-[#6B645C] whitespace-nowrap">
                      <div>{formatBRLRange(rsc.laborMin, rsc.laborMax)}</div>
                      <div className="text-[11px] text-[#8C847B]">
                        base {formatBRL(rsc.realista.laborCost)}
                      </div>
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums font-medium text-[#5C2A35] whitespace-nowrap">
                      {row.financials.hasSalePrice ? formatBRL(row.financials.totalSale) : '—'}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                      {row.financials.hasSalePrice ? (
                        <div>
                          <div
                            className={`font-semibold ${
                              rsc.profitMin < 0 ? 'text-[#A83232]' : 'text-[#1E6F4C]'
                            }`}
                          >
                            {formatBRLRange(rsc.profitMin, rsc.profitMax)}
                          </div>
                          <div className="text-[11px] text-[#8C847B]">
                            {formatPercent(rsc.profitMarginMin)} a {formatPercent(rsc.profitMarginMax)}
                          </div>
                        </div>
                      ) : (
                        <span className="text-[#8C847B]">—</span>
                      )}
                    </td>
                    <td
                      className={`py-3 px-4 text-right font-mono tabular-nums font-semibold whitespace-nowrap bg-[#F7FAF8]/70 ${
                        row.financials.hasSalePrice && row.financials.totalGainWithLabor < 0
                          ? 'text-[#A83232]'
                          : 'text-[#17573B]'
                      }`}
                    >
                      {row.financials.hasSalePrice
                        ? formatBRL(row.financials.totalGainWithLabor)
                        : formatBRL(row.financials.laborCost)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Main Content Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Kitchen Production Lists */}
        <div className="lg:col-span-8 space-y-6">
          {renderScaledTable(
            'Ingredientes para produção',
            plan.ingredientLines,
            'Nenhum ingrediente direto cadastrado nesta receita.'
          )}

          {plan.subrecipeLines.length > 0 && (
            <section className="bg-white border border-[#E6E2DB] rounded-lg overflow-hidden">
              <div className="px-5 py-3.5 border-b border-[#E6E2DB] flex items-center justify-between gap-3">
                <h2 className="font-display text-lg font-semibold text-[#1F1B18]">
                  Subreceitas necessárias
                </h2>
                <span className="text-xs text-[#6B645C] font-mono tabular-nums">
                  fator {formatFactor(plan.factorPercent)}%
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-sm">
                  <thead>
                    <tr className="bg-[#FAF9F7] border-b border-[#E6E2DB] text-xs font-medium text-[#6B645C]">
                      <th className="py-2.5 px-4">Subreceita</th>
                      <th className="py-2.5 px-3 text-right">Base</th>
                      <th className="py-2.5 px-3 text-right">Usar agora</th>
                      <th className="py-2.5 px-4 text-right">Custo est.</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E6E2DB]">
                    {plan.subrecipeLines.map((sub, idx) => (
                      <tr key={`${sub.recipeId}-${idx}`}>
                        <td className="py-3 px-4 font-medium text-[#1F1B18]">
                          {sub.name}
                          {sub.cycleDetected && (
                            <span className="ml-2 text-xs text-[#A83232]">(ciclo!)</span>
                          )}
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums text-xs text-[#8C847B] whitespace-nowrap">
                          {formatQty(sub.baseQty)} {sub.yieldUnit}
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums font-semibold text-[#1F1B18] whitespace-nowrap">
                          {formatQty(sub.scaledQty)} {sub.yieldUnit}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-[#6B645C] whitespace-nowrap">
                          {formatBRL(sub.totalCost)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {renderScaledTable(
            'Embalagens para produção',
            plan.packagingLines,
            'Nenhuma embalagem cadastrada nesta receita.'
          )}

          {/* Consolidated stock deduction table when subrecipes exist */}
          {plan.subrecipeLines.length > 0 && plan.deductionLines.length > 0 && (
            <section className="bg-white border border-[#E6E2DB] rounded-lg overflow-hidden">
              <div className="px-5 py-3.5 border-b border-[#E6E2DB]">
                <h2 className="font-display text-lg font-semibold text-[#1F1B18]">
                  Baixa consolidada no estoque (inclui subreceitas)
                </h2>
                <p className="text-xs text-[#6B645C] mt-0.5">
                  Quantidades exatas que serão descontadas do estoque ao confirmar a produção.
                </p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-sm">
                  <thead>
                    <tr className="bg-[#FAF9F7] border-b border-[#E6E2DB] text-xs font-medium text-[#6B645C]">
                      <th className="py-2.5 px-4">Item</th>
                      <th className="py-2.5 px-3 text-right">Estoque atual</th>
                      <th className="py-2.5 px-3 text-right">Baixa</th>
                      <th className="py-2.5 px-4 text-right">Saldo após</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E6E2DB]">
                    {plan.deductionLines.map((line) => (
                      <tr
                        key={line.itemId}
                        className={line.willGoNegative ? 'bg-[#FDF4F4]' : ''}
                      >
                        <td className="py-2.5 px-4">
                          <div className={`font-medium ${line.willGoNegative ? 'text-[#8C2323]' : 'text-[#1F1B18]'}`}>
                            {line.name}
                          </div>
                          <div className="text-xs text-[#8C847B]">
                            {line.itemType === 'embalagem' ? 'Embalagem' : 'Ingrediente'}
                            {line.fromSubrecipes.length > 0
                              ? ` · via ${line.fromSubrecipes.join(', ')}`
                              : ''}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#6B645C] whitespace-nowrap">
                          {formatStockQty(line.currentBalance, line.catalogUnit)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-[#A83232] whitespace-nowrap">
                          {line.incompatibleUnit
                            ? 'Incompatível'
                            : `−${formatStockQty(line.deductionQty, line.catalogUnit)}`}
                        </td>
                        <td
                          className={`py-2.5 px-4 text-right font-mono tabular-nums font-semibold whitespace-nowrap ${
                            line.willGoNegative ? 'text-[#A83232]' : 'text-[#1E6F4C]'
                          }`}
                        >
                          {line.incompatibleUnit
                            ? '—'
                            : formatStockQty(line.projectedBalance, line.catalogUnit)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </div>

        {/* Right: Cost Breakdown + Confirm Panel + Recent Runs */}
        <aside className="lg:col-span-4 space-y-5 lg:sticky lg:top-24">
          <section className="bg-white border border-[#E6E2DB] rounded-lg p-5 space-y-4">
            <h2 className="font-display text-lg font-semibold text-[#1F1B18]">
              Resumo desta produção
            </h2>

            {/* 1. Custo direto certo */}
            <div className="space-y-1.5 text-sm">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-[#6B645C]">
                1. Custo direto certo
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[#6B645C]">
                  Ingredientes{plan.costs.subrecipesCost > 0 ? ' + subreceitas' : ''}
                </span>
                <span className="font-mono tabular-nums text-[#1F1B18]">
                  {formatBRL(plan.costs.ingredientsRawCost + plan.costs.subrecipesCost)}
                </span>
              </div>
              {plan.costs.wasteCost > 0 && (
                <div className="flex justify-between gap-2 text-xs text-[#8C847B] pl-3">
                  <span>Perda ({formatQty(recipe.wastePercent)}%)</span>
                  <span className="font-mono tabular-nums">+{formatBRL(plan.costs.wasteCost)}</span>
                </div>
              )}
              <div className="flex justify-between gap-2">
                <span className="text-[#6B645C]">Embalagens</span>
                <span className="font-mono tabular-nums text-[#1F1B18]">
                  {formatBRL(plan.costs.packagingCost)}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[#6B645C]">
                  Operacional ({formatBRL(plan.costs.operationalRatePerHour)}/h ×{' '}
                  {formatDurationMinutes(plan.time.activeMinutes)})
                </span>
                <span className="font-mono tabular-nums text-[#1F1B18]">
                  {formatBRL(plan.costs.operationalCost)}
                </span>
              </div>

              <div className="pt-2 border-t border-dashed border-[#E6E2DB] flex items-baseline justify-between gap-2">
                <span className="font-semibold text-[#1F1B18] text-xs">
                  Subtotal direto certo
                </span>
                <span className="font-mono text-base font-semibold text-[#1F1B18] tabular-nums">
                  {formatBRL(plan.financials.directCostWithoutLabor)}
                </span>
              </div>
            </div>

            {/* 2. Mão de obra estimada */}
            <div className="pt-3 border-t border-[#E6E2DB] space-y-1.5 text-sm">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-[#6B645C]">
                2. Mão de obra estimada ({laborRateLabel})
              </div>
              {plan.financials.scenarios.list.map((sc) => (
                <div key={sc.key} className="flex justify-between gap-2 text-xs">
                  <span className="text-[#6B645C]">
                    {sc.label} ({sc.deltaLabel} · {formatDurationMinutes(sc.laborMinutes)})
                  </span>
                  <span
                    className={`font-mono tabular-nums ${
                      sc.key === 'realista' ? 'font-semibold text-[#1F1B18]' : 'text-[#6B645C]'
                    }`}
                  >
                    {formatBRL(sc.laborCost)}
                  </span>
                </div>
              ))}
              {plan.time.restMinutes > 0 && (
                <div className="flex justify-between gap-2 text-xs text-[#8C847B] pt-0.5">
                  <span>Descanso ({formatDurationMinutes(plan.time.restMinutes)})</span>
                  <span>Não cobrado</span>
                </div>
              )}

              <div className="pt-2 border-t border-dashed border-[#E6E2DB] flex items-baseline justify-between gap-2 text-xs">
                <span className="text-[#6B645C]">Custo total (faixa)</span>
                <span className="font-mono font-semibold text-[#1F1B18] tabular-nums">
                  {formatBRLRange(
                    plan.financials.scenarios.totalCostMin,
                    plan.financials.scenarios.totalCostMax
                  )}
                </span>
              </div>
              <div className="flex items-baseline justify-between gap-2 text-xs">
                <span className="text-[#6B645C]">Custo base/{recipe.yieldUnit}</span>
                <span className="font-mono font-medium text-[#6B645C] tabular-nums">
                  {formatBRL(plan.costs.unitCost)}
                </span>
              </div>
            </div>

            {/* 3. Venda e resultado */}
            <div className="pt-3 border-t border-[#E6E2DB] space-y-2 text-sm">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-[#6B645C]">
                3. Venda e resultado
              </div>
              <div className="flex items-baseline justify-between gap-2">
                <span className="font-medium text-[#5C2A35]">
                  Total de venda ({plan.financials.channelLabel})
                </span>
                <span className="font-mono text-lg font-semibold text-[#5C2A35] tabular-nums">
                  {plan.financials.hasSalePrice ? formatBRL(plan.financials.totalSale) : '—'}
                </span>
              </div>

              {plan.financials.hasSalePrice && plan.financials.deliveryCostTotal > 0 && (
                <div className="flex justify-between gap-2 text-xs text-[#8C847B]">
                  <span>Entrega</span>
                  <span className="font-mono tabular-nums">
                    −{formatBRL(plan.financials.deliveryCostTotal)}
                  </span>
                </div>
              )}
              {plan.financials.hasSalePrice && plan.financials.paymentFeeTotal > 0 && (
                <div className="flex justify-between gap-2 text-xs text-[#8C847B]">
                  <span>Taxa de pagamento ({formatQty(recipe.paymentFeePercent)}%)</span>
                  <span className="font-mono tabular-nums">
                    −{formatBRL(plan.financials.paymentFeeTotal)}
                  </span>
                </div>
              )}

              {plan.financials.hasSalePrice ? (
                <>
                  <div className="pt-2 border-t border-dashed border-[#E6E2DB] flex items-baseline justify-between gap-2">
                    <span className="text-[#1F1B18] font-medium text-xs">Lucro (faixa)</span>
                    <span
                      className={`font-mono font-semibold tabular-nums text-right ${
                        plan.financials.scenarios.profitMin < 0
                          ? 'text-[#A83232]'
                          : 'text-[#1E6F4C]'
                      }`}
                    >
                      {formatBRLRange(
                        plan.financials.scenarios.profitMin,
                        plan.financials.scenarios.profitMax
                      )}
                    </span>
                  </div>
                  <div className="px-3 py-2.5 bg-[#EAF4EF] border border-[#BCDCC9] rounded-md flex items-baseline justify-between gap-2">
                    <div>
                      <div className="font-semibold text-[#17573B] text-sm">
                        Total no bolso
                      </div>
                      <div className="text-[11px] text-[#2D6A4F]">Lucro + sua MO</div>
                    </div>
                    <span
                      className={`font-mono text-lg font-semibold tabular-nums ${
                        plan.financials.totalGainWithLabor >= 0
                          ? 'text-[#17573B]'
                          : 'text-[#A83232]'
                      }`}
                    >
                      {formatBRL(plan.financials.totalGainWithLabor)}
                    </span>
                  </div>
                  {plan.financials.scenarios.pessimisticUncovered && (
                    <p
                      className={`text-xs rounded-md px-3 py-2 leading-relaxed border ${
                        plan.financials.scenarios.directCostUncovered ||
                        plan.financials.scenarios.realisticUncovered
                          ? 'text-[#8C2323] bg-[#FBECEC] border-[#E5BABA]'
                          : 'text-[#7A5318] bg-[#FBF4E7] border-[#E6D0A7]'
                      }`}
                    >
                      {plan.financials.scenarios.directCostUncovered
                        ? 'Não cobre o custo direto certo.'
                        : plan.financials.scenarios.realisticUncovered
                          ? 'Não cobre sua MO nos cenários realista e pessimista.'
                          : `Não cobre a MO no cenário pessimista (faltam ${formatBRL(
                              plan.financials.scenarios.pessimisticShortfall
                            )}).`}{' '}
                      Mínimo para empatar no pessimista:{' '}
                      <strong className="font-mono tabular-nums">
                        {formatBRL(plan.financials.scenarios.minUnitPriceForPessimistic)}/
                        {recipe.yieldUnit}
                      </strong>
                      .
                    </p>
                  )}
                </>
              ) : (
                <p className="text-xs text-[#8C847B] leading-relaxed">
                  Defina um preço de venda na receita ou selecione <strong>Sug. 70%</strong> acima para ver a faixa de lucro.
                </p>
              )}

              {plan.time.usesStructuredTime && (
                <p className="pt-1 text-[11px] text-[#8C847B] leading-relaxed">
                  Custo base de precificação: {formatBRL(plan.costs.baseUnitCost)}/
                  {recipe.yieldUnit}. Em lotes menores, o tempo fixo ({formatQty(plan.time.fixedActiveMinutes)} min) pesa mais por unidade.
                </p>
              )}
            </div>
          </section>

          <section className="bg-white border border-[#E6E2DB] rounded-lg p-5 space-y-4">
            <div>
              <h2 className="font-display text-lg font-semibold text-[#1F1B18]">
                Registrar produção
              </h2>
              <p className="text-xs text-[#6B645C] mt-0.5 leading-relaxed">
                Consultar quantidades não altera a receita nem o estoque. A baixa só acontece ao confirmar abaixo.
              </p>
            </div>

            <div>
              <label
                htmlFor="production-notes"
                className="block text-xs font-medium text-[#6B645C] mb-1"
              >
                Observações (opcional)
              </label>
              <input
                id="production-notes"
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Ex.: Encomenda do fim de semana"
                className="w-full h-10 px-3 text-sm bg-white border border-[#E6E2DB] rounded-md text-[#1F1B18]"
              />
            </div>

            <button
              type="button"
              onClick={() => void handleConfirm()}
              disabled={saving || desiredQty <= 0 || !tablesReady}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-[#5C2A35] hover:bg-[#471F28] disabled:bg-[#C9C1BA] disabled:cursor-not-allowed rounded-md transition-colors cursor-pointer"
            >
              {saving ? (
                <RefreshCw className="w-4 h-4 animate-spin" />
              ) : (
                <CheckCircle2 className="w-4 h-4" />
              )}
              <span>{saving ? 'Confirmando...' : 'Confirmar produção'}</span>
            </button>
          </section>

          {recentProductions.length > 0 && (
            <section className="bg-white border border-[#E6E2DB] rounded-lg p-5 space-y-3">
              <div className="flex items-center gap-2">
                <History className="w-4 h-4 text-[#6B645C]" />
                <h2 className="font-display text-base font-semibold text-[#1F1B18]">
                  Produções recentes
                </h2>
              </div>
              <ul className="divide-y divide-[#E6E2DB] text-xs">
                {recentProductions.map((run) => {
                  const parsed = parseProductionLogNote(run.notes);
                  const hasGrid =
                    parsed.cost !== null ||
                    parsed.sale !== null ||
                    parsed.netProfit !== null ||
                    parsed.totalGain !== null;
                  return (
                    <li key={run.key} className="py-3 first:pt-0 last:pb-0 space-y-1.5">
                      <div className="font-medium text-[#1F1B18] leading-snug">
                        {parsed.header || run.notes}
                      </div>
                      {hasGrid && (
                        <div className="grid grid-cols-1 min-[340px]:grid-cols-2 gap-x-4 gap-y-1.5 bg-[#FAF9F7] border border-[#E6E2DB] rounded-md px-3 py-2 font-mono tabular-nums text-[11px]">
                          <div className="flex justify-between gap-1">
                            <span className="font-sans text-[#6B645C]">Custo:</span>
                            <span className="text-[#1F1B18] font-medium">
                              {parsed.cost !== null ? formatBRL(parsed.cost) : '—'}
                            </span>
                          </div>
                          <div className="flex justify-between gap-1">
                            <span className="font-sans text-[#6B645C]">Venda:</span>
                            <span className="text-[#5C2A35] font-medium">
                              {parsed.sale !== null ? formatBRL(parsed.sale) : '—'}
                            </span>
                          </div>
                          <div className="flex justify-between gap-1">
                            <span className="font-sans text-[#6B645C]">Lucro:</span>
                            <span
                              className={`font-semibold ${
                                parsed.netProfit === null
                                  ? 'text-[#8C847B]'
                                  : parsed.netProfit >= 0
                                    ? 'text-[#1E6F4C]'
                                    : 'text-[#A83232]'
                              }`}
                            >
                              {parsed.netProfit !== null ? formatBRL(parsed.netProfit) : '—'}
                            </span>
                          </div>
                          <div className="flex justify-between gap-1">
                            <span className="font-sans text-[#6B645C]">No bolso:</span>
                            <span
                              className={`font-semibold ${
                                parsed.totalGain !== null && parsed.totalGain < 0
                                  ? 'text-[#A83232]'
                                  : 'text-[#1E6F4C]'
                              }`}
                            >
                              {parsed.totalGain !== null ? formatBRL(parsed.totalGain) : '—'}
                            </span>
                          </div>
                        </div>
                      )}
                      {parsed.extraNotes && (
                        <div className="text-[#6B645C] italic">{parsed.extraNotes}</div>
                      )}
                      <div className="text-[#8C847B]">
                        {formatDateTimeBR(run.createdAt)} · {run.itemCount}{' '}
                        {run.itemCount === 1 ? 'item baixado' : 'itens baixados'}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
        </aside>
      </div>
    </div>
  );
}
