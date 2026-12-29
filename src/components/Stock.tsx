import {
  AlertTriangle,
  ArrowDownCircle,
  ArrowUpCircle,
  Check,
  CheckCircle2,
  Copy,
  History,
  MessageCircle,
  RefreshCw,
  Search,
  ShoppingBag,
  X,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { formatBRL, getCompatibleUnits } from '../lib/calc';
import { useI18n, type Language } from '../lib/i18n';
import {
  buildSuggestedShoppingList,
  computeStockBalances,
  formatShoppingListText,
  formatStockQty,
  getMovementTypeLabel,
} from '../lib/stock';
import type {
  AppData,
  Ingredient,
  IngredientCategory,
  StockMovement,
  StockMovementType,
  Unit,
} from '../types';

interface StockProps {
  data: AppData;
  movements: StockMovement[];
  minimums: Record<string, number>;
  serverBalances: Record<string, number>;
  tablesReady: boolean;
  loading: boolean;
  onRefresh: () => Promise<void>;
  onSaveMinimum: (item: Ingredient, minQty: number) => Promise<{ ok: boolean; error: string | null }>;
  onRegisterPurchase: (params: {
    item: Ingredient;
    qty: number;
    unit: Unit;
    totalPricePaid: number | null;
    updateCatalogPrice: boolean;
    notes: string;
  }) => Promise<{ ok: boolean; error: string | null }>;
  onRegisterAdjustment: (params: {
    item: Ingredient;
    movementType: Extract<StockMovementType, 'ajuste' | 'perda'>;
    direction: 'in' | 'out';
    qty: number;
    unit: Unit;
    notes: string;
  }) => Promise<{ ok: boolean; error: string | null }>;
}

function parseLocaleNumber(raw: string): number {
  const num = Number(raw.trim().replace(',', '.'));
  return Number.isFinite(num) ? num : NaN;
}

function formatDateTimeBR(iso: string, lang: Language): string {
  try {
    const d = new Date(iso);
    return d.toLocaleString(lang === 'es' ? 'es' : 'pt-BR', {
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

function translateMovementType(type: StockMovementType, lang: Language): string {
  if (lang === 'pt') return getMovementTypeLabel(type);
  switch (type) {
    case 'entrada_compra':
      return 'Entrada (compra)';
    case 'saida_producao':
      return 'Salida (producción)';
    case 'perda':
      return 'Pérdida';
    case 'ajuste':
      return 'Ajuste';
  }
}

export function Stock({
  data,
  movements,
  minimums,
  serverBalances,
  tablesReady,
  loading,
  onRefresh,
  onSaveMinimum,
  onRegisterPurchase,
  onRegisterAdjustment,
}: StockProps) {
  const { t, lang } = useI18n();
  const [viewTab, setViewTab] = useState<'balances' | 'shopping'>('balances');
  const [categoryFilter, setCategoryFilter] = useState<'all' | IngredientCategory>('all');
  const [onlyBelowMin, setOnlyBelowMin] = useState(false);
  const [search, setSearch] = useState('');
  const [expandedHistoryId, setExpandedHistoryId] = useState<string | null>(null);
  const [minDrafts, setMinDrafts] = useState<Record<string, string>>({});
  const [savingMinId, setSavingMinId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const [copiedList, setCopiedList] = useState(false);

  // Modal: Registrar entrada (compra)
  const [purchaseOpen, setPurchaseOpen] = useState(false);
  const [purchaseItemId, setPurchaseItemId] = useState('');
  const [purchaseQty, setPurchaseQty] = useState('');
  const [purchaseUnit, setPurchaseUnit] = useState<Unit>('kg');
  const [purchasePrice, setPurchasePrice] = useState('');
  const [purchaseUpdatePrice, setPurchaseUpdatePrice] = useState(true);
  const [purchaseNotes, setPurchaseNotes] = useState('');
  const [purchaseSaving, setPurchaseSaving] = useState(false);
  const [purchaseError, setPurchaseError] = useState<string | null>(null);

  // Modal: Registrar ajuste / perda
  const [adjustOpen, setAdjustOpen] = useState(false);
  const [adjustItemId, setAdjustItemId] = useState('');
  const [adjustKind, setAdjustKind] = useState<'perda' | 'ajuste_down' | 'ajuste_up'>('perda');
  const [adjustQty, setAdjustQty] = useState('');
  const [adjustUnit, setAdjustUnit] = useState<Unit>('kg');
  const [adjustNotes, setAdjustNotes] = useState('');
  const [adjustSaving, setAdjustSaving] = useState(false);
  const [adjustError, setAdjustError] = useState<string | null>(null);

  const activeItems = useMemo(
    () =>
      data.ingredients
        .filter((i) => i.active !== false)
        .sort((a, b) => a.name.localeCompare(b.name, lang === 'es' ? 'es' : 'pt-BR')),
    [data.ingredients, lang]
  );

  const recipeNameMap = useMemo(
    () => new Map(data.recipes.map((r) => [r.id, r.name])),
    [data.recipes]
  );

  const balances = useMemo(
    () => computeStockBalances(activeItems, movements, serverBalances),
    [activeItems, movements, serverBalances]
  );

  const movementsByItem = useMemo(() => {
    const map = new Map<string, StockMovement[]>();
    for (const mov of movements) {
      const list = map.get(mov.itemId) ?? [];
      list.push(mov);
      map.set(mov.itemId, list);
    }
    return map;
  }, [movements]);

  const shoppingList = useMemo(
    () => buildSuggestedShoppingList(activeItems, balances, minimums),
    [activeItems, balances, minimums]
  );

  const shoppingText = useMemo(
    () => formatShoppingListText(shoppingList, data.settings.businessName),
    [shoppingList, data.settings.businessName]
  );

  const belowMinCount = shoppingList.length;
  const withoutMinCount = useMemo(
    () => activeItems.filter((i) => (minimums[i.id] ?? 0) <= 0).length,
    [activeItems, minimums]
  );

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return activeItems.filter((item) => {
      if (categoryFilter !== 'all' && item.category !== categoryFilter) return false;
      const min = minimums[item.id] ?? 0;
      const bal = balances[item.id] ?? 0;
      if (onlyBelowMin && !(min > 0 && bal < min - 1e-6)) return false;
      if (q && !item.name.toLowerCase().includes(q) && !(item.supplier ?? '').toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [activeItems, categoryFilter, onlyBelowMin, search, minimums, balances]);

  const openPurchaseModal = (preselected?: Ingredient) => {
    const item = preselected ?? activeItems[0];
    setPurchaseItemId(item?.id ?? '');
    setPurchaseUnit(item?.packageUnit ?? 'un');
    setPurchaseQty('');
    setPurchasePrice('');
    setPurchaseUpdatePrice(true);
    setPurchaseNotes('');
    setPurchaseError(null);
    setPurchaseOpen(true);
  };

  const openAdjustModal = (preselected?: Ingredient) => {
    const item = preselected ?? activeItems[0];
    setAdjustItemId(item?.id ?? '');
    setAdjustUnit(item?.packageUnit ?? 'un');
    setAdjustKind('perda');
    setAdjustQty('');
    setAdjustNotes('');
    setAdjustError(null);
    setAdjustOpen(true);
  };

  const selectedPurchaseItem = useMemo(
    () => activeItems.find((i) => i.id === purchaseItemId) ?? null,
    [activeItems, purchaseItemId]
  );

  const selectedAdjustItem = useMemo(
    () => activeItems.find((i) => i.id === adjustItemId) ?? null,
    [activeItems, adjustItemId]
  );

  const handleSaveMin = async (item: Ingredient) => {
    const raw = minDrafts[item.id];
    if (raw === undefined) return;
    const parsed = raw.trim() === '' ? 0 : parseLocaleNumber(raw);
    if (!Number.isFinite(parsed) || parsed < 0) {
      setFeedback({
        kind: 'error',
        text: t(`Mínimo inválido para "${item.name}".`, `Mínimo inválido para "${item.name}".`),
      });
      return;
    }
    const current = minimums[item.id] ?? 0;
    if (Math.abs(parsed - current) < 1e-6) {
      setMinDrafts((prev) => {
        const next = { ...prev };
        delete next[item.id];
        return next;
      });
      return;
    }

    setSavingMinId(item.id);
    setFeedback(null);
    const res = await onSaveMinimum(item, parsed);
    setSavingMinId(null);

    if (!res.ok) {
      setFeedback({
        kind: 'error',
        text: res.error || t('Erro ao salvar estoque mínimo.', 'Error al guardar el stock mínimo.'),
      });
      return;
    }

    setMinDrafts((prev) => {
      const next = { ...prev };
      delete next[item.id];
      return next;
    });
    setFeedback({
      kind: 'success',
      text: t(`Mínimo de "${item.name}" atualizado.`, `Mínimo de "${item.name}" actualizado.`),
    });
  };

  const handleSubmitPurchase = async (e: React.FormEvent) => {
    e.preventDefault();
    if (purchaseSaving || !selectedPurchaseItem) return;
    const qty = parseLocaleNumber(purchaseQty);
    if (!Number.isFinite(qty) || qty <= 0) {
      setPurchaseError(t('Informe uma quantidade maior que zero.', 'Ingresa una cantidad mayor que cero.'));
      return;
    }
    const hasPriceInput = purchasePrice.trim() !== '';
    const price = hasPriceInput ? parseLocaleNumber(purchasePrice) : null;
    if (hasPriceInput && (price === null || !Number.isFinite(price) || price < 0)) {
      setPurchaseError(t('Preço pago inválido.', 'Precio pagado inválido.'));
      return;
    }

    setPurchaseError(null);
    setPurchaseSaving(true);
    const res = await onRegisterPurchase({
      item: selectedPurchaseItem,
      qty,
      unit: purchaseUnit,
      totalPricePaid: price && price > 0 ? price : null,
      updateCatalogPrice: Boolean(price && price > 0 && purchaseUpdatePrice),
      notes: purchaseNotes.trim(),
    });
    setPurchaseSaving(false);

    if (!res.ok) {
      setPurchaseError(res.error || t('Não foi possível registrar a entrada.', 'No se pudo registrar la entrada.'));
      return;
    }

    setPurchaseOpen(false);
    setFeedback({
      kind: 'success',
      text: t(
        `Entrada de ${formatStockQty(qty, purchaseUnit)} registrada para "${selectedPurchaseItem.name}".`,
        `Entrada de ${formatStockQty(qty, purchaseUnit)} registrada para "${selectedPurchaseItem.name}".`
      ),
    });
  };

  const handleSubmitAdjust = async (e: React.FormEvent) => {
    e.preventDefault();
    if (adjustSaving || !selectedAdjustItem) return;
    const qty = parseLocaleNumber(adjustQty);
    if (!Number.isFinite(qty) || qty <= 0) {
      setAdjustError(t('Informe uma quantidade maior que zero.', 'Ingresa una cantidad mayor que cero.'));
      return;
    }
    if (!adjustNotes.trim()) {
      setAdjustError(t('Informe o motivo do ajuste ou perda.', 'Indica el motivo del ajuste o pérdida.'));
      return;
    }

    const movementType: 'ajuste' | 'perda' = adjustKind === 'perda' ? 'perda' : 'ajuste';
    const direction: 'in' | 'out' = adjustKind === 'ajuste_up' ? 'in' : 'out';

    setAdjustError(null);
    setAdjustSaving(true);
    const res = await onRegisterAdjustment({
      item: selectedAdjustItem,
      movementType,
      direction,
      qty,
      unit: adjustUnit,
      notes: adjustNotes.trim(),
    });
    setAdjustSaving(false);

    if (!res.ok) {
      setAdjustError(res.error || t('Não foi possível registrar o movimento.', 'No se pudo registrar el movimiento.'));
      return;
    }

    setAdjustOpen(false);
    setFeedback({
      kind: 'success',
      text:
        movementType === 'perda'
          ? t(
              `Perda registrada para "${selectedAdjustItem.name}".`,
              `Merma registrada para "${selectedAdjustItem.name}".`
            )
          : t(
              `Ajuste registrado para "${selectedAdjustItem.name}".`,
              `Ajuste registrado para "${selectedAdjustItem.name}".`
            ),
    });
  };

  const handleCopyList = async () => {
    try {
      await navigator.clipboard.writeText(shoppingText);
      setCopiedList(true);
      window.setTimeout(() => setCopiedList(false), 2400);
    } catch {
      setFeedback({
        kind: 'error',
        text: t(
          'Não foi possível copiar automaticamente neste navegador.',
          'No se pudo copiar automáticamente en este navegador.'
        ),
      });
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-semibold tracking-tight text-[#1F1B18]">
            {t('Estoque', 'Stock')}
          </h1>
          <p className="mt-1 text-sm text-[#6B645C]">
            {t(
              'Saldo calculado automaticamente pela soma de todos os movimentos registrados na unidade do cadastro.',
              'Saldo calculado automáticamente con la suma de todos los movimientos registrados en la unidad del catálogo.'
            )}
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => void onRefresh()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-sm font-medium text-[#1F1B18] bg-white border border-[#E6E2DB] hover:bg-[#F3F0EB] rounded-md transition-colors whitespace-nowrap disabled:opacity-60 cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            <span>{t('Atualizar', 'Actualizar')}</span>
          </button>
          <button
            type="button"
            onClick={() => openAdjustModal()}
            disabled={!tablesReady || activeItems.length === 0}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium text-[#1F1B18] bg-white border border-[#E6E2DB] hover:bg-[#F3F0EB] rounded-md transition-colors whitespace-nowrap disabled:opacity-50 cursor-pointer"
          >
            <ArrowDownCircle className="w-4 h-4 text-[#9A6B25]" />
            <span>{t('Registrar ajuste/perda', 'Registrar ajuste/merma')}</span>
          </button>
          <button
            type="button"
            onClick={() => openPurchaseModal()}
            disabled={!tablesReady || activeItems.length === 0}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-[#5C2A35] hover:bg-[#471F28] rounded-md transition-colors whitespace-nowrap disabled:opacity-50 cursor-pointer"
          >
            <ArrowUpCircle className="w-4 h-4" />
            <span>{t('Registrar entrada', 'Registrar entrada')}</span>
          </button>
        </div>
      </div>

      {/* Warning if SQL wasn't executed yet */}
      {!tablesReady && (
        <div className="px-4 py-3 bg-[#FBF4E7] border border-[#E6D0A7] rounded-md text-sm text-[#7A5318]">
          {t(
            'As tabelas de estoque ainda não foram criadas no Supabase. Execute ',
            'Las tablas de stock aún no se crearon en Supabase. Ejecuta '
          )}
          <code className="font-mono text-xs">supabase/estoque.sql</code>{' '}
          {t('(após ', '(después de ')}
          <code className="font-mono text-xs">supabase/tabelas.sql</code>
          {t(
            ') no SQL Editor para habilitar entradas, baixas e saldos.',
            ') en el SQL Editor para habilitar entradas, bajas y saldos.'
          )}
        </div>
      )}

      {feedback && (
        <div
          role={feedback.kind === 'error' ? 'alert' : 'status'}
          className={`flex items-start justify-between gap-3 px-4 py-3 rounded-md text-sm border ${
            feedback.kind === 'error'
              ? 'bg-[#FBECEC] border-[#E5BABA] text-[#A83232]'
              : 'bg-[#EDF6F1] border-[#BCDCC9] text-[#1E6F4C]'
          }`}
        >
          <div className="flex items-start gap-2">
            {feedback.kind === 'error' ? (
              <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
            ) : (
              <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" />
            )}
            <span>{feedback.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="p-0.5 opacity-70 hover:opacity-100 cursor-pointer"
            aria-label={t('Fechar aviso', 'Cerrar aviso')}
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* KPI Strip */}
      <section className="bg-white border border-[#E6E2DB] rounded-lg grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-[#E6E2DB]">
        <div className="p-4 sm:p-5">
          <div className="text-xs font-medium text-[#6B645C]">
            {t('Itens ativos', 'Artículos activos')}
          </div>
          <div className="mt-1.5 font-mono text-2xl font-semibold text-[#1F1B18] tabular-nums">
            {activeItems.length}
          </div>
        </div>
        <div className="p-4 sm:p-5">
          <div className="text-xs font-medium text-[#6B645C]">
            {t('Abaixo do mínimo', 'Bajo el mínimo')}
          </div>
          <div
            className={`mt-1.5 font-mono text-2xl font-semibold tabular-nums ${
              belowMinCount > 0 ? 'text-[#A83232]' : 'text-[#1E6F4C]'
            }`}
          >
            {belowMinCount}
          </div>
        </div>
        <div className="p-4 sm:p-5 border-t lg:border-t-0 border-[#E6E2DB]">
          <div className="text-xs font-medium text-[#6B645C]">
            {t('Sem mínimo definido', 'Sin mínimo definido')}
          </div>
          <div className="mt-1.5 font-mono text-2xl font-semibold text-[#6B645C] tabular-nums">
            {withoutMinCount}
          </div>
        </div>
        <div className="p-4 sm:p-5 border-t lg:border-t-0 border-[#E6E2DB]">
          <div className="text-xs font-medium text-[#6B645C]">
            {t('Movimentos registrados', 'Movimientos registrados')}
          </div>
          <div className="mt-1.5 font-mono text-2xl font-semibold text-[#1F1B18] tabular-nums">
            {movements.length}
          </div>
        </div>
      </section>

      {/* Tabs: Saldos | Compras sugeridas */}
      <div className="border-b border-[#E6E2DB]">
        <div className="flex items-center gap-6 -mb-px">
          <button
            type="button"
            onClick={() => setViewTab('balances')}
            className={`pb-3 text-sm font-medium border-b-2 transition-colors cursor-pointer ${
              viewTab === 'balances'
                ? 'border-[#5C2A35] text-[#5C2A35]'
                : 'border-transparent text-[#6B645C] hover:text-[#1F1B18]'
            }`}
          >
            {t('Saldos e movimentos', 'Saldos y movimientos')}
          </button>
          <button
            type="button"
            onClick={() => setViewTab('shopping')}
            className={`pb-3 text-sm font-medium border-b-2 transition-colors cursor-pointer ${
              viewTab === 'shopping'
                ? 'border-[#5C2A35] text-[#5C2A35]'
                : 'border-transparent text-[#6B645C] hover:text-[#1F1B18]'
            }`}
          >
            {t('Compras sugeridas', 'Compras sugeridas')} ({belowMinCount})
          </button>
        </div>
      </div>

      {viewTab === 'balances' ? (
        <>
          {/* Filters */}
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <div className="inline-flex items-center p-1 bg-[#F3F0EB] rounded-md">
                {(
                  [
                    { id: 'all', label: `${t('Todos', 'Todos')} (${activeItems.length})` },
                    {
                      id: 'ingrediente',
                      label: `${t('Ingredientes', 'Ingredientes')} (${activeItems.filter((i) => i.category === 'ingrediente').length})`,
                    },
                    {
                      id: 'embalagem',
                      label: `${t('Embalagens', 'Embalajes')} (${activeItems.filter((i) => i.category === 'embalagem').length})`,
                    },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setCategoryFilter(tab.id)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-sm transition-colors whitespace-nowrap cursor-pointer ${
                      categoryFilter === tab.id
                        ? 'bg-white text-[#1F1B18] shadow-xs'
                        : 'text-[#6B645C] hover:text-[#1F1B18]'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <label className="inline-flex items-center gap-2 text-sm text-[#1F1B18] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={onlyBelowMin}
                  onChange={(e) => setOnlyBelowMin(e.target.checked)}
                  className="w-4 h-4 rounded border-[#CFC9BF] accent-[#5C2A35]"
                />
                <span>{t('Só abaixo do mínimo', 'Solo bajo el mínimo')}</span>
              </label>
            </div>

            <div className="relative w-full lg:w-72">
              <Search className="w-4 h-4 text-[#8C847B] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={t('Buscar por nome ou fornecedor...', 'Buscar por nombre o proveedor...')}
                className="w-full h-10 pl-9 pr-3 text-sm bg-white border border-[#E6E2DB] rounded-md text-[#1F1B18] placeholder:text-[#8C847B]"
              />
            </div>
          </div>

          {/* Stock Table */}
          <div className="bg-white border border-[#E6E2DB] rounded-lg overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse min-w-[720px]">
                <thead>
                  <tr className="border-b border-[#E6E2DB] bg-[#FAF9F7] text-xs font-medium text-[#6B645C]">
                    <th className="py-3 px-4">{t('Item', 'Artículo')}</th>
                    <th className="py-3 px-3 text-right">{t('Saldo atual', 'Saldo actual')}</th>
                    <th className="py-3 px-3 text-right">{t('Mínimo', 'Mínimo')}</th>
                    <th className="py-3 px-3">{t('Situação', 'Estado')}</th>
                    <th className="py-3 px-4 text-right">{t('Ações', 'Acciones')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E6E2DB] text-sm">
                  {filteredItems.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-12 px-4 text-center text-[#6B645C]">
                        {t(
                          'Nenhum item encontrado com os filtros atuais.',
                          'No se encontraron artículos con los filtros actuales.'
                        )}
                      </td>
                    </tr>
                  ) : (
                    filteredItems.map((item) => {
                      const bal = balances[item.id] ?? 0;
                      const min = minimums[item.id] ?? 0;
                      const isNegative = bal < -1e-6;
                      const isBelow = min > 0 && bal < min - 1e-6;
                      const itemMovs = movementsByItem.get(item.id) ?? [];
                      const showHistory = expandedHistoryId === item.id;
                      const minDraftVal =
                        minDrafts[item.id] !== undefined
                          ? minDrafts[item.id]
                          : min > 0
                            ? String(min)
                            : '';

                      return (
                        <tr
                          key={item.id}
                          className={`align-top transition-colors ${
                            isBelow || isNegative
                              ? 'bg-[#FDF6F6] hover:bg-[#FBEFEF]'
                              : 'hover:bg-[#FAF9F7]/70'
                          }`}
                        >
                          <td className="py-3 px-4">
                            <div className="font-medium text-[#1F1B18]">{item.name}</div>
                            <div className="text-xs text-[#8C847B]">
                              {item.category === 'embalagem'
                                ? t('Embalagem', 'Embalaje')
                                : t('Ingrediente', 'Ingrediente')}
                              {item.supplier ? ` · ${item.supplier}` : ''}
                              {` · ${itemMovs.length} ${
                                itemMovs.length === 1
                                  ? t('movimento', 'movimiento')
                                  : t('movimentos', 'movimientos')
                              }`}
                            </div>

                            {showHistory && (
                              <div className="mt-3 pt-2.5 border-t border-[#E6E2DB] text-xs space-y-1.5">
                                <div className="font-medium text-[#6B645C]">
                                  {t('Histórico de movimentos', 'Historial de movimientos')}
                                </div>
                                {itemMovs.length === 0 ? (
                                  <div className="text-[#8C847B]">
                                    {t(
                                      'Nenhum movimento registrado para este item.',
                                      'No hay movimientos registrados para este artículo.'
                                    )}
                                  </div>
                                ) : (
                                  <div className="space-y-1.5 max-h-60 overflow-y-auto pr-1">
                                    {itemMovs.map((m) => {
                                      const recName = m.recipeId ? recipeNameMap.get(m.recipeId) : null;
                                      const isPositive = m.quantity >= 0;
                                      return (
                                        <div
                                          key={m.id}
                                          className="flex flex-wrap items-baseline justify-between gap-2 py-1 border-b border-[#E6E2DB]/60 last:border-b-0"
                                        >
                                          <div className="space-y-0.5">
                                            <div className="text-[#1F1B18]">
                                              <span className="font-medium">
                                                {translateMovementType(m.movementType, lang)}
                                              </span>
                                              {recName && (
                                                <span className="text-[#6B645C]"> · {recName}</span>
                                              )}
                                            </div>
                                            <div className="text-[#8C847B]">
                                              {formatDateTimeBR(m.createdAt, lang)}
                                              {m.notes ? ` · ${m.notes}` : ''}
                                            </div>
                                          </div>
                                          <div className="text-right font-mono tabular-nums whitespace-nowrap">
                                            <div
                                              className={
                                                isPositive
                                                  ? 'text-[#1E6F4C] font-medium'
                                                  : 'text-[#A83232] font-medium'
                                              }
                                            >
                                              {isPositive ? '+' : ''}
                                              {formatStockQty(m.quantity, m.unit)}
                                            </div>
                                            {m.unitCost !== null && m.unitCost > 0 && (
                                              <div className="text-[11px] text-[#8C847B]">
                                                {formatBRL(m.unitCost)}/{m.unit}
                                              </div>
                                            )}
                                          </div>
                                        </div>
                                      );
                                    })}
                                  </div>
                                )}
                              </div>
                            )}
                          </td>

                          <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                            <span
                              className={`font-semibold ${
                                isNegative || isBelow ? 'text-[#A83232]' : 'text-[#1F1B18]'
                              }`}
                            >
                              {formatStockQty(bal, item.packageUnit)}
                            </span>
                          </td>

                          <td className="py-3 px-3 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              <input
                                type="number"
                                min="0"
                                step="any"
                                disabled={!tablesReady || savingMinId === item.id}
                                value={minDraftVal}
                                onChange={(e) =>
                                  setMinDrafts((prev) => ({ ...prev, [item.id]: e.target.value }))
                                }
                                onBlur={() => void handleSaveMin(item)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.currentTarget.blur();
                                  }
                                }}
                                placeholder="0"
                                aria-label={t(`Estoque mínimo de ${item.name}`, `Stock mínimo de ${item.name}`)}
                                className="w-24 h-8 px-2 text-right text-sm font-mono tabular-nums bg-white border border-[#E6E2DB] focus:border-[#5C2A35] focus:outline-none rounded-md text-[#1F1B18] disabled:opacity-50"
                              />
                              <span className="text-xs text-[#6B645C] w-6 text-left">
                                {item.packageUnit}
                              </span>
                            </div>
                          </td>

                          <td className="py-3 px-3 text-xs whitespace-nowrap">
                            {isNegative ? (
                              <span className="font-medium text-[#A83232]">
                                {t('Saldo negativo', 'Saldo negativo')}
                              </span>
                            ) : isBelow ? (
                              <span className="font-medium text-[#A83232]">
                                {t('Abaixo do mínimo', 'Bajo el mínimo')}
                              </span>
                            ) : min > 0 ? (
                              <span className="font-medium text-[#1E6F4C]">
                                {t('Em dia', 'Al día')}
                              </span>
                            ) : (
                              <span className="text-[#8C847B]">
                                {t('Sem mínimo', 'Sin mínimo')}
                              </span>
                            )}
                          </td>

                          <td className="py-3 px-4 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                disabled={!tablesReady}
                                onClick={() => openPurchaseModal(item)}
                                title={t('Registrar entrada', 'Registrar entrada')}
                                className="px-2 py-1 text-xs font-medium text-[#5C2A35] hover:bg-[#F6EEF0] rounded transition-colors disabled:opacity-40 cursor-pointer"
                              >
                                {t('Entrada', 'Entrada')}
                              </button>
                              <button
                                type="button"
                                disabled={!tablesReady}
                                onClick={() => openAdjustModal(item)}
                                title={t('Registrar ajuste ou perda', 'Registrar ajuste o merma')}
                                className="px-2 py-1 text-xs font-medium text-[#6B645C] hover:text-[#1F1B18] hover:bg-[#F3F0EB] rounded transition-colors disabled:opacity-40 cursor-pointer"
                              >
                                {t('Ajuste', 'Ajuste')}
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedHistoryId(showHistory ? null : item.id)
                                }
                                title={t('Histórico de movimentos', 'Historial de movimientos')}
                                aria-label={t(
                                  `Ver histórico de movimentos de ${item.name}`,
                                  `Ver historial de movimientos de ${item.name}`
                                )}
                                className={`p-1.5 rounded transition-colors cursor-pointer ${
                                  showHistory
                                    ? 'bg-[#F6EEF0] text-[#5C2A35]'
                                    : 'text-[#6B645C] hover:text-[#1F1B18] hover:bg-[#F3F0EB]'
                                }`}
                              >
                                <History className="w-4 h-4" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      ) : (
        /* Compras sugeridas */
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <p className="text-sm text-[#6B645C]">
              {lang === 'es' ? (
                <>
                  Artículos activos con saldo bajo el mínimo configurado. La cantidad sugerida repone el stock al{' '}
                  <strong>doble del mínimo</strong>.
                </>
              ) : (
                <>
                  Itens ativos com saldo abaixo do mínimo configurado. A quantidade sugerida repõe o estoque para o{' '}
                  <strong>dobro do mínimo</strong>.
                </>
              )}
            </p>
            {shoppingList.length > 0 && (
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => void handleCopyList()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium text-[#1F1B18] bg-white border border-[#E6E2DB] hover:bg-[#F3F0EB] rounded-md transition-colors whitespace-nowrap cursor-pointer"
                >
                  {copiedList ? (
                    <Check className="w-4 h-4 text-[#1E6F4C]" />
                  ) : (
                    <Copy className="w-4 h-4" />
                  )}
                  <span>
                    {copiedList
                      ? t('Lista copiada', 'Lista copiada')
                      : t('Copiar lista', 'Copiar lista')}
                  </span>
                </button>
                <a
                  href={`https://wa.me/?text=${encodeURIComponent(shoppingText)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-[#1E6F4C] hover:bg-[#17573B] rounded-md transition-colors whitespace-nowrap"
                >
                  <MessageCircle className="w-4 h-4" />
                  <span>{t('Enviar por WhatsApp', 'Enviar por WhatsApp')}</span>
                </a>
              </div>
            )}
          </div>

          <div className="bg-white border border-[#E6E2DB] rounded-lg overflow-hidden">
            {shoppingList.length === 0 ? (
              <div className="py-12 px-4 text-center space-y-2">
                <ShoppingBag className="w-7 h-7 text-[#8C847B] mx-auto" />
                <p className="text-sm font-medium text-[#1F1B18]">
                  {t('Nenhum item abaixo do mínimo.', 'Ningún artículo está bajo el mínimo.')}
                </p>
                <p className="text-xs text-[#6B645C]">
                  {t(
                    'Defina o estoque mínimo na aba “Saldos e movimentos” para receber sugestões automáticas de compra.',
                    'Define el stock mínimo en la pestaña “Saldos y movimientos” para recibir sugerencias automáticas de compra.'
                  )}
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse min-w-[600px]">
                  <thead>
                    <tr className="border-b border-[#E6E2DB] bg-[#FAF9F7] text-xs font-medium text-[#6B645C]">
                      <th className="py-3 px-4">{t('Item', 'Artículo')}</th>
                      <th className="py-3 px-3">{t('Fornecedor', 'Proveedor')}</th>
                      <th className="py-3 px-3 text-right">{t('Saldo atual', 'Saldo actual')}</th>
                      <th className="py-3 px-3 text-right">{t('Mínimo', 'Mínimo')}</th>
                      <th className="py-3 px-4 text-right">{t('Sugestão de compra', 'Sugerencia de compra')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E6E2DB] text-sm">
                    {shoppingList.map((item) => (
                      <tr key={item.itemId} className="hover:bg-[#FAF9F7]">
                        <td className="py-3 px-4">
                          <div className="font-medium text-[#1F1B18]">{item.name}</div>
                          <div className="text-xs text-[#8C847B]">
                            {item.itemType === 'embalagem'
                              ? t('Embalagem', 'Embalaje')
                              : t('Ingrediente', 'Ingrediente')}
                          </div>
                        </td>
                        <td className="py-3 px-3 text-[#6B645C]">{item.supplier || '—'}</td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums text-[#A83232] whitespace-nowrap">
                          {formatStockQty(item.balance, item.unit)}
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums text-[#6B645C] whitespace-nowrap">
                          {formatStockQty(item.minimum, item.unit)}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-[#5C2A35] whitespace-nowrap">
                          {formatStockQty(item.suggestedQty, item.unit)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Modal: Registrar entrada (compra) */}
      {purchaseOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#1F1B18]/40 backdrop-blur-[1px]"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={(e) => void handleSubmitPurchase(e)}
            className="w-full max-w-lg bg-white border border-[#E6E2DB] rounded-lg p-6 shadow-xl space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="font-display text-xl font-semibold text-[#1F1B18]">
                  {t('Registrar entrada (compra)', 'Registrar entrada (compra)')}
                </h2>
                <p className="text-xs text-[#6B645C] mt-0.5">
                  {t(
                    'O preço pago é opcional; se informado, pode atualizar o cadastro e o histórico de preços.',
                    'El precio pagado es opcional; si lo indicas, puede actualizar el catálogo y el historial de precios.'
                  )}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPurchaseOpen(false)}
                className="p-1 text-[#8C847B] hover:text-[#1F1B18] cursor-pointer"
                aria-label={t('Fechar', 'Cerrar')}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {purchaseError && (
              <p className="text-sm text-[#A83232] bg-[#FBECEC] px-3 py-2 rounded-md">
                {purchaseError}
              </p>
            )}

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-[#6B645C] mb-1">
                  {t('Item', 'Artículo')}
                </label>
                <select
                  value={purchaseItemId}
                  onChange={(e) => {
                    const next = activeItems.find((i) => i.id === e.target.value);
                    setPurchaseItemId(e.target.value);
                    if (next) setPurchaseUnit(next.packageUnit);
                  }}
                  className="w-full h-10 px-3 text-sm bg-white border border-[#E6E2DB] rounded-md text-[#1F1B18]"
                >
                  {activeItems.map((i) => (
                    <option key={i.id} value={i.id}>
                      {i.name} (
                      {i.category === 'embalagem'
                        ? t('embalagem', 'embalaje')
                        : t('ingrediente', 'ingrediente')}
                      )
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#6B645C] mb-1">
                    {t('Quantidade comprada', 'Cantidad comprada')}
                  </label>
                  <input
                    type="number"
                    min="0.001"
                    step="any"
                    value={purchaseQty}
                    onChange={(e) => setPurchaseQty(e.target.value)}
                    placeholder={t('Ex.: 5', 'Ej.: 5')}
                    className="w-full h-10 px-3 text-sm font-mono tabular-nums bg-white border border-[#E6E2DB] rounded-md text-[#1F1B18]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#6B645C] mb-1">
                    {t('Unidade', 'Unidad')}
                  </label>
                  <select
                    value={purchaseUnit}
                    onChange={(e) => setPurchaseUnit(e.target.value as Unit)}
                    className="w-full h-10 px-3 text-sm bg-white border border-[#E6E2DB] rounded-md text-[#1F1B18]"
                  >
                    {(selectedPurchaseItem
                      ? getCompatibleUnits(selectedPurchaseItem.packageUnit)
                      : ['un']
                    ).map((u) => (
                      <option key={u} value={u}>
                        {u}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#6B645C] mb-1">
                  {t('Preço total pago (R$, opcional)', 'Precio total pagado (R$, opcional)')}
                </label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={purchasePrice}
                  onChange={(e) => setPurchasePrice(e.target.value)}
                  placeholder={t(
                    'Deixe vazio para não alterar o preço',
                    'Deja vacío para no cambiar el precio'
                  )}
                  className="w-full h-10 px-3 text-sm font-mono tabular-nums bg-white border border-[#E6E2DB] rounded-md text-[#1F1B18]"
                />
                {parseLocaleNumber(purchaseQty) > 0 && parseLocaleNumber(purchasePrice) > 0 && (
                  <p className="mt-1 text-xs text-[#6B645C] font-mono tabular-nums">
                    {t('Custo unitário desta compra:', 'Costo unitario de esta compra:')}{' '}
                    {formatBRL(parseLocaleNumber(purchasePrice) / parseLocaleNumber(purchaseQty))}/
                    {purchaseUnit}
                  </p>
                )}
              </div>

              {purchasePrice.trim() !== '' && parseLocaleNumber(purchasePrice) > 0 && (
                <label className="flex items-start gap-2 text-xs text-[#1F1B18] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={purchaseUpdatePrice}
                    onChange={(e) => setPurchaseUpdatePrice(e.target.checked)}
                    className="mt-0.5 w-4 h-4 rounded accent-[#5C2A35]"
                  />
                  <span>
                    {t(
                      'Atualizar preço de referência no cadastro e salvar o valor anterior no histórico de preços',
                      'Actualizar el precio de referencia en el catálogo y guardar el valor anterior en el historial'
                    )}
                  </span>
                </label>
              )}

              <div>
                <label className="block text-xs font-medium text-[#6B645C] mb-1">
                  {t('Observações (opcional)', 'Observaciones (opcional)')}
                </label>
                <input
                  type="text"
                  value={purchaseNotes}
                  onChange={(e) => setPurchaseNotes(e.target.value)}
                  placeholder={t('Ex.: Compra no Atacadão, nota 123', 'Ej.: Compra mayorista, factura 123')}
                  className="w-full h-10 px-3 text-sm bg-white border border-[#E6E2DB] rounded-md text-[#1F1B18]"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#E6E2DB]">
              <button
                type="button"
                onClick={() => setPurchaseOpen(false)}
                className="px-4 py-2 text-sm font-medium text-[#6B645C] hover:text-[#1F1B18] cursor-pointer"
              >
                {t('Cancelar', 'Cancelar')}
              </button>
              <button
                type="submit"
                disabled={purchaseSaving}
                className="px-4 py-2 text-sm font-medium text-white bg-[#5C2A35] hover:bg-[#471F28] disabled:opacity-60 rounded-md cursor-pointer"
              >
                {purchaseSaving
                  ? t('Salvando...', 'Guardando...')
                  : t('Salvar entrada', 'Guardar entrada')}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: Registrar ajuste / perda */}
      {adjustOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#1F1B18]/40 backdrop-blur-[1px]"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={(e) => void handleSubmitAdjust(e)}
            className="w-full max-w-lg bg-white border border-[#E6E2DB] rounded-lg p-6 shadow-xl space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="font-display text-xl font-semibold text-[#1F1B18]">
                  {t('Registrar ajuste / perda', 'Registrar ajuste / merma')}
                </h2>
                <p className="text-xs text-[#6B645C] mt-0.5">
                  {t(
                    'Corrija diferenças de inventário ou registre perdas, validade vencida ou avarias.',
                    'Corrige diferencias de inventario o registra mermas, vencimientos o daños.'
                  )}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAdjustOpen(false)}
                className="p-1 text-[#8C847B] hover:text-[#1F1B18] cursor-pointer"
                aria-label={t('Fechar', 'Cerrar')}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {adjustError && (
              <p className="text-sm text-[#A83232] bg-[#FBECEC] px-3 py-2 rounded-md">
                {adjustError}
              </p>
            )}

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-[#6B645C] mb-1">
                  {t('Item', 'Artículo')}
                </label>
                <select
                  value={adjustItemId}
                  onChange={(e) => {
                    const next = activeItems.find((i) => i.id === e.target.value);
                    setAdjustItemId(e.target.value);
                    if (next) setAdjustUnit(next.packageUnit);
                  }}
                  className="w-full h-10 px-3 text-sm bg-white border border-[#E6E2DB] rounded-md text-[#1F1B18]"
                >
                  {activeItems.map((i) => (
                    <option key={i.id} value={i.id}>
                      {i.name} (saldo: {formatStockQty(balances[i.id] ?? 0, i.packageUnit)})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#6B645C] mb-1">
                  {t('Tipo', 'Tipo')}
                </label>
                <select
                  value={adjustKind}
                  onChange={(e) =>
                    setAdjustKind(e.target.value as 'perda' | 'ajuste_down' | 'ajuste_up')
                  }
                  className="w-full h-10 px-3 text-sm bg-white border border-[#E6E2DB] rounded-md text-[#1F1B18]"
                >
                  <option value="perda">
                    {t('Perda (reduz o saldo)', 'Merma / pérdida (reduce el saldo)')}
                  </option>
                  <option value="ajuste_down">
                    {t('Ajuste para baixo (reduz o saldo)', 'Ajuste a la baja (reduce el saldo)')}
                  </option>
                  <option value="ajuste_up">
                    {t('Ajuste para cima (aumenta o saldo)', 'Ajuste al alza (aumenta el saldo)')}
                  </option>
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#6B645C] mb-1">
                    {t('Quantidade', 'Cantidad')}
                  </label>
                  <input
                    type="number"
                    min="0.001"
                    step="any"
                    value={adjustQty}
                    onChange={(e) => setAdjustQty(e.target.value)}
                    placeholder={t('Ex.: 200', 'Ej.: 200')}
                    className="w-full h-10 px-3 text-sm font-mono tabular-nums bg-white border border-[#E6E2DB] rounded-md text-[#1F1B18]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#6B645C] mb-1">
                    {t('Unidade', 'Unidad')}
                  </label>
                  <select
                    value={adjustUnit}
                    onChange={(e) => setAdjustUnit(e.target.value as Unit)}
                    className="w-full h-10 px-3 text-sm bg-white border border-[#E6E2DB] rounded-md text-[#1F1B18]"
                  >
                    {(selectedAdjustItem
                      ? getCompatibleUnits(selectedAdjustItem.packageUnit)
                      : ['un']
                    ).map((u) => (
                      <option key={u} value={u}>
                        {u}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#6B645C] mb-1">
                  {t('Motivo', 'Motivo')}
                </label>
                <input
                  type="text"
                  value={adjustNotes}
                  onChange={(e) => setAdjustNotes(e.target.value)}
                  placeholder={t(
                    'Ex.: Embalagem danificada, contagem física',
                    'Ej.: Embalaje dañado, conteo físico'
                  )}
                  className="w-full h-10 px-3 text-sm bg-white border border-[#E6E2DB] rounded-md text-[#1F1B18]"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#E6E2DB]">
              <button
                type="button"
                onClick={() => setAdjustOpen(false)}
                className="px-4 py-2 text-sm font-medium text-[#6B645C] hover:text-[#1F1B18] cursor-pointer"
              >
                {t('Cancelar', 'Cancelar')}
              </button>
              <button
                type="submit"
                disabled={adjustSaving}
                className="px-4 py-2 text-sm font-medium text-white bg-[#5C2A35] hover:bg-[#471F28] disabled:opacity-60 rounded-md cursor-pointer"
              >
                {adjustSaving
                  ? t('Salvando...', 'Guardando...')
                  : t('Confirmar registro', 'Confirmar registro')}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
