import {
  ChevronLeft,
  ChevronRight,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
  Wallet,
  X,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { formatBRL, formatDateBR } from '../lib/calc';
import { useI18n, type Language } from '../lib/i18n';
import type { FinanceEntry, FinanceEntryType } from '../types';

interface FinanceProps {
  entries: FinanceEntry[];
  tablesReady: boolean;
  loading: boolean;
  onRefresh: () => Promise<void>;
  onSaveEntry: (input: {
    id?: string;
    type: FinanceEntryType;
    category: string;
    description: string;
    amount: number;
    date: string;
    paid: boolean;
    orderId: string | null;
    notes: string;
  }) => Promise<{ ok: boolean; error: string | null }>;
  onDeleteEntry: (entry: FinanceEntry) => void;
}

const DEFAULT_CATEGORIES = [
  'Vendas / Encomendas',
  'Ingredientes',
  'Embalagens',
  'Energia / Gás / Água',
  'Entrega / Frete',
  'Marketing',
  'Equipamentos',
  'Pró-labore',
  'Outros',
];

const CATEGORY_ES_MAP: Record<string, string> = {
  'Vendas / Encomendas': 'Ventas / Encargos',
  Ingredientes: 'Ingredientes',
  Embalagens: 'Embalajes',
  'Energia / Gás / Água': 'Energía / Gas / Agua',
  'Entrega / Frete': 'Envío / Flete',
  Marketing: 'Marketing',
  Equipamentos: 'Equipos',
  'Pró-labore': 'Sueldo propio',
  Outros: 'Otros',
};

function translateFinanceCategory(cat: string, lang: Language): string {
  if (lang === 'pt') return cat;
  return CATEGORY_ES_MAP[cat] ?? cat;
}

function currentMonthKey(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

function shiftMonth(monthKey: string, delta: number): string {
  const [y, m] = monthKey.split('-').map(Number);
  const dt = new Date(y, m - 1 + delta, 1);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
}

function formatMonthLabel(monthKey: string, lang: Language): string {
  const [y, m] = monthKey.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString(lang === 'es' ? 'es' : 'pt-BR', {
    month: 'long',
    year: 'numeric',
  });
}

function todayIsoDate(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
    now.getDate()
  ).padStart(2, '0')}`;
}

function parseLocaleNumber(raw: string): number {
  const num = Number(raw.trim().replace(',', '.'));
  return Number.isFinite(num) ? num : NaN;
}

export function Finance({
  entries,
  tablesReady,
  loading,
  onRefresh,
  onSaveEntry,
  onDeleteEntry,
}: FinanceProps) {
  const { t, lang } = useI18n();
  const [monthKey, setMonthKey] = useState<string>(currentMonthKey());
  const [typeFilter, setTypeFilter] = useState<'all' | FinanceEntryType>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [paidFilter, setPaidFilter] = useState<'all' | 'paid' | 'open'>('all');

  // Modal state
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [type, setType] = useState<FinanceEntryType>('receita');
  const [category, setCategory] = useState(DEFAULT_CATEGORIES[0]);
  const [description, setDescription] = useState('');
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(todayIsoDate());
  const [paid, setPaid] = useState(true);
  const [orderId, setOrderId] = useState<string | null>(null);
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const monthEntries = useMemo(
    () => entries.filter((e) => (e.date || '').startsWith(monthKey)),
    [entries, monthKey]
  );

  const categories = useMemo(() => {
    const set = new Set<string>(DEFAULT_CATEGORIES);
    for (const e of entries) {
      if (e.category.trim()) set.add(e.category.trim());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, lang === 'es' ? 'es' : 'pt-BR'));
  }, [entries, lang]);

  const visibleEntries = useMemo(
    () =>
      monthEntries
        .filter((e) => {
          if (typeFilter !== 'all' && e.type !== typeFilter) return false;
          if (categoryFilter !== 'all' && e.category !== categoryFilter) return false;
          if (paidFilter === 'paid' && !e.paid) return false;
          if (paidFilter === 'open' && e.paid) return false;
          return true;
        })
        .sort((a, b) => b.date.localeCompare(a.date)),
    [monthEntries, typeFilter, categoryFilter, paidFilter]
  );

  const summary = useMemo(() => {
    let revenueTotal = 0;
    let expenseTotal = 0;
    let openReceivable = 0;
    let openPayable = 0;

    for (const e of monthEntries) {
      if (e.type === 'receita') {
        revenueTotal += e.amount;
        if (!e.paid) openReceivable += e.amount;
      } else {
        expenseTotal += e.amount;
        if (!e.paid) openPayable += e.amount;
      }
    }

    return {
      revenueTotal,
      expenseTotal,
      balance: revenueTotal - expenseTotal,
      openReceivable,
      openPayable,
    };
  }, [monthEntries]);

  const openTotalCount = useMemo(() => entries.filter((e) => !e.paid).length, [entries]);

  const openNew = (defaultType: FinanceEntryType = 'receita') => {
    setEditingId(null);
    setType(defaultType);
    setCategory(defaultType === 'receita' ? 'Vendas / Encomendas' : 'Ingredientes');
    setDescription('');
    setAmount('');
    setDate(todayIsoDate());
    setPaid(true);
    setOrderId(null);
    setNotes('');
    setFormError(null);
    setFormOpen(true);
  };

  const openEdit = (e: FinanceEntry) => {
    setEditingId(e.id);
    setType(e.type);
    setCategory(e.category || DEFAULT_CATEGORIES[0]);
    setDescription(e.description);
    setAmount(e.amount.toFixed(2));
    setDate(e.date);
    setPaid(e.paid);
    setOrderId(e.orderId);
    setNotes(e.notes);
    setFormError(null);
    setFormOpen(true);
  };

  const handleSubmit = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (saving) return;
    if (!description.trim()) {
      setFormError(t('Informe a descrição do lançamento.', 'Ingresa la descripción del movimiento.'));
      return;
    }
    const parsed = parseLocaleNumber(amount);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      setFormError(t('Informe um valor maior que zero.', 'Ingresa un importe mayor que cero.'));
      return;
    }
    if (!date) {
      setFormError(t('Informe a data do lançamento.', 'Ingresa la fecha del movimiento.'));
      return;
    }

    setFormError(null);
    setSaving(true);
    const res = await onSaveEntry({
      id: editingId ?? undefined,
      type,
      category,
      description,
      amount: parsed,
      date,
      paid,
      orderId,
      notes,
    });
    setSaving(false);

    if (!res.ok) {
      setFormError(res.error || t('Não foi possível salvar o lançamento.', 'No se pudo guardar el movimiento.'));
      return;
    }
    setFormOpen(false);
  };

  const togglePaid = async (entry: FinanceEntry) => {
    await onSaveEntry({
      id: entry.id,
      type: entry.type,
      category: entry.category,
      description: entry.description,
      amount: entry.amount,
      date: entry.date,
      paid: !entry.paid,
      orderId: entry.orderId,
      notes: entry.notes,
    });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-semibold tracking-tight text-[#1F1B18]">
            {t('Financeiro', 'Finanzas')}
          </h1>
          <p className="mt-1 text-sm text-[#6B645C]">
            {t(
              'Receitas, despesas, saldo do mês e contas a pagar ou receber em aberto.',
              'Ingresos, gastos, saldo del mes y cuentas pendientes por pagar o cobrar.'
            )}
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => void onRefresh()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-sm font-medium text-[#1F1B18] bg-white border border-[#E6E2DB] hover:bg-[#F3F0EB] rounded-md transition-colors disabled:opacity-60 cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            <span>{t('Atualizar', 'Actualizar')}</span>
          </button>
          <button
            type="button"
            onClick={() => openNew('despesa')}
            disabled={!tablesReady}
            className="px-3.5 py-2 text-sm font-medium text-[#1F1B18] bg-white border border-[#E6E2DB] hover:bg-[#F3F0EB] disabled:opacity-50 rounded-md cursor-pointer"
          >
            {t('+ Despesa', '+ Gasto')}
          </button>
          <button
            type="button"
            onClick={() => openNew('receita')}
            disabled={!tablesReady}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-[#5C2A35] hover:bg-[#471F28] disabled:opacity-50 rounded-md cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>{t('Nova receita', 'Nuevo ingreso')}</span>
          </button>
        </div>
      </div>

      {!tablesReady && (
        <div className="px-4 py-3 bg-[#FBF4E7] border border-[#E6D0A7] rounded-md text-sm text-[#7A5318]">
          {t(
            'As tabelas dos novos módulos ainda não foram criadas no Supabase. Execute ',
            'Las tablas de los nuevos módulos aún no se crearon en Supabase. Ejecuta '
          )}
          <code className="font-mono text-xs">supabase/modulos.sql</code>
          {t(' no SQL Editor.', ' en el SQL Editor.')}
        </div>
      )}

      {/* Month selector */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setMonthKey(shiftMonth(monthKey, -1))}
            aria-label={t('Mês anterior', 'Mes anterior')}
            className="p-2 bg-white border border-[#E6E2DB] hover:bg-[#F3F0EB] rounded-md cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <span className="text-sm font-semibold text-[#1F1B18] min-w-[160px] text-center capitalize">
            {formatMonthLabel(monthKey, lang)}
          </span>
          <button
            type="button"
            onClick={() => setMonthKey(shiftMonth(monthKey, 1))}
            aria-label={t('Próximo mês', 'Próximo mes')}
            className="p-2 bg-white border border-[#E6E2DB] hover:bg-[#F3F0EB] rounded-md cursor-pointer"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
          {monthKey !== currentMonthKey() && (
            <button
              type="button"
              onClick={() => setMonthKey(currentMonthKey())}
              className="px-3 py-1.5 text-xs font-medium text-[#5C2A35] hover:underline cursor-pointer"
            >
              {t('Mês atual', 'Mes actual')}
            </button>
          )}
        </div>

        {openTotalCount > 0 && (
          <button
            type="button"
            onClick={() => setPaidFilter(paidFilter === 'open' ? 'all' : 'open')}
            className="text-xs font-medium text-[#9A6B25] hover:underline cursor-pointer"
          >
            {openTotalCount}{' '}
            {openTotalCount === 1
              ? t('conta em aberto no geral', 'cuenta pendiente en total')
              : t('contas em aberto no geral', 'cuentas pendientes en total')}
          </button>
        )}
      </div>

      {/* KPI Strip */}
      <section className="bg-white border border-[#E6E2DB] rounded-lg grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-[#E6E2DB]">
        <div className="p-4 sm:p-5">
          <div className="text-xs font-medium text-[#6B645C]">
            {t('Receitas do mês', 'Ingresos del mes')}
          </div>
          <div className="mt-1.5 font-mono text-2xl font-semibold text-[#1E6F4C] tabular-nums">
            {formatBRL(summary.revenueTotal)}
          </div>
          {summary.openReceivable > 0 && (
            <div className="mt-1 text-xs text-[#9A6B25] font-mono tabular-nums">
              {formatBRL(summary.openReceivable)} {t('a receber', 'por cobrar')}
            </div>
          )}
        </div>

        <div className="p-4 sm:p-5">
          <div className="text-xs font-medium text-[#6B645C]">
            {t('Despesas do mês', 'Gastos del mes')}
          </div>
          <div className="mt-1.5 font-mono text-2xl font-semibold text-[#A83232] tabular-nums">
            {formatBRL(summary.expenseTotal)}
          </div>
          {summary.openPayable > 0 && (
            <div className="mt-1 text-xs text-[#9A6B25] font-mono tabular-nums">
              {formatBRL(summary.openPayable)} {t('a pagar', 'por pagar')}
            </div>
          )}
        </div>

        <div className="p-4 sm:p-5 border-t lg:border-t-0 border-[#E6E2DB]">
          <div className="text-xs font-medium text-[#6B645C]">
            {t('Saldo do mês', 'Saldo del mes')}
          </div>
          <div
            className={`mt-1.5 font-mono text-2xl font-semibold tabular-nums ${
              summary.balance >= 0 ? 'text-[#1F1B18]' : 'text-[#A83232]'
            }`}
          >
            {formatBRL(summary.balance)}
          </div>
          <div className="mt-1 text-xs text-[#8C847B]">
            {t('Receitas − despesas', 'Ingresos − gastos')}
          </div>
        </div>

        <div className="p-4 sm:p-5 border-t lg:border-t-0 border-[#E6E2DB]">
          <div className="text-xs font-medium text-[#6B645C]">
            {t('Em aberto (mês)', 'Pendiente (mes)')}
          </div>
          <div className="mt-1.5 font-mono text-2xl font-semibold text-[#9A6B25] tabular-nums">
            {formatBRL(summary.openReceivable + summary.openPayable)}
          </div>
          <div className="mt-1 text-xs text-[#8C847B]">
            {t('A receber e a pagar', 'Por cobrar y por pagar')}
          </div>
        </div>
      </section>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="inline-flex items-center p-1 bg-[#F3F0EB] rounded-md">
          {(
            [
              { id: 'all', label: t('Todos', 'Todos') },
              { id: 'receita', label: t('Receitas', 'Ingresos') },
              { id: 'despesa', label: t('Despesas', 'Gastos') },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setTypeFilter(tab.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-sm cursor-pointer ${
                typeFilter === tab.id
                  ? 'bg-white text-[#1F1B18] shadow-xs'
                  : 'text-[#6B645C] hover:text-[#1F1B18]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="inline-flex items-center p-1 bg-[#F3F0EB] rounded-md">
          {(
            [
              { id: 'all', label: t('Todos', 'Todos') },
              { id: 'paid', label: t('Pago', 'Pagado') },
              { id: 'open', label: t('Em aberto', 'Pendiente') },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setPaidFilter(tab.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-sm cursor-pointer ${
                paidFilter === tab.id
                  ? 'bg-white text-[#1F1B18] shadow-xs'
                  : 'text-[#6B645C] hover:text-[#1F1B18]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <select
          aria-label={t('Filtrar por categoria', 'Filtrar por categoría')}
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          className="h-9 px-3 text-xs bg-white border border-[#E6E2DB] rounded-md text-[#1F1B18]"
        >
          <option value="all">{t('Todas as categorias', 'Todas las categorías')}</option>
          {categories.map((cat) => (
            <option key={cat} value={cat}>
              {translateFinanceCategory(cat, lang)}
            </option>
          ))}
        </select>
      </div>

      {/* Table */}
      <div className="bg-white border border-[#E6E2DB] rounded-lg overflow-hidden">
        {visibleEntries.length === 0 ? (
          <div className="py-12 px-4 text-center space-y-2">
            <Wallet className="w-7 h-7 text-[#8C847B] mx-auto" />
            <p className="text-sm font-medium text-[#1F1B18]">
              {t('Nenhum lançamento neste filtro.', 'No hay movimientos para este filtro.')}
            </p>
            <p className="text-xs text-[#6B645C]">
              {t(
                'Adicione uma receita ou despesa acima, ou use “Lançar receita” nos pedidos entregues.',
                'Agrega un ingreso o gasto arriba, o usa “Registrar ingreso” en los pedidos entregados.'
              )}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[680px]">
              <thead>
                <tr className="border-b border-[#E6E2DB] bg-[#FAF9F7] text-xs font-medium text-[#6B645C]">
                  <th className="py-3 px-4">{t('Data', 'Fecha')}</th>
                  <th className="py-3 px-3">{t('Descrição', 'Descripción')}</th>
                  <th className="py-3 px-3">{t('Categoria', 'Categoría')}</th>
                  <th className="py-3 px-3 text-right">{t('Valor', 'Importe')}</th>
                  <th className="py-3 px-3">{t('Situação', 'Estado')}</th>
                  <th className="py-3 px-4 text-right">{t('Ações', 'Acciones')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E6E2DB] text-sm">
                {visibleEntries.map((entry) => (
                  <tr key={entry.id} className="hover:bg-[#FAF9F7] transition-colors">
                    <td className="py-3 px-4 font-mono text-xs text-[#6B645C] whitespace-nowrap">
                      {formatDateBR(entry.date)}
                    </td>
                    <td className="py-3 px-3">
                      <div className="font-medium text-[#1F1B18]">{entry.description}</div>
                      {entry.notes && (
                        <div className="text-xs text-[#8C847B] truncate max-w-xs">
                          {entry.notes}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-3 text-xs text-[#6B645C]">
                      {entry.category ? translateFinanceCategory(entry.category, lang) : '—'}
                    </td>
                    <td
                      className={`py-3 px-3 text-right font-mono tabular-nums font-semibold whitespace-nowrap ${
                        entry.type === 'receita' ? 'text-[#1E6F4C]' : 'text-[#A83232]'
                      }`}
                    >
                      {entry.type === 'receita' ? '+' : '−'}
                      {formatBRL(entry.amount)}
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => void togglePaid(entry)}
                        className={`text-xs font-medium hover:underline cursor-pointer ${
                          entry.paid ? 'text-[#1E6F4C]' : 'text-[#9A6B25]'
                        }`}
                      >
                        {entry.paid
                          ? entry.type === 'receita'
                            ? t('Recebido', 'Cobrado')
                            : t('Pago', 'Pagado')
                          : entry.type === 'receita'
                            ? t('A receber', 'Por cobrar')
                            : t('A pagar', 'Por pagar')}
                      </button>
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openEdit(entry)}
                          aria-label={t(`Editar ${entry.description}`, `Editar ${entry.description}`)}
                          className="p-1.5 text-[#6B645C] hover:text-[#5C2A35] hover:bg-[#F6EEF0] rounded cursor-pointer"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteEntry(entry)}
                          aria-label={t(`Excluir ${entry.description}`, `Eliminar ${entry.description}`)}
                          className="p-1.5 text-[#6B645C] hover:text-[#A83232] hover:bg-[#FBECEC] rounded cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Create / Edit modal */}
      {formOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#1F1B18]/40 backdrop-blur-[1px]"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={(e) => void handleSubmit(e)}
            className="w-full max-w-lg bg-white border border-[#E6E2DB] rounded-lg p-6 shadow-xl space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <h2 className="font-display text-xl font-semibold text-[#1F1B18]">
                {editingId
                  ? t('Editar lançamento', 'Editar movimiento')
                  : t('Novo lançamento', 'Nuevo movimiento')}
              </h2>
              <button
                type="button"
                onClick={() => setFormOpen(false)}
                className="p-1 text-[#8C847B] hover:text-[#1F1B18] cursor-pointer"
                aria-label={t('Fechar', 'Cerrar')}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {formError && (
              <p className="text-sm text-[#A83232] bg-[#FBECEC] px-3 py-2 rounded-md">
                {formError}
              </p>
            )}

            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#6B645C] mb-1">
                    {t('Tipo', 'Tipo')}
                  </label>
                  <select
                    value={type}
                    onChange={(e) => setType(e.target.value as FinanceEntryType)}
                    className="w-full h-10 px-3 text-sm bg-white border border-[#E6E2DB] rounded-md text-[#1F1B18]"
                  >
                    <option value="receita">{t('Receita', 'Ingreso')}</option>
                    <option value="despesa">{t('Despesa', 'Gasto')}</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#6B645C] mb-1">
                    {t('Data *', 'Fecha *')}
                  </label>
                  <input
                    type="date"
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                    className="w-full h-10 px-3 text-sm bg-white border border-[#E6E2DB] rounded-md text-[#1F1B18]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#6B645C] mb-1">
                  {t('Descrição *', 'Descripción *')}
                </label>
                <input
                  type="text"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder={t(
                    'Ex.: Encomenda de aniversário / Compra de farinha',
                    'Ej.: Encargo de cumpleaños / Compra de harina'
                  )}
                  className="w-full h-10 px-3 text-sm bg-white border border-[#E6E2DB] rounded-md text-[#1F1B18]"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#6B645C] mb-1">
                    {t('Valor (R$) *', 'Importe (R$) *')}
                  </label>
                  <input
                    type="number"
                    min="0.01"
                    step="0.01"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    placeholder="0,00"
                    className="w-full h-10 px-3 text-sm font-mono tabular-nums bg-white border border-[#E6E2DB] rounded-md text-[#1F1B18]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#6B645C] mb-1">
                    {t('Categoria', 'Categoría')}
                  </label>
                  <input
                    type="text"
                    list="finance-categories"
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    className="w-full h-10 px-3 text-sm bg-white border border-[#E6E2DB] rounded-md text-[#1F1B18]"
                  />
                  <datalist id="finance-categories">
                    {categories.map((cat) => (
                      <option key={cat} value={cat} />
                    ))}
                  </datalist>
                </div>
              </div>

              <label className="inline-flex items-center gap-2 text-sm text-[#1F1B18] cursor-pointer">
                <input
                  type="checkbox"
                  checked={paid}
                  onChange={(e) => setPaid(e.target.checked)}
                  className="w-4 h-4 rounded accent-[#5C2A35]"
                />
                <span>
                  {type === 'receita' ? t('Já recebido', 'Ya cobrado') : t('Já pago', 'Ya pagado')}
                </span>
              </label>

              <div>
                <label className="block text-xs font-medium text-[#6B645C] mb-1">
                  {t('Observações', 'Observaciones')}
                </label>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder={t('Forma de pagamento, referência...', 'Forma de pago, referencia...')}
                  className="w-full h-10 px-3 text-sm bg-white border border-[#E6E2DB] rounded-md text-[#1F1B18]"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#E6E2DB]">
              <button
                type="button"
                onClick={() => setFormOpen(false)}
                className="px-4 py-2 text-sm font-medium text-[#6B645C] hover:text-[#1F1B18] cursor-pointer"
              >
                {t('Cancelar', 'Cancelar')}
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 text-sm font-medium text-white bg-[#5C2A35] hover:bg-[#471F28] disabled:opacity-60 rounded-md cursor-pointer"
              >
                {saving
                  ? t('Salvando...', 'Guardando...')
                  : editingId
                    ? t('Salvar alterações', 'Guardar cambios')
                    : t('Salvar lançamento', 'Guardar movimiento')}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
