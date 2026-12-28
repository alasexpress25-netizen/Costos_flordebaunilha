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
import { formatBRL, formatQty } from '../lib/calc';
import {
  PIE_SIZE_PRESETS,
  calculateProductionPlan,
  computePieQtyFromDiameter,
  formatDurationMinutes,
  getEffectiveProductionShortcuts,
  getLaborLevelLabel,
  isPieOrCakeRecipe,
  parseShortcutsInput,
} from '../lib/production';
import type { ScaledProductionItemLine } from '../lib/production';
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
        balances
      ),
    [recipe, desiredQty, data.ingredients, data.recipes, data.settings, balances]
  );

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

      {/* KPI Strip: Factor, Active Time, Rest Time, Estimated Cost */}
      <section
        aria-label="Resumo da produção escolhida"
        className="bg-white border border-[#E6E2DB] rounded-lg grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-[#E6E2DB]"
      >
        <div className="p-4 sm:p-5">
          <div className="text-xs font-medium text-[#6B645C]">Fator de escala</div>
          <div className="mt-1.5 font-mono text-2xl font-semibold text-[#5C2A35] tabular-nums">
            {formatFactor(plan.factorPercent)}%
          </div>
          <div className="mt-1 text-xs text-[#8C847B] font-mono tabular-nums">
            {formatFactor(plan.factor)}× ({formatQty(desiredQty)} {recipe.yieldUnit})
          </div>
        </div>

        <div className="p-4 sm:p-5">
          <div className="text-xs font-medium text-[#6B645C] flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5" />
            <span>Tempo ativo</span>
          </div>
          <div className="mt-1.5 font-mono text-2xl font-semibold text-[#1F1B18] tabular-nums">
            {formatDurationMinutes(plan.time.activeMinutes)}
          </div>
          <div className="mt-1 text-xs text-[#8C847B]">
            {plan.time.usesStructuredTime
              ? `${formatQty(plan.time.fixedActiveMinutes)} min fixo + ${formatQty(plan.time.variableActiveMinutes)} min variável`
              : `Proporcional ao preparo base (${recipe.prepTimeMinutes} min)`}
          </div>
        </div>

        <div className="p-4 sm:p-5 border-t lg:border-t-0 border-[#E6E2DB]">
          <div className="text-xs font-medium text-[#6B645C]">Descanso / espera</div>
          <div className="mt-1.5 font-mono text-2xl font-semibold text-[#1F1B18] tabular-nums">
            {plan.time.restMinutes > 0
              ? formatDurationMinutes(plan.time.restMinutes)
              : '—'}
          </div>
          <div className="mt-1 text-xs text-[#8C847B]">
            {plan.time.restMinutes > 0
              ? 'Separado · não conta como mão de obra'
              : 'Não informado na receita'}
          </div>
        </div>

        <div className="p-4 sm:p-5 border-t lg:border-t-0 border-[#E6E2DB]">
          <div className="text-xs font-medium text-[#6B645C]">Custo estimado</div>
          <div className="mt-1.5 font-mono text-2xl font-semibold text-[#1E6F4C] tabular-nums">
            {formatBRL(plan.costs.totalCost)}
          </div>
          <div className="mt-1 text-xs text-[#8C847B] font-mono tabular-nums">
            {formatBRL(plan.costs.unitCost)}/{recipe.yieldUnit} · MO {laborRateLabel} (
            {formatBRL(plan.costs.laborRatePerHour)}/h)
          </div>
        </div>
      </section>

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
              Custo estimado desta produção
            </h2>

            <div className="space-y-2 text-sm">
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
              <div className="flex justify-between gap-2">
                <span className="text-[#6B645C]">
                  Mão de obra · {laborRateLabel} ({formatBRL(plan.costs.laborRatePerHour)}/h)
                </span>
                <span className="font-mono tabular-nums text-[#1F1B18]">
                  {formatBRL(plan.costs.laborCost)}
                </span>
              </div>
              {plan.time.restMinutes > 0 && (
                <div className="flex justify-between gap-2 text-xs text-[#8C847B] pl-3">
                  <span>Descanso ({formatDurationMinutes(plan.time.restMinutes)})</span>
                  <span>Não cobrado</span>
                </div>
              )}

              <div className="pt-3 mt-1 border-t border-[#E6E2DB] flex items-baseline justify-between gap-2">
                <span className="font-semibold text-[#1F1B18]">Total da produção</span>
                <span className="font-mono text-xl font-semibold text-[#1F1B18] tabular-nums">
                  {formatBRL(plan.costs.totalCost)}
                </span>
              </div>
              <div className="flex items-baseline justify-between gap-2 text-sm">
                <span className="font-medium text-[#5C2A35]">
                  Custo por {recipe.yieldUnit}
                </span>
                <span className="font-mono font-semibold text-[#5C2A35] tabular-nums">
                  {formatBRL(plan.costs.unitCost)}
                </span>
              </div>
              {plan.time.usesStructuredTime && (
                <p className="pt-1 text-[11px] text-[#8C847B] leading-relaxed">
                  Custo base de precificação da receita: {formatBRL(plan.costs.baseUnitCost)}/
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
                {recentProductions.map((run) => (
                  <li key={run.key} className="py-2.5 first:pt-0 last:pb-0 space-y-0.5">
                    <div className="font-medium text-[#1F1B18] leading-snug">{run.notes}</div>
                    <div className="text-[#8C847B]">
                      {formatDateTimeBR(run.createdAt)} · {run.itemCount}{' '}
                      {run.itemCount === 1 ? 'item baixado' : 'itens baixados'}
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </aside>
      </div>
    </div>
  );
}
