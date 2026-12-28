import {
  AlertTriangle,
  MessageCircle,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { formatBRL, formatDateBR, formatQty } from '../lib/calc';
import { fetchOrders } from '../lib/supabaseClient';
import { normalizePhoneDigits, phonesMatch } from '../lib/supabaseModules';
import type { Customer, OrderRecord, SupabaseConfig } from '../types';

interface CustomersProps {
  supabaseConfig: SupabaseConfig;
  customers: Customer[];
  tablesReady: boolean;
  loading: boolean;
  onRefresh: () => Promise<void>;
  onSaveCustomer: (input: {
    id?: string;
    name: string;
    phone: string;
    address: string;
    notes: string;
  }) => Promise<{ ok: boolean; error: string | null }>;
  onDeleteCustomer: (customer: Customer) => void;
}

export function Customers({
  supabaseConfig,
  customers,
  tablesReady,
  loading,
  onRefresh,
  onSaveCustomer,
  onDeleteCustomer,
}: CustomersProps) {
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [ordersLoading, setOrdersLoading] = useState(false);

  // Modal create/edit state
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setOrdersLoading(true);
    void (async () => {
      const res = await fetchOrders(supabaseConfig);
      if (!cancelled) {
        if (!res.error) setOrders(res.orders);
        setOrdersLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [supabaseConfig]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const qDigits = normalizePhoneDigits(q);
    return customers
      .filter((c) => {
        if (!q) return true;
        if (c.name.toLowerCase().includes(q)) return true;
        if (c.notes.toLowerCase().includes(q)) return true;
        if (c.address.toLowerCase().includes(q)) return true;
        if (qDigits && normalizePhoneDigits(c.phone).includes(qDigits)) return true;
        return false;
      })
      .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  }, [customers, search]);

  const statsByCustomer = useMemo(() => {
    const map = new Map<
      string,
      { orders: OrderRecord[]; totalSpent: number; lastOrderDate: string | null }
    >();
    for (const c of customers) {
      const matched = c.phone
        ? orders
            .filter((o) => phonesMatch(o.customerPhone, c.phone))
            .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''))
        : [];
      const active = matched.filter((o) => o.status !== 'cancelado');
      const totalSpent = active.reduce((acc, o) => acc + o.total, 0);
      const lastOrderDate = matched[0]?.createdAt ?? null;
      map.set(c.id, { orders: matched, totalSpent, lastOrderDate });
    }
    return map;
  }, [customers, orders]);

  const selectedCustomer = useMemo(
    () => customers.find((c) => c.id === selectedId) ?? null,
    [customers, selectedId]
  );

  const selectedStats = selectedCustomer
    ? statsByCustomer.get(selectedCustomer.id) ?? {
        orders: [],
        totalSpent: 0,
        lastOrderDate: null,
      }
    : null;

  const openNew = () => {
    setEditingId(null);
    setName('');
    setPhone('');
    setAddress('');
    setNotes('');
    setFormError(null);
    setFormOpen(true);
  };

  const openEdit = (c: Customer) => {
    setEditingId(c.id);
    setName(c.name);
    setPhone(c.phone);
    setAddress(c.address);
    setNotes(c.notes);
    setFormError(null);
    setFormOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    if (!name.trim()) {
      setFormError('Informe o nome do cliente.');
      return;
    }
    setFormError(null);
    setSaving(true);
    const res = await onSaveCustomer({
      id: editingId ?? undefined,
      name,
      phone,
      address,
      notes,
    });
    setSaving(false);
    if (!res.ok) {
      setFormError(res.error || 'Não foi possível salvar o cliente.');
      return;
    }
    setFormOpen(false);
  };

  const waUrl = (c: Customer) => {
    const digits = normalizePhoneDigits(c.phone);
    if (!digits) return null;
    return `https://wa.me/${digits}?text=${encodeURIComponent(`Olá ${c.name}!`)}`;
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-semibold tracking-tight text-[#1F1B18]">
            Clientes
          </h1>
          <p className="mt-1 text-sm text-[#6B645C]">
            Cadastro de clientes com histórico automático dos pedidos vinculados pelo telefone.
          </p>
        </div>

        <div className="flex items-center gap-2">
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
            onClick={openNew}
            disabled={!tablesReady}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-[#5C2A35] hover:bg-[#471F28] disabled:opacity-50 rounded-md transition-colors whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Novo cliente</span>
          </button>
        </div>
      </div>

      {!tablesReady && (
        <div className="px-4 py-3 bg-[#FBF4E7] border border-[#E6D0A7] rounded-md text-sm text-[#7A5318]">
          As tabelas dos novos módulos ainda não foram criadas no Supabase. Execute{' '}
          <code className="font-mono text-xs">supabase/modulos.sql</code> no SQL Editor.
        </div>
      )}

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="text-xs text-[#6B645C]">
          {customers.length} {customers.length === 1 ? 'cliente cadastrado' : 'clientes cadastrados'}
        </div>
        <div className="relative w-full sm:w-80">
          <Search className="w-4 h-4 text-[#8C847B] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por nome, telefone ou endereço..."
            className="w-full h-10 pl-9 pr-3 text-sm bg-white border border-[#E6E2DB] rounded-md text-[#1F1B18] placeholder:text-[#8C847B]"
          />
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Customer list */}
        <div className={`${selectedCustomer ? 'lg:col-span-7' : 'lg:col-span-12'} bg-white border border-[#E6E2DB] rounded-lg overflow-hidden`}>
          {filtered.length === 0 ? (
            <div className="py-14 px-4 text-center space-y-2">
              <Users className="w-7 h-7 text-[#8C847B] mx-auto" />
              <p className="text-sm font-medium text-[#1F1B18]">Nenhum cliente encontrado.</p>
              <p className="text-xs text-[#6B645C]">
                {customers.length === 0
                  ? 'Clique em "Novo cliente" para cadastrar o primeiro contato.'
                  : 'Tente ajustar o termo de busca.'}
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#E6E2DB] bg-[#FAF9F7] text-xs font-medium text-[#6B645C]">
                    <th className="py-3 px-4">Cliente</th>
                    <th className="py-3 px-3">Telefone</th>
                    <th className="py-3 px-3 text-right">Total gasto</th>
                    <th className="py-3 px-3 text-right">Último pedido</th>
                    <th className="py-3 px-4 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E6E2DB] text-sm">
                  {filtered.map((c) => {
                    const st = statsByCustomer.get(c.id);
                    const isSelected = selectedId === c.id;
                    return (
                      <tr
                        key={c.id}
                        className={`transition-colors ${
                          isSelected ? 'bg-[#F6EEF0]/60' : 'hover:bg-[#FAF9F7]'
                        }`}
                      >
                        <td className="py-3 px-4">
                          <button
                            type="button"
                            onClick={() => setSelectedId(isSelected ? null : c.id)}
                            className="font-medium text-[#1F1B18] hover:text-[#5C2A35] text-left cursor-pointer"
                          >
                            {c.name}
                          </button>
                          {c.address && (
                            <div className="text-xs text-[#8C847B] truncate max-w-[240px]">
                              {c.address}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-3 font-mono text-xs text-[#6B645C] whitespace-nowrap">
                          {c.phone || '—'}
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums font-medium text-[#1F1B18] whitespace-nowrap">
                          {st && st.orders.length > 0 ? formatBRL(st.totalSpent) : '—'}
                        </td>
                        <td className="py-3 px-3 text-right font-mono text-xs text-[#6B645C] whitespace-nowrap">
                          {st?.lastOrderDate ? formatDateBR(st.lastOrderDate) : '—'}
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => setSelectedId(isSelected ? null : c.id)}
                              className="px-2 py-1 text-xs font-medium text-[#5C2A35] hover:bg-[#F6EEF0] rounded cursor-pointer"
                            >
                              Histórico
                            </button>
                            <button
                              type="button"
                              onClick={() => openEdit(c)}
                              aria-label={`Editar ${c.name}`}
                              className="p-1.5 text-[#6B645C] hover:text-[#5C2A35] hover:bg-[#F6EEF0] rounded cursor-pointer"
                            >
                              <Pencil className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onDeleteCustomer(c)}
                              aria-label={`Excluir ${c.name}`}
                              className="p-1.5 text-[#6B645C] hover:text-[#A83232] hover:bg-[#FBECEC] rounded cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Selected customer detail + order history */}
        {selectedCustomer && selectedStats && (
          <aside className="lg:col-span-5 bg-white border border-[#E6E2DB] rounded-lg p-5 space-y-4">
            <div className="flex items-start justify-between gap-3 pb-3 border-b border-[#E6E2DB]">
              <div>
                <h2 className="font-display text-xl font-semibold text-[#1F1B18]">
                  {selectedCustomer.name}
                </h2>
                <p className="text-xs font-mono text-[#6B645C] mt-0.5">
                  {selectedCustomer.phone || 'Sem telefone cadastrado'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedId(null)}
                className="p-1 text-[#8C847B] hover:text-[#1F1B18] cursor-pointer"
                aria-label="Fechar detalhes"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {(selectedCustomer.address || selectedCustomer.notes) && (
              <div className="space-y-2 text-xs text-[#6B645C]">
                {selectedCustomer.address && (
                  <div>
                    <strong className="text-[#1F1B18]">Endereço:</strong> {selectedCustomer.address}
                  </div>
                )}
                {selectedCustomer.notes && (
                  <div>
                    <strong className="text-[#1F1B18]">Observações:</strong> {selectedCustomer.notes}
                  </div>
                )}
              </div>
            )}

            <div className="flex items-center gap-2">
              {waUrl(selectedCustomer) && (
                <a
                  href={waUrl(selectedCustomer)!}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#1E6F4C] bg-[#EAF4EF] hover:bg-[#D7EBDF] rounded-md transition-colors"
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                  <span>WhatsApp</span>
                </a>
              )}
              <button
                type="button"
                onClick={() => openEdit(selectedCustomer)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#1F1B18] bg-[#F3F0EB] hover:bg-[#E6E2DB] rounded-md transition-colors cursor-pointer"
              >
                <Pencil className="w-3.5 h-3.5" />
                <span>Editar</span>
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3 pt-3 border-t border-[#E6E2DB]">
              <div>
                <div className="text-[11px] font-medium text-[#6B645C]">Total gasto</div>
                <div className="font-mono text-lg font-semibold text-[#1E6F4C] tabular-nums">
                  {formatBRL(selectedStats.totalSpent)}
                </div>
              </div>
              <div>
                <div className="text-[11px] font-medium text-[#6B645C]">Último pedido</div>
                <div className="font-mono text-sm font-medium text-[#1F1B18] tabular-nums mt-0.5">
                  {selectedStats.lastOrderDate ? formatDateBR(selectedStats.lastOrderDate) : '—'}
                </div>
              </div>
            </div>

            <div className="pt-3 border-t border-[#E6E2DB] space-y-2">
              <div className="text-xs font-medium text-[#6B645C]">
                Histórico de pedidos ({selectedStats.orders.length})
              </div>
              {ordersLoading ? (
                <p className="text-xs text-[#8C847B]">Carregando pedidos...</p>
              ) : !selectedCustomer.phone ? (
                <p className="text-xs text-[#8C847B]">
                  Cadastre o telefone deste cliente para vincular automaticamente seus pedidos.
                </p>
              ) : selectedStats.orders.length === 0 ? (
                <p className="text-xs text-[#8C847B]">
                  Nenhum pedido encontrado com este telefone.
                </p>
              ) : (
                <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                  {selectedStats.orders.map((o) => (
                    <div
                      key={String(o.id)}
                      className="p-3 bg-[#FAF9F7] border border-[#E6E2DB] rounded-md text-xs space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono font-medium text-[#1F1B18]">
                          #{String(o.id)} · {formatDateBR(o.createdAt)}
                        </span>
                        <span className="font-mono font-semibold text-[#1F1B18] tabular-nums">
                          {formatBRL(o.total)}
                        </span>
                      </div>
                      <div className="text-[#6B645C]">
                        Status: <span className="font-medium">{o.status}</span>
                      </div>
                      {o.items.length > 0 && (
                        <div className="text-[#8C847B]">
                          {o.items.map((it) => `${formatQty(it.qty)}× ${it.name}`).join(', ')}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </aside>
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
                {editingId ? 'Editar cliente' : 'Novo cliente'}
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
              <div className="flex items-start gap-2 text-sm text-[#A83232] bg-[#FBECEC] px-3 py-2 rounded-md">
                <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
                <span>{formError}</span>
              </div>
            )}

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-[#6B645C] mb-1">Nome *</label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Ex.: Maria Oliveira"
                  className="w-full h-10 px-3 text-sm bg-white border border-[#E6E2DB] rounded-md text-[#1F1B18]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#6B645C] mb-1">Telefone</label>
                <input
                  type="text"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="Ex.: +55 11 99999-8888"
                  className="w-full h-10 px-3 text-sm font-mono bg-white border border-[#E6E2DB] rounded-md text-[#1F1B18]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#6B645C] mb-1">Endereço</label>
                <input
                  type="text"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="Rua, número, bairro..."
                  className="w-full h-10 px-3 text-sm bg-white border border-[#E6E2DB] rounded-md text-[#1F1B18]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#6B645C] mb-1">Observações</label>
                <textarea
                  rows={3}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Preferências, alergias, datas importantes..."
                  className="w-full px-3 py-2 text-sm bg-white border border-[#E6E2DB] rounded-md text-[#1F1B18]"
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
                {saving ? 'Salvando...' : editingId ? 'Salvar alterações' : 'Cadastrar cliente'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
