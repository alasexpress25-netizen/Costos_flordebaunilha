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
  formatDurationMinutes,
  getDefaultSaleChannel,
  getEffectiveProductionShortcuts,
  isPieOrCakeRecipe,
  parseProductionLogNote,
  parseShortcutsInput,
} from '../lib/production';
import type { ProductionSaleChannel, ScaledProductionItemLine } from '../lib/production';
import {
  translateChannelLabel,
  translateItemType,
  useI18n,
} from '../lib/i18n';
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
  const { lang, t } = useI18n();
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
      setShortcutsError(
        t(
          'Informe ao menos um número maior que zero (ex.: 12, 24, 48, 96).',
          'Ingresa al menos un número mayor que cero (ej.: 12, 24, 48, 96).'
        )
      );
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
      setErrorMsg(
        t(
          'Execute supabase/estoque.sql no Supabase antes de confirmar baixas de produção.',
          'Ejecuta supabase/estoque.sql en Supabase antes de confirmar salidas de producción.'
        )
      );
      return;
    }
    if (desiredQty <= 0) {
      setErrorMsg(t('Informe uma quantidade desejada maior que zero.', 'Ingresa una cantidad deseada mayor que cero.'));
      return;
    }
    const validLines = plan.deductionLines.filter((l) => !l.incompatibleUnit && l.deductionQty > 0);
    if (validLines.length === 0) {
      setErrorMsg(
        t(
          'Esta receita não possui ingredientes ou embalagens válidos para baixar do estoque.',
          'Esta receta no tiene ingredientes ni embalajes válidos para descontar del stock.'
        )
      );
      return;
    }

    setSaving(true);
    const res = await onConfirmProduction({
      recipe,
      desiredQty,
      factor: plan.factor,
      activeMinutes: plan.time.activeMinutes,
      restMinutes: plan.time.restMinutes,
      estimatedTotalCost: plan.costs.directCost,
      estimatedTotalSale: plan.financials.totalSale,
      estimatedNetProfit: plan.financials.profit,
      hasSalePrice: plan.financials.hasSalePrice,
      lines: validLines,
      notes: notes.trim(),
    });
    setSaving(false);

    if (!res.ok) {
      setErrorMsg(
        res.error ||
          t(
            'Não foi possível registrar a produção e baixar do estoque.',
            'No fue posible registrar la producción y descontar del stock.'
          )
      );
      return;
    }

    setNotes('');
    setSuccessMsg(
      t(
        `Produção confirmada: ${formatQty(desiredQty)} ${recipe.yieldUnit} (${formatFactor(plan.factorPercent)}%). Estoque atualizado com ${validLines.length} ${validLines.length === 1 ? 'item baixado' : 'itens baixados'}.`,
        `Producción confirmada: ${formatQty(desiredQty)} ${recipe.yieldUnit} (${formatFactor(plan.factorPercent)}%). Stock actualizado con ${validLines.length} ${validLines.length === 1 ? 'artículo descontado' : 'artículos descontados'}.`
      )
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
          {lines.length} {lines.length === 1 ? t('item', 'artículo') : t('itens', 'artículos')} · {t('fator', 'factor')}{' '}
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
                <th className="py-2.5 px-4">{t('Item', 'Artículo')}</th>
                <th className="py-2.5 px-3 text-right">{t('Base', 'Base')}</th>
                <th className="py-2.5 px-3 text-right">{t('Usar agora', 'Usar ahora')}</th>
                <th className="py-2.5 px-3 text-right">{t('Em estoque', 'En stock')}</th>
                <th className="py-2.5 px-4 text-right">{t('Situação', 'Estado')}</th>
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
                        {t(
                          `Unidade incompatível com o cadastro (${line.catalogUnit})`,
                          `Unidad incompatible con el registro (${line.catalogUnit})`
                        )}
                      </div>
                    )}
                    {line.missingFromCatalog && (
                      <div className="text-xs text-[#9A6B25]">
                        {t('Item removido do cadastro', 'Artículo eliminado del registro')}
                      </div>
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
                          {t('Falta', 'Falta')} {formatStockQty(line.missingQtyInRecipeUnit, line.unit)}
                        </span>
                      </span>
                    ) : (
                      <span className="text-xs font-medium text-[#1E6F4C]">
                        {t('OK · sobra', 'OK · sobran')} {formatStockQty(line.remainingInRecipeUnit ?? 0, line.unit)}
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
            <span>{t('Voltar', 'Volver')}</span>
          </button>
          <h1 className="font-display text-3xl font-semibold tracking-tight text-[#1F1B18]">
            {t('Produção:', 'Producción:')} {recipe.name}
          </h1>
          <p className="mt-1 text-sm text-[#6B645C]">
            {t('Receita base com rendimento de', 'Receta base con rendimiento de')}{' '}
            <strong className="font-mono text-[#1F1B18] tabular-nums">
              {formatQty(baseYieldQty)} {recipe.yieldUnit}
            </strong>
            {t(
              '. Escolha quanto deseja produzir para escalar ingredientes, tempo e custo sem alterar a receita.',
              '. Elige cuánto deseas producir para escalar ingredientes, tiempo y costo sin modificar la receta.'
            )}
          </p>
        </div>

        <button
          type="button"
          onClick={onEditRecipe}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium text-[#1F1B18] bg-white border border-[#E6E2DB] hover:bg-[#F3F0EB] rounded-md transition-colors whitespace-nowrap self-start cursor-pointer"
        >
          <Pencil className="w-4 h-4" />
          <span>{t('Editar receita base', 'Editar receta base')}</span>
        </button>
      </div>

      {/* Quantity Selector & Configurable Shortcuts */}
      <section className="bg-white border border-[#E6E2DB] rounded-lg p-5 sm:p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-semibold text-[#1F1B18]">
              {t('Quanto deseja produzir?', '¿Cuánto deseas producir?')}
            </h2>
            <p className="text-xs text-[#6B645C] mt-0.5">
              {t(
                `Fator = quantidade desejada ÷ rendimento base (${formatQty(baseYieldQty)} ${recipe.yieldUnit})`,
                `Factor = cantidad deseada ÷ rendimiento base (${formatQty(baseYieldQty)} ${recipe.yieldUnit})`
              )}
            </p>
          </div>

          {isPie && (
            <div
              className="inline-flex p-1 bg-[#F3F0EB] rounded-md self-start"
              role="tablist"
              aria-label={t('Modo de quantidade para torta', 'Modo de cantidad para torta')}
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
                {t('Porções', 'Porciones')} ({recipe.yieldUnit})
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
                {t('Tamanho da torta', 'Tamaño de la torta')}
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
              {t('Quantidade desejada', 'Cantidad deseada')} ({recipe.yieldUnit})
            </label>
            <div className="flex items-center gap-2">
              <button
                type="button"
                aria-label={t('Diminuir quantidade', 'Disminuir cantidad')}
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
                aria-label={t('Aumentar quantidade', 'Aumentar cantidad')}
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
              {t('Cálculo:', 'Cálculo:')}{' '}
              <span className="font-mono tabular-nums text-[#1F1B18]">
                {desiredQty > 0 ? formatQty(desiredQty) : '0'} ÷ {formatQty(baseYieldQty)}
              </span>
            </span>
            <span className="font-mono font-semibold tabular-nums text-[#5C2A35]">
              {formatFactor(plan.factor)}× ({formatFactor(plan.factorPercent)}%{' '}
              {t('da receita base', 'de la receta base')})
            </span>
          </div>
        </div>

        {/* Configurable Shortcuts Row */}
        <div className="space-y-2.5 pt-2 border-t border-[#E6E2DB]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-medium text-[#6B645C]">
              {t('Atalhos rápidos', 'Atajos rápidos')}
            </span>
            <button
              type="button"
              onClick={handleOpenShortcutsEditor}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[#5C2A35] hover:underline underline-offset-4 cursor-pointer"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>
                {editingShortcuts
                  ? t('Fechar edição', 'Cerrar edición')
                  : t('Configurar atalhos', 'Configurar atajos')}
              </span>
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
                {t(
                  'Atalhos separados por vírgula (ex.: 12, 24, 48, 96)',
                  'Atajos separados por coma (ej.: 12, 24, 48, 96)'
                )}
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
                  {t('Salvar atalhos', 'Guardar atajos')}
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
                {t(
                  `Tamanhos por porções (usando o rendimento base de ${formatQty(baseYieldQty)} ${recipe.yieldUnit})`,
                  `Tamaños por porciones (usando el rendimiento base de ${formatQty(baseYieldQty)} ${recipe.yieldUnit})`
                )}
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
                    {t('Aro base (cm)', 'Molde base (cm)')}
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
                    {t('Aro desejada (cm)', 'Molde deseado (cm)')}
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
                  {t('Aplicar proporção', 'Aplicar proporción')}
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
                    {formatFactor(mult)}× {t('torta', 'torta')}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}
      </section>

      {/* KPI Strip: Clear Cost, Sale, Net Profit (after labor), and Take-Home (profit + labor) */}
      <section
        aria-label={t('Resumo financeiro da produção escolhida', 'Resumen financiero de la producción elegida')}
        className="bg-white border border-[#E6E2DB] rounded-lg overflow-hidden"
      >
        <div className="px-4 sm:px-5 py-3 bg-[#FAF9F7] border-b border-[#E6E2DB] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#6B645C]">
            <span>
              {t('Fator:', 'Factor:')}{' '}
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
                {t('Tempo ativo:', 'Tiempo activo:')}{' '}
                <strong className="font-mono text-[#1F1B18] tabular-nums">
                  {formatDurationMinutes(plan.time.activeMinutes)}
                </strong>
              </span>
            </span>
            <span>
              {t('Descanso:', 'Descanso:')}{' '}
              <strong className="font-mono text-[#1F1B18] tabular-nums">
                {plan.time.restMinutes > 0
                  ? `${formatDurationMinutes(plan.time.restMinutes)} (${t('não cobrado', 'no cobrado')})`
                  : '—'}
              </strong>
            </span>
          </div>

          <div
            className="inline-flex p-0.5 bg-[#EBE7E0] rounded-md self-start sm:self-auto"
            role="group"
            aria-label={t('Canal de preço de venda', 'Canal de precio de venta')}
          >
            {(
              [
                {
                  id: 'varejo',
                  label: t('Varejo', 'Minorista'),
                  disabled: !(recipe.currentRetailPrice > 0),
                },
                {
                  id: 'atacado',
                  label: t('Atacado', 'Mayorista'),
                  disabled: !(recipe.currentWholesalePrice > 0),
                },
                {
                  id: 'sugerido70',
                  label: `Sug. ${formatQty(plan.baseBreakdown.chosenProfitPercent)}%`,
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
            <div className="text-xs font-medium text-[#6B645C]">
              {t('Custo direto', 'Costo directo')}
            </div>
            <div className="mt-1.5 font-mono text-lg sm:text-xl lg:text-2xl font-semibold text-[#1F1B18] tabular-nums leading-snug">
              {formatBRL(plan.financials.directCost)}
            </div>
            <div className="mt-1 text-xs text-[#8C847B] font-mono tabular-nums">
              {formatBRL(plan.financials.directUnitCost)}/{recipe.yieldUnit}
            </div>
          </div>

          <div className="p-4 sm:p-5 border-b lg:border-b-0 lg:border-r border-[#E6E2DB]">
            <div className="text-xs font-medium text-[#6B645C]">
              {t('Total de venda', 'Total de venta')}
            </div>
            <div className="mt-1.5 font-mono text-lg sm:text-xl lg:text-2xl font-semibold text-[#5C2A35] tabular-nums leading-snug">
              {plan.financials.hasSalePrice ? formatBRL(plan.financials.totalSale) : '—'}
            </div>
            <div className="mt-1 text-[11px] sm:text-xs text-[#8C847B] font-mono tabular-nums">
              {plan.financials.hasSalePrice
                ? `${formatBRL(plan.financials.unitSalePrice)}/${recipe.yieldUnit}`
                : t('Defina um preço na receita', 'Define un precio en la receta')}
            </div>
          </div>

          <div className="p-4 sm:p-5 border-r border-[#E6E2DB]">
            <div className="text-xs font-medium text-[#6B645C]">
              {t('Lucro/', 'Ganancia/')}{recipe.yieldUnit}
            </div>
            <div
              className={`mt-1.5 font-mono text-lg sm:text-xl lg:text-2xl font-semibold tabular-nums leading-snug ${
                !plan.financials.hasSalePrice
                  ? 'text-[#8C847B]'
                  : plan.financials.unitProfit < 0
                    ? 'text-[#A83232]'
                    : 'text-[#1E6F4C]'
              }`}
            >
              {plan.financials.hasSalePrice ? formatBRL(plan.financials.unitProfit) : '—'}
            </div>
            <div className="mt-1 text-[11px] sm:text-xs text-[#8C847B] font-mono tabular-nums">
              {plan.financials.hasSalePrice
                ? t(
                    `${formatPercent(plan.financials.profitMarkupPercent)} s/ custo direto`,
                    `${formatPercent(plan.financials.profitMarkupPercent)} s/ costo directo`
                  )
                : '—'}
            </div>
          </div>

          <div
            className={`p-4 sm:p-5 ${
              plan.financials.hasSalePrice && plan.financials.belowDirectCost
                ? 'bg-[#FBECEC]'
                : 'bg-[#EAF4EF]'
            }`}
          >
            <div
              className={`text-xs font-medium ${
                plan.financials.hasSalePrice && plan.financials.belowDirectCost
                  ? 'text-[#8C2323]'
                  : 'text-[#17573B]'
              }`}
            >
              {t('Lucro do lote', 'Ganancia del lote')}
            </div>
            <div
              className={`mt-1.5 font-mono text-lg sm:text-xl lg:text-2xl font-semibold tabular-nums leading-snug ${
                !plan.financials.hasSalePrice
                  ? 'text-[#8C847B]'
                  : plan.financials.profit < 0
                    ? 'text-[#A83232]'
                    : 'text-[#17573B]'
              }`}
            >
              {plan.financials.hasSalePrice ? formatBRL(plan.financials.profit) : '—'}
            </div>
            <div
              className={`mt-1 text-xs font-mono tabular-nums ${
                plan.financials.hasSalePrice && plan.financials.belowDirectCost
                  ? 'text-[#8C2323]'
                  : 'text-[#2D6A4F]'
              }`}
            >
              {plan.financials.hasSalePrice
                ? t(
                    `${formatPercent(plan.financials.profitMarginOnSalePercent)} da venda`,
                    `${formatPercent(plan.financials.profitMarginOnSalePercent)} de la venta`
                  )
                : t('Sem preço cadastrado', 'Sin precio registrado')}
            </div>
          </div>
        </div>
      </section>

      {/* Below Direct Cost Warning */}
      {plan.financials.hasSalePrice && plan.financials.belowDirectCost && (
        <div
          role="alert"
          className="flex items-start gap-2.5 px-4 py-3 text-sm rounded-md border bg-[#FBECEC] border-[#E5BABA] text-[#8C2323]"
        >
          <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
          <div className="space-y-0.5 leading-relaxed">
            <p>
              <strong>
                {t(
                  'Atenção: este preço está abaixo do custo direto para comprar tudo de novo.',
                  'Atención: este precio está por debajo del costo directo para volver a comprar todo.'
                )}
              </strong>{' '}
              {t('Faltam', 'Faltan')}{' '}
              <strong className="font-mono tabular-nums">
                {formatBRL(plan.financials.directCostShortfall)}
              </strong>{' '}
              {t('neste lote.', 'en este lote.')}
            </p>
            {plan.financials.minUnitPriceForDirectCost > 0 && (
              <p className="text-xs opacity-90">
                {t(
                  'Mínimo para cobrir o custo direto (já com entrega e taxas):',
                  'Mínimo para cubrir el costo directo (con envío y comisiones):'
                )}{' '}
                <strong className="font-mono tabular-nums">
                  {formatBRL(plan.financials.minUnitPriceForDirectCost)}/{recipe.yieldUnit}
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
            {t(
              'As tabelas de estoque ainda não foram criadas no Supabase. Você pode consultar e calcular quantidades livremente, mas execute ',
              'Las tablas de stock aún no se crearon en Supabase. Puedes consultar y calcular cantidades libremente, pero ejecuta '
            )}
            <code className="font-mono text-xs">supabase/estoque.sql</code>{' '}
            {t('para confirmar a baixa no estoque.', 'para confirmar la salida de stock.')}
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
              {t(
                `Falta estoque em ${plan.shortageCount} ${plan.shortageCount === 1 ? 'item' : 'itens'} para produzir ${formatQty(desiredQty)} ${recipe.yieldUnit}.`,
                `Falta stock en ${plan.shortageCount} ${plan.shortageCount === 1 ? 'artículo' : 'artículos'} para producir ${formatQty(desiredQty)} ${recipe.yieldUnit}.`
              )}
            </strong>{' '}
            {t(
              'Os itens insuficientes estão destacados em vermelho abaixo. Revise antes de confirmar a produção.',
              'Los artículos insuficientes están resaltados en rojo abajo. Revisa antes de confirmar la producción.'
            )}
          </span>
        </div>
      )}

      {tablesReady && plan.shortageCount === 0 && desiredQty > 0 && plan.deductionLines.length > 0 && (
        <div className="flex items-center gap-2 px-4 py-2.5 bg-[#EAF4EF] border border-[#BCDCC9] text-[#1E6F4C] text-sm rounded-md">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>
            {t(
              'Todos os ingredientes e embalagens têm estoque suficiente para esta produção.',
              'Todos los ingredientes y embalajes tienen stock suficiente para esta producción.'
            )}
          </span>
        </div>
      )}

      {plan.hasIncompatibleUnit && (
        <div className="flex items-start gap-2.5 px-4 py-3 bg-[#FBECEC] border border-[#E5BABA] text-[#A83232] text-xs rounded-md">
          <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
          <span>
            {t(
              'Um ou mais itens estão com unidade incompatível com o cadastro e serão ignorados na baixa de estoque.',
              'Uno o más artículos tienen una unidad incompatible con el registro y se omitirán al descontar del stock.'
            )}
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

      {/* Batch Comparison List: Direct Cost, Sale, and Profit */}
      <section className="bg-white border border-[#E6E2DB] rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#E6E2DB] flex flex-col sm:flex-row sm:items-center justify-between gap-1.5">
          <div>
            <h2 className="font-display text-lg font-semibold text-[#1F1B18]">
              {t(
                'Comparativo por lote (custo direto, venda e lucro)',
                'Comparativo por lote (costo directo, venta y ganancia)'
              )}
            </h2>
            <p className="text-xs text-[#6B645C] mt-0.5">
              {t(
                'Custo direto = ingredientes + embalagens + operacional. Lucro = venda − custo direto.',
                'Costo directo = ingredientes + embalajes + operativo. Ganancia = venta − costo directo.'
              )}
            </p>
          </div>
          <span className="text-xs text-[#6B645C] whitespace-nowrap">
            {t('Canal:', 'Canal:')}{' '}
            <strong className="text-[#1F1B18]">
              {translateChannelLabel(plan.financials.channelLabel, lang)}
            </strong>
          </span>
        </div>

        {/* Mobile stacked cards */}
        <ul className="sm:hidden divide-y divide-[#E6E2DB]">
          {batchComparisonRows.map((row) => {
            const isSelected = Math.abs(desiredQty - row.desiredQty) < 0.001;
            const isBase = Math.abs(baseYieldQty - row.desiredQty) < 0.001;
            const belowCost = row.financials.hasSalePrice && row.financials.belowDirectCost;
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
                      {belowCost && (
                        <AlertTriangle
                          className="w-3.5 h-3.5 shrink-0 text-[#A83232]"
                          aria-label={t(
                            'Abaixo do custo direto para comprar de novo',
                            'Bajo el costo directo para volver a comprar'
                          )}
                        />
                      )}
                    </span>
                    <span className="font-mono text-[11px] text-[#6B645C] tabular-nums">
                      {formatDurationMinutes(row.time.activeMinutes)} {t('ativo', 'activo')}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-x-4 gap-y-2 text-xs">
                    <div>
                      <div className="text-[#6B645C]">{t('Custo direto', 'Costo directo')}</div>
                      <div className="font-mono font-semibold text-[#1F1B18] tabular-nums">
                        {formatBRL(row.financials.directCost)}
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="text-[#6B645C]">{t('Total venda', 'Total venta')}</div>
                      <div className="font-mono font-medium text-[#5C2A35] tabular-nums">
                        {row.financials.hasSalePrice ? formatBRL(row.financials.totalSale) : '—'}
                      </div>
                    </div>
                    <div className="col-span-2 flex justify-between gap-2 pt-1.5 border-t border-dashed border-[#E6E2DB]">
                      <span className="text-[#6B645C]">
                        {t('Lucro/', 'Ganancia/')}{recipe.yieldUnit}
                      </span>
                      <span
                        className={`font-mono font-semibold tabular-nums ${
                          !row.financials.hasSalePrice
                            ? 'text-[#8C847B]'
                            : row.financials.unitProfit < 0
                              ? 'text-[#A83232]'
                              : 'text-[#1E6F4C]'
                        }`}
                      >
                        {row.financials.hasSalePrice ? formatBRL(row.financials.unitProfit) : '—'}
                      </span>
                    </div>
                    <div className="col-span-2 flex justify-between gap-2 pt-1 border-t border-dashed border-[#E6E2DB]">
                      <span className="text-[#17573B] font-medium">
                        {t('Lucro do lote', 'Ganancia del lote')}
                      </span>
                      <span
                        className={`font-mono font-semibold tabular-nums ${
                          !row.financials.hasSalePrice
                            ? 'text-[#8C847B]'
                            : row.financials.profit < 0
                              ? 'text-[#A83232]'
                              : 'text-[#17573B]'
                        }`}
                      >
                        {row.financials.hasSalePrice ? formatBRL(row.financials.profit) : '—'}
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
                <th className="py-2.5 px-4">{t('Lote', 'Lote')}</th>
                <th className="py-2.5 px-3 text-right whitespace-nowrap">
                  {t('Custo direto', 'Costo directo')}
                </th>
                <th className="py-2.5 px-3 text-right whitespace-nowrap">
                  {t('Total venda', 'Total venta')}
                </th>
                <th className="py-2.5 px-3 text-right whitespace-nowrap">
                  {t('Lucro/', 'Ganancia/')}{recipe.yieldUnit}
                </th>
                <th className="py-2.5 px-4 text-right whitespace-nowrap">
                  {t('Lucro do lote', 'Ganancia del lote')}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E6E2DB]">
              {batchComparisonRows.map((row) => {
                const isSelected = Math.abs(desiredQty - row.desiredQty) < 0.001;
                const isBase = Math.abs(baseYieldQty - row.desiredQty) < 0.001;
                const belowCost = row.financials.hasSalePrice && row.financials.belowDirectCost;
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
                        {belowCost && (
                          <AlertTriangle
                            className="w-3.5 h-3.5 shrink-0 text-[#A83232]"
                            aria-label={t(
                              'Abaixo do custo direto para comprar de novo',
                              'Bajo el costo directo para volver a comprar'
                            )}
                          />
                        )}
                      </div>
                      <div className="font-mono text-[11px] text-[#8C847B] tabular-nums">
                        {formatDurationMinutes(row.time.activeMinutes)} {t('ativo', 'activo')}
                      </div>
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums font-medium text-[#1F1B18] whitespace-nowrap">
                      {formatBRL(row.financials.directCost)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums font-medium text-[#5C2A35] whitespace-nowrap">
                      {row.financials.hasSalePrice ? formatBRL(row.financials.totalSale) : '—'}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                      {row.financials.hasSalePrice ? (
                        <div>
                          <div
                            className={`font-semibold ${
                              row.financials.unitProfit < 0 ? 'text-[#A83232]' : 'text-[#1E6F4C]'
                            }`}
                          >
                            {formatBRL(row.financials.unitProfit)}
                          </div>
                          <div className="text-[11px] text-[#8C847B]">
                            {formatPercent(row.financials.profitMarkupPercent)}
                          </div>
                        </div>
                      ) : (
                        <span className="text-[#8C847B]">—</span>
                      )}
                    </td>
                    <td
                      className={`py-3 px-4 text-right font-mono tabular-nums font-semibold whitespace-nowrap bg-[#F7FAF8]/70 ${
                        !row.financials.hasSalePrice
                          ? 'text-[#8C847B]'
                          : row.financials.profit < 0
                            ? 'text-[#A83232]'
                            : 'text-[#17573B]'
                      }`}
                    >
                      {row.financials.hasSalePrice ? formatBRL(row.financials.profit) : '—'}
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
            t('Ingredientes para produção', 'Ingredientes para producción'),
            plan.ingredientLines,
            t(
              'Nenhum ingrediente direto cadastrado nesta receita.',
              'Ningún ingrediente directo registrado en esta receta.'
            )
          )}

          {plan.subrecipeLines.length > 0 && (
            <section className="bg-white border border-[#E6E2DB] rounded-lg overflow-hidden">
              <div className="px-5 py-3.5 border-b border-[#E6E2DB] flex items-center justify-between gap-3">
                <h2 className="font-display text-lg font-semibold text-[#1F1B18]">
                  {t('Subreceitas necessárias', 'Subrecetas necesarias')}
                </h2>
                <span className="text-xs text-[#6B645C] font-mono tabular-nums">
                  {t('fator', 'factor')} {formatFactor(plan.factorPercent)}%
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-sm">
                  <thead>
                    <tr className="bg-[#FAF9F7] border-b border-[#E6E2DB] text-xs font-medium text-[#6B645C]">
                      <th className="py-2.5 px-4">{t('Subreceita', 'Subreceta')}</th>
                      <th className="py-2.5 px-3 text-right">{t('Base', 'Base')}</th>
                      <th className="py-2.5 px-3 text-right">{t('Usar agora', 'Usar ahora')}</th>
                      <th className="py-2.5 px-4 text-right">{t('Custo est.', 'Costo est.')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E6E2DB]">
                    {plan.subrecipeLines.map((sub, idx) => (
                      <tr key={`${sub.recipeId}-${idx}`}>
                        <td className="py-3 px-4 font-medium text-[#1F1B18]">
                          {sub.name}
                          {sub.cycleDetected && (
                            <span className="ml-2 text-xs text-[#A83232]">({t('ciclo!', '¡ciclo!')})</span>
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
            t('Embalagens para produção', 'Embalajes para producción'),
            plan.packagingLines,
            t(
              'Nenhuma embalagem cadastrada nesta receita.',
              'Ningún embalaje registrado en esta receta.'
            )
          )}

          {/* Consolidated stock deduction table when subrecipes exist */}
          {plan.subrecipeLines.length > 0 && plan.deductionLines.length > 0 && (
            <section className="bg-white border border-[#E6E2DB] rounded-lg overflow-hidden">
              <div className="px-5 py-3.5 border-b border-[#E6E2DB]">
                <h2 className="font-display text-lg font-semibold text-[#1F1B18]">
                  {t(
                    'Baixa consolidada no estoque (inclui subreceitas)',
                    'Salida consolidada de stock (incluye subrecetas)'
                  )}
                </h2>
                <p className="text-xs text-[#6B645C] mt-0.5">
                  {t(
                    'Quantidades exatas que serão descontadas do estoque ao confirmar a produção.',
                    'Cantidades exactas que se descontarán del stock al confirmar la producción.'
                  )}
                </p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-sm">
                  <thead>
                    <tr className="bg-[#FAF9F7] border-b border-[#E6E2DB] text-xs font-medium text-[#6B645C]">
                      <th className="py-2.5 px-4">{t('Item', 'Artículo')}</th>
                      <th className="py-2.5 px-3 text-right">{t('Estoque atual', 'Stock actual')}</th>
                      <th className="py-2.5 px-3 text-right">{t('Baixa', 'Descuento')}</th>
                      <th className="py-2.5 px-4 text-right">{t('Saldo após', 'Saldo final')}</th>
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
                            {translateItemType(line.itemType, lang)}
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
                            ? t('Incompatível', 'Incompatible')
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
              {t('Resumo desta produção', 'Resumen de esta producción')}
            </h2>

            {/* 1. Custo direto */}
            <div className="space-y-1.5 text-sm">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-[#6B645C]">
                {t('1. Custo direto', '1. Costo directo')}
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[#6B645C]">
                  {t('Ingredientes', 'Ingredientes')}
                  {plan.costs.subrecipesCost > 0 ? t(' + subreceitas', ' + subrecetas') : ''}
                </span>
                <span className="font-mono tabular-nums text-[#1F1B18]">
                  {formatBRL(plan.costs.ingredientsRawCost + plan.costs.subrecipesCost)}
                </span>
              </div>
              {plan.costs.wasteCost > 0 && (
                <div className="flex justify-between gap-2 text-xs text-[#8C847B] pl-3">
                  <span>{t('Perda', 'Merma')} ({formatQty(recipe.wastePercent)}%)</span>
                  <span className="font-mono tabular-nums">+{formatBRL(plan.costs.wasteCost)}</span>
                </div>
              )}
              <div className="flex justify-between gap-2">
                <span className="text-[#6B645C]">{t('Embalagens', 'Embalajes')}</span>
                <span className="font-mono tabular-nums text-[#1F1B18]">
                  {formatBRL(plan.costs.packagingCost)}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[#6B645C]">
                  {t('Operacional', 'Operativo')} ({formatBRL(plan.costs.operationalRatePerHour)}/h ×{' '}
                  {formatDurationMinutes(plan.time.activeMinutes)})
                </span>
                <span className="font-mono tabular-nums text-[#1F1B18]">
                  {formatBRL(plan.costs.operationalCost)}
                </span>
              </div>
              {plan.time.restMinutes > 0 && (
                <div className="flex justify-between gap-2 text-xs text-[#8C847B] pt-0.5">
                  <span>{t('Descanso', 'Descanso')} ({formatDurationMinutes(plan.time.restMinutes)})</span>
                  <span>{t('Não cobrado', 'No cobrado')}</span>
                </div>
              )}

              <div className="pt-2 border-t border-dashed border-[#E6E2DB] flex items-baseline justify-between gap-2">
                <span className="font-semibold text-[#1F1B18] text-xs">
                  {t('Custo direto total', 'Costo directo total')}
                </span>
                <span className="font-mono text-base font-semibold text-[#1F1B18] tabular-nums">
                  {formatBRL(plan.financials.directCost)}
                </span>
              </div>
              <div className="flex items-baseline justify-between gap-2 text-xs">
                <span className="text-[#6B645C]">{t('Custo direto/', 'Costo directo/')}{recipe.yieldUnit}</span>
                <span className="font-mono font-medium text-[#6B645C] tabular-nums">
                  {formatBRL(plan.costs.directUnitCost)}
                </span>
              </div>
            </div>

            {/* 2. Venda e lucro */}
            <div className="pt-3 border-t border-[#E6E2DB] space-y-2 text-sm">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-[#6B645C]">
                {t('2. Venda e lucro', '2. Venta y ganancia')}
              </div>
              <div className="flex items-baseline justify-between gap-2">
                <span className="font-medium text-[#5C2A35]">
                  {t('Total de venda', 'Total de venta')} (
                  {translateChannelLabel(plan.financials.channelLabel, lang)})
                </span>
                <span className="font-mono text-lg font-semibold text-[#5C2A35] tabular-nums">
                  {plan.financials.hasSalePrice ? formatBRL(plan.financials.totalSale) : '—'}
                </span>
              </div>

              {plan.financials.hasSalePrice && plan.financials.deliveryCostTotal > 0 && (
                <div className="flex justify-between gap-2 text-xs text-[#8C847B]">
                  <span>{t('Entrega', 'Envío')}</span>
                  <span className="font-mono tabular-nums">
                    −{formatBRL(plan.financials.deliveryCostTotal)}
                  </span>
                </div>
              )}
              {plan.financials.hasSalePrice && plan.financials.paymentFeeTotal > 0 && (
                <div className="flex justify-between gap-2 text-xs text-[#8C847B]">
                  <span>
                    {t('Taxa de pagamento', 'Comisión de pago')} ({formatQty(recipe.paymentFeePercent)}%)
                  </span>
                  <span className="font-mono tabular-nums">
                    −{formatBRL(plan.financials.paymentFeeTotal)}
                  </span>
                </div>
              )}

              {plan.financials.hasSalePrice ? (
                <>
                  <div className="pt-2 border-t border-dashed border-[#E6E2DB] flex items-baseline justify-between gap-2">
                    <span className="text-[#1F1B18] font-medium text-xs">
                      {t('Lucro por', 'Ganancia por')} {recipe.yieldUnit}
                    </span>
                    <span
                      className={`font-mono font-semibold tabular-nums ${
                        plan.financials.unitProfit < 0 ? 'text-[#A83232]' : 'text-[#1E6F4C]'
                      }`}
                    >
                      {formatBRL(plan.financials.unitProfit)}
                    </span>
                  </div>
                  <div
                    className={`px-3 py-2.5 border rounded-md flex items-baseline justify-between gap-2 ${
                      plan.financials.belowDirectCost
                        ? 'bg-[#FBECEC] border-[#E5BABA]'
                        : 'bg-[#EAF4EF] border-[#BCDCC9]'
                    }`}
                  >
                    <div>
                      <div
                        className={`font-semibold text-sm ${
                          plan.financials.belowDirectCost ? 'text-[#8C2323]' : 'text-[#17573B]'
                        }`}
                      >
                        {t('Lucro do lote', 'Ganancia del lote')}
                      </div>
                      <div
                        className={`text-[11px] font-mono tabular-nums ${
                          plan.financials.belowDirectCost ? 'text-[#8C2323]' : 'text-[#2D6A4F]'
                        }`}
                      >
                        {formatPercent(plan.financials.profitMarkupPercent)} {t('s/ direto', 's/ directo')}
                      </div>
                    </div>
                    <span
                      className={`font-mono text-lg font-semibold tabular-nums ${
                        plan.financials.profit >= 0 ? 'text-[#17573B]' : 'text-[#A83232]'
                      }`}
                    >
                      {formatBRL(plan.financials.profit)}
                    </span>
                  </div>
                  {plan.financials.belowDirectCost && (
                    <p className="text-xs rounded-md px-3 py-2 leading-relaxed border text-[#8C2323] bg-[#FBECEC] border-[#E5BABA]">
                      {t(
                        'Abaixo do custo direto para comprar de novo.',
                        'Bajo el costo directo para volver a comprar.'
                      )}{' '}
                      {t('Mínimo:', 'Mínimo:')}{' '}
                      <strong className="font-mono tabular-nums">
                        {formatBRL(plan.financials.minUnitPriceForDirectCost)}/
                        {recipe.yieldUnit}
                      </strong>
                      .
                    </p>
                  )}
                </>
              ) : (
                <p className="text-xs text-[#8C847B] leading-relaxed">
                  {t('Defina um preço na receita ou selecione ', 'Define un precio en la receta o selecciona ')}
                  <strong>Sug. {formatQty(plan.baseBreakdown.chosenProfitPercent)}%</strong>{' '}
                  {t('acima para ver o lucro.', 'arriba para ver la ganancia.')}
                </p>
              )}

              {plan.time.usesStructuredTime && (
                <p className="pt-1 text-[11px] text-[#8C847B] leading-relaxed">
                  {t('Custo base de precificação:', 'Costo base de cálculo:')}{' '}
                  {formatBRL(plan.costs.baseUnitCost)}/{recipe.yieldUnit}.{' '}
                  {t(
                    `Em lotes menores, o tempo fixo (${formatQty(plan.time.fixedActiveMinutes)} min) pesa mais por unidade.`,
                    `En lotes menores, el tiempo fijo (${formatQty(plan.time.fixedActiveMinutes)} min) pesa más por unidad.`
                  )}
                </p>
              )}
            </div>
          </section>

          <section className="bg-white border border-[#E6E2DB] rounded-lg p-5 space-y-4">
            <div>
              <h2 className="font-display text-lg font-semibold text-[#1F1B18]">
                {t('Registrar produção', 'Registrar producción')}
              </h2>
              <p className="text-xs text-[#6B645C] mt-0.5 leading-relaxed">
                {t(
                  'Consultar quantidades não altera a receita nem o estoque. A baixa só acontece ao confirmar abaixo.',
                  'Consultar cantidades no modifica la receta ni el stock. El descuento solo ocurre al confirmar abajo.'
                )}
              </p>
            </div>

            <div>
              <label
                htmlFor="production-notes"
                className="block text-xs font-medium text-[#6B645C] mb-1"
              >
                {t('Observações (opcional)', 'Notas (opcional)')}
              </label>
              <input
                id="production-notes"
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder={t('Ex.: Encomenda do fim de semana', 'Ej.: Pedido del fin de semana')}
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
              <span>
                {saving
                  ? t('Confirmando...', 'Confirmando...')
                  : t('Confirmar produção', 'Confirmar producción')}
              </span>
            </button>
          </section>

          {recentProductions.length > 0 && (
            <section className="bg-white border border-[#E6E2DB] rounded-lg p-5 space-y-3">
              <div className="flex items-center gap-2">
                <History className="w-4 h-4 text-[#6B645C]" />
                <h2 className="font-display text-base font-semibold text-[#1F1B18]">
                  {t('Produções recentes', 'Producciones recientes')}
                </h2>
              </div>
              <ul className="divide-y divide-[#E6E2DB] text-xs">
                {recentProductions.map((run) => {
                  const parsed = parseProductionLogNote(run.notes);
                  const hasGrid =
                    parsed.cost !== null ||
                    parsed.sale !== null ||
                    parsed.profit !== null;
                  return (
                    <li key={run.key} className="py-3 first:pt-0 last:pb-0 space-y-1.5">
                      <div className="font-medium text-[#1F1B18] leading-snug">
                        {parsed.header || run.notes}
                      </div>
                      {hasGrid && (
                        <div className="grid grid-cols-1 min-[340px]:grid-cols-3 gap-x-3 gap-y-1.5 bg-[#FAF9F7] border border-[#E6E2DB] rounded-md px-3 py-2 font-mono tabular-nums text-[11px]">
                          <div className="flex justify-between gap-1 min-[340px]:flex-col min-[340px]:gap-0">
                            <span className="font-sans text-[#6B645C]">{t('Custo:', 'Costo:')}</span>
                            <span className="text-[#1F1B18] font-medium">
                              {parsed.cost !== null ? formatBRL(parsed.cost) : '—'}
                            </span>
                          </div>
                          <div className="flex justify-between gap-1 min-[340px]:flex-col min-[340px]:gap-0">
                            <span className="font-sans text-[#6B645C]">{t('Venda:', 'Venta:')}</span>
                            <span className="text-[#5C2A35] font-medium">
                              {parsed.sale !== null ? formatBRL(parsed.sale) : '—'}
                            </span>
                          </div>
                          <div className="flex justify-between gap-1 min-[340px]:flex-col min-[340px]:gap-0">
                            <span className="font-sans text-[#6B645C]">{t('Lucro:', 'Ganancia:')}</span>
                            <span
                              className={`font-semibold ${
                                parsed.profit === null
                                  ? 'text-[#8C847B]'
                                  : parsed.profit >= 0
                                    ? 'text-[#1E6F4C]'
                                    : 'text-[#A83232]'
                              }`}
                            >
                              {parsed.profit !== null ? formatBRL(parsed.profit) : '—'}
                            </span>
                          </div>
                        </div>
                      )}
                      {parsed.extraNotes && (
                        <div className="text-[#6B645C] italic">{parsed.extraNotes}</div>
                      )}
                      <div className="text-[#8C847B]">
                        {formatDateTimeBR(run.createdAt)} · {run.itemCount}{' '}
                        {run.itemCount === 1
                          ? t('item baixado', 'artículo descontado')
                          : t('itens baixados', 'artículos descontados')}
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
