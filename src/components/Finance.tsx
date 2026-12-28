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

function currentMonthKey(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

function shiftMonth(monthKey: string, delta: number): string {
  const [y, m] = monthKey.split('-').map(Number);
  const dt = new Date(y, m - 1 + delta, 1);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
}

function formatMonthLabel(monthKey: string): string {
  const [y, m] = monthKey.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString('pt-BR', {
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
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'pt-BR'));
  }, [entries]);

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
      setFormError('Informe a descrição do lançamento.');
      return;
    }
    const parsed = parseLocaleNumber(amount);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      setFormError('Informe um valor maior que zero.');
      return;
    }
    if (!date) {
      setFormError('Informe a data do lançamento.');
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
      setFormError(res.error || 'Não foi possível salvar o lançamento.');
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
            Financeiro
          </h1>
          <p className="mt-1 text-sm text-[#6B645C]">
            Receitas, despesas, saldo do mês e contas a pagar ou receber em aberto.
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
            <span>Atualizar</span>
          </button>
          <button
            type="button"
            onClick={() => openNew('despesa')}
            disabled={!tablesReady}
            className="px-3.5 py-2 text-sm font-medium text-[#1F1B18] bg-white border border-[#E6E2DB] hover:bg-[#F3F0EB] disabled:opacity-50 rounded-md cursor-pointer"
          >
            + Despesa
          </button>
          <button
            type="button"
            onClick={() => openNew('receita')}
            disabled={!tablesReady}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-[#5C2A35] hover:bg-[#471F28] disabled:opacity-50 rounded-md cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Nova receita</span>
          </button>
        </div>
      </div>

      {!tablesReady && (
        <div className="px-4 py-3 bg-[#FBF4E7] border border-[#E6D0A7] rounded-md text-sm text-[#7A5318]">
          As tabelas dos novos módulos ainda não foram criadas no Supabase. Execute{' '}
          <code className="font-mono text-xs">supabase/modulos.sql</code> no SQL Editor.
        </div>
      )}

      {/* Month selector */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setMonthKey(shiftMonth(monthKey, -1))}
            aria-label="Mês anterior"
            className="p-2 bg-white border border-[#E6E2DB] hover:bg-[#F3F0EB] rounded-md cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <span className="text-sm font-semibold text-[#1F1B18] min-w-[160px] text-center capitalize">
            {formatMonthLabel(monthKey)}
          </span>
          <button
            type="button"
            onClick={() => setMonthKey(shiftMonth(monthKey, 1))}
            aria-label="Próximo mês"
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
              Mês atual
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
            {openTotalCount === 1 ? 'conta em aberto no geral' : 'contas em aberto no geral'}
          </button>
        )}
      </div>

      {/* KPI Strip */}
      <section className="bg-white border border-[#E6E2DB] rounded-lg grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-[#E6E2DB]">
        <div className="p-4 sm:p-5">
          <div className="text-xs font-medium text-[#6B645C]">Receitas do mês</div>
          <div className="mt-1.5 font-mono text-2xl font-semibold text-[#1E6F4C] tabular-nums">
            {formatBRL(summary.revenueTotal)}
          </div>
          {summary.openReceivable > 0 && (
            <div className="mt-1 text-xs text-[#9A6B25] font-mono tabular-nums">
              {formatBRL(summary.openReceivable)} a receber
            </div>
          )}
        </div>

        <div className="p-4 sm:p-5">
          <div className="text-xs font-medium text-[#6B645C]">Despesas do mês</div>
          <div className="mt-1.5 font-mono text-2xl font-semibold text-[#A83232] tabular-nums">
            {formatBRL(summary.expenseTotal)}
          </div>
          {summary.openPayable > 0 && (
            <div className="mt-1 text-xs text-[#9A6B25] font-mono tabular-nums">
              {formatBRL(summary.openPayable)} a pagar
            </div>
          )}
        </div>

        <div className="p-4 sm:p-5 border-t lg:border-t-0 border-[#E6E2DB]">
          <div className="text-xs font-medium text-[#6B645C]">Saldo do mês</div>
          <div
            className={`mt-1.5 font-mono text-2xl font-semibold tabular-nums ${
              summary.balance >= 0 ? 'text-[#1F1B18]' : 'text-[#A83232]'
            }`}
          >
            {formatBRL(summary.balance)}
          </div>
          <div className="mt-1 text-xs text-[#8C847B]">Receitas − despesas</div>
        </div>

        <div className="p-4 sm:p-5 border-t lg:border-t-0 border-[#E6E2DB]">
          <div className="text-xs font-medium text-[#6B645C]">Em aberto (mês)</div>
          <div className="mt-1.5 font-mono text-2xl font-semibold text-[#9A6B25] tabular-nums">
            {formatBRL(summary.openReceivable + summary.openPayable)}
          </div>
          <div className="mt-1 text-xs text-[#8C847B]">A receber e a pagar</div>
        </div>
      </section>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="inline-flex items-center p-1 bg-[#F3F0EB] rounded-md">
          {(
            [
              { id: 'all', label: 'Todos' },
              { id: 'receita', label: 'Receitas' },
              { id: 'despesa', label: 'Despesas' },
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
              { id: 'all', label: 'Todos' },
              { id: 'paid', label: 'Pago' },
              { id: 'open', label: 'Em aberto' },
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
          aria-label="Filtrar por categoria"
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          className="h-9 px-3 text-xs bg-white border border-[#E6E2DB] rounded-md text-[#1F1B18]"
        >
          <option value="all">Todas as categorias</option>
          {categories.map((cat) => (
            <option key={cat} value={cat}>
              {cat}
            </option>
          ))}
        </select>
      </div>

      {/* Table */}
      <div className="bg-white border border-[#E6E2DB] rounded-lg overflow-hidden">
        {visibleEntries.length === 0 ? (
          <div className="py-12 px-4 text-center space-y-2">
            <Wallet className="w-7 h-7 text-[#8C847B] mx-auto" />
            <p className="text-sm font-medium text-[#1F1B18]">Nenhum lançamento neste filtro.</p>
            <p className="text-xs text-[#6B645C]">
              Adicione uma receita ou despesa acima, ou use &ldquo;Lançar receita&rdquo; nos pedidos entregues.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[680px]">
              <thead>
                <tr className="border-b border-[#E6E2DB] bg-[#FAF9F7] text-xs font-medium text-[#6B645C]">
                  <th className="py-3 px-4">Data</th>
                  <th className="py-3 px-3">Descrição</th>
                  <th className="py-3 px-3">Categoria</th>
                  <th className="py-3 px-3 text-right">Valor</th>
                  <th className="py-3 px-3">Situação</th>
                  <th className="py-3 px-4 text-right">Ações</th>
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
                      {entry.category || '—'}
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
                            ? 'Recebido'
                            : 'Pago'
                          : entry.type === 'receita'
                            ? 'A receber'
                            : 'A pagar'}
                      </button>
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openEdit(entry)}
                          aria-label={`Editar ${entry.description}`}
                          className="p-1.5 text-[#6B645C] hover:text-[#5C2A35] hover:bg-[#F6EEF0] rounded cursor-pointer"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteEntry(entry)}
                          aria-label={`Excluir ${entry.description}`}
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
                {editingId ? 'Editar lançamento' : 'Novo lançamento'}
              </h2>
              <button
                type="button"
                onClick={() => setFormOpen(false)}
                className="p-1 text-[#8C847B] hover:text-[#1F1B18] cursor-pointer"
                aria-label="Fechar"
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
                  <label className="block text-xs font-medium text-[#6B645C] mb-1">Tipo</label>
                  <select
                    value={type}
                    onChange={(e) => setType(e.target.value as FinanceEntryType)}
                    className="w-full h-10 px-3 text-sm bg-white border border-[#E6E2DB] rounded-md text-[#1F1B18]"
                  >
                    <option value="receita">Receita</option>
                    <option value="despesa">Despesa</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#6B645C] mb-1">Data *</label>
                  <input
                    type="date"
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                    className="w-full h-10 px-3 text-sm bg-white border border-[#E6E2DB] rounded-md text-[#1F1B18]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#6B645C] mb-1">Descrição *</label>
                <input
                  type="text"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Ex.: Encomenda de aniversário / Compra de farinha"
                  className="w-full h-10 px-3 text-sm bg-white border border-[#E6E2DB] rounded-md text-[#1F1B18]"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#6B645C] mb-1">Valor (R$) *</label>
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
                  <label className="block text-xs font-medium text-[#6B645C] mb-1">Categoria</label>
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
                <span>{type === 'receita' ? 'Já recebido' : 'Já pago'}</span>
              </label>

              <div>
                <label className="block text-xs font-medium text-[#6B645C] mb-1">Observações</label>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Forma de pagamento, referência..."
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
                Cancelar
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 text-sm font-medium text-white bg-[#5C2A35] hover:bg-[#471F28] disabled:opacity-60 rounded-md cursor-pointer"
              >
                {saving ? 'Salvando...' : editingId ? 'Salvar alterações' : 'Salvar lançamento'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
