import { CalendarPlus, MessageCircle, Package, RefreshCw, ShieldAlert, Wallet } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { formatBRL, formatQty } from '../lib/calc';
import { useI18n, type Language } from '../lib/i18n';
import { fetchOrders, updateOrderStatus } from '../lib/supabaseClient';
import { phonesMatch } from '../lib/supabaseModules';
import type { Customer, OrderRecord, OrderStatus, SupabaseConfig } from '../types';

interface OrdersProps {
  supabaseConfig: SupabaseConfig;
  customers?: Customer[];
  onNotify: (message: string) => void;
  onScheduleOrder?: (order: OrderRecord, matchedCustomer: Customer | null) => void;
  onLaunchRevenue?: (order: OrderRecord, matchedCustomer: Customer | null) => void;
}

type PeriodFilter = 'today' | '7d' | '30d' | 'all';
type StatusFilter = 'all' | OrderStatus;

function getStatusLabel(status: OrderStatus, lang: Language): string {
  switch (status) {
    case 'pendiente':
      return lang === 'es' ? 'Pendiente' : 'Pendente';
    case 'confirmado':
      return 'Confirmado';
    case 'entregado':
      return lang === 'es' ? 'Entregado' : 'Entregue';
    case 'cancelado':
      return 'Cancelado';
  }
}

const STATUS_OPTIONS: OrderStatus[] = ['pendiente', 'confirmado', 'entregado', 'cancelado'];

function formatOrderDateTime(iso: string, lang: Language): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(lang === 'es' ? 'es' : 'pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatChannelLabel(raw: string): string {
  const s = raw.trim().toLowerCase();
  if (s === 'whatsapp' || s === 'wpp') return 'WhatsApp';
  if (s === 'mercado_pago' || s === 'mercadopago' || s === 'mp') return 'Mercado Pago';
  return raw || '—';
}

function buildWhatsAppUrl(order: OrderRecord, lang: Language): string | null {
  const digits = order.customerPhone.replace(/\D/g, '');
  if (!digits) return null;
  const statusLabel = getStatusLabel(order.status, lang);
  const text = encodeURIComponent(
    lang === 'es'
      ? `¡Hola ${order.customerName}! Sobre tu pedido #${order.id} en Flor de Baunilha (estado actual: ${statusLabel}).`
      : `Olá ${order.customerName}! Sobre seu pedido #${order.id} na Flor de Baunilha (status atual: ${statusLabel}).`
  );
  return `https://wa.me/${digits}?text=${text}`;
}

function isSameLocalDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

function isSameLocalMonth(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth();
}

function getStatusColorClasses(status: OrderStatus): string {
  switch (status) {
    case 'confirmado':
      return 'border-[#BBD9C9] bg-[#EAF4EF] text-[#1E6F4C]';
    case 'entregado':
      return 'border-[#D6D0C7] bg-[#F3F0EB] text-[#1F1B18]';
    case 'cancelado':
      return 'border-[#E5B8B8] bg-[#FBECEC] text-[#A83232]';
    case 'pendiente':
    default:
      return 'border-[#E6D0A7] bg-[#FBF4E7] text-[#9A6B25]';
  }
}

export function Orders({
  supabaseConfig,
  customers = [],
  onNotify,
  onScheduleOrder,
  onLaunchRevenue,
}: OrdersProps) {
  const { t, lang } = useI18n();
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [updatingId, setUpdatingId] = useState<string | number | null>(null);

  const [period, setPeriod] = useState<PeriodFilter>('30d');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');

  const load = useCallback(
    async (manual = false) => {
      if (manual) setRefreshing(true);
      else setLoading(true);
      setError(null);

      const res = await fetchOrders(supabaseConfig);
      if (res.error) {
        setOrders([]);
        setError(res.error);
      } else {
        setOrders(res.orders);
        if (manual) {
          onNotify(t('Lista de pedidos atualizada.', 'Lista de pedidos actualizada.'));
        }
      }

      setLoading(false);
      setRefreshing(false);
    },
    [supabaseConfig, onNotify, t]
  );

  useEffect(() => {
    void load(false);
  }, [load]);

  const handleStatusChange = async (order: OrderRecord, nextStatus: OrderStatus) => {
    if (nextStatus === order.status) return;
    const prevStatus = order.status;
    setUpdatingId(order.id);
    setOrders((prev) =>
      prev.map((o) => (o.id === order.id ? { ...o, status: nextStatus } : o))
    );

    const res = await updateOrderStatus(supabaseConfig, order.id, nextStatus, order.statusColumn);
    if (!res.ok) {
      setOrders((prev) =>
        prev.map((o) => (o.id === order.id ? { ...o, status: prevStatus } : o))
      );
      onNotify(
        t(
          `Não foi possível atualizar o status: ${res.error}`,
          `No se pudo actualizar el estado: ${res.error}`
        )
      );
    } else {
      const label = getStatusLabel(nextStatus, lang);
      onNotify(
        t(
          `Pedido #${order.id} atualizado para "${label}".`,
          `Pedido #${order.id} actualizado a "${label}".`
        )
      );
    }
    setUpdatingId(null);
  };

  // Orders filtered by selected period (used for period stats & top products)
  const periodOrders = useMemo(() => {
    if (period === 'all') return orders;
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const msPerDay = 86400000;
    const cutoff =
      period === 'today'
        ? startOfToday
        : period === '7d'
        ? now.getTime() - 7 * msPerDay
        : now.getTime() - 30 * msPerDay;

    return orders.filter((o) => {
      if (!o.createdAt) return false;
      const t = new Date(o.createdAt).getTime();
      return Number.isFinite(t) && t >= cutoff;
    });
  }, [orders, period]);

  // Orders filtered by both period and status (displayed in table)
  const visibleOrders = useMemo(() => {
    if (statusFilter === 'all') return periodOrders;
    return periodOrders.filter((o) => o.status === statusFilter);
  }, [periodOrders, statusFilter]);

  const summary = useMemo(() => {
    const now = new Date();
    let todayCount = 0;
    let todayRevenue = 0;
    let monthCount = 0;
    let monthRevenue = 0;

    for (const o of orders) {
      if (o.status === 'cancelado') continue;
      const d = o.createdAt ? new Date(o.createdAt) : null;
      if (!d || Number.isNaN(d.getTime())) continue;
      if (isSameLocalDay(d, now)) {
        todayCount += 1;
        todayRevenue += o.total;
      }
      if (isSameLocalMonth(d, now)) {
        monthCount += 1;
        monthRevenue += o.total;
      }
    }

    const activePeriodOrders = periodOrders.filter((o) => o.status !== 'cancelado');
    const periodRevenue = activePeriodOrders.reduce((acc, o) => acc + o.total, 0);
    const averageTicket =
      activePeriodOrders.length > 0 ? periodRevenue / activePeriodOrders.length : 0;

    const productMap = new Map<string, { name: string; qty: number; revenue: number }>();
    for (const o of activePeriodOrders) {
      for (const item of o.items) {
        const key = item.name.trim().toLowerCase();
        if (!key) continue;
        const prev = productMap.get(key) ?? { name: item.name.trim(), qty: 0, revenue: 0 };
        prev.qty += item.qty;
        prev.revenue += item.subtotal ?? 0;
        productMap.set(key, prev);
      }
    }

    const topProducts = Array.from(productMap.values())
      .sort((a, b) => b.qty - a.qty || b.revenue - a.revenue)
      .slice(0, 5);

    return {
      todayCount,
      todayRevenue,
      monthCount,
      monthRevenue,
      activePeriodCount: activePeriodOrders.length,
      canceledPeriodCount: periodOrders.length - activePeriodOrders.length,
      averageTicket,
      topProducts,
    };
  }, [orders, periodOrders]);

  return (
    <div className="space-y-8">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl sm:text-[34px] font-semibold tracking-tight text-[#1F1B18] leading-tight">
            {t('Pedidos', 'Pedidos')}
          </h1>
          <p className="mt-1.5 text-sm text-[#6B645C]">
            {t(
              'Acompanhamento em tempo real dos pedidos recebidos pelo WhatsApp e Mercado Pago.',
              'Seguimiento en tiempo real de los pedidos recibidos por WhatsApp y Mercado Pago.'
            )}
          </p>
        </div>

        <button
          type="button"
          onClick={() => void load(true)}
          disabled={loading || refreshing}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-[#1F1B18] bg-white border border-[#E6E2DB] hover:bg-[#F3F0EB] disabled:opacity-60 rounded-md transition-colors whitespace-nowrap shrink-0 self-start sm:self-auto cursor-pointer"
        >
          <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
          <span>{refreshing ? t('Atualizando...', 'Actualizando...') : t('Atualizar', 'Actualizar')}</span>
        </button>
      </div>

      {/* Access / Table Error State (clear message instead of crash) */}
      {!loading && error ? (
        <div className="bg-white border border-[#E6D0A7] rounded-lg p-6 sm:p-8 flex flex-col sm:flex-row items-start gap-4">
          <ShieldAlert className="w-6 h-6 text-[#9A6B25] shrink-0 mt-0.5" />
          <div className="space-y-2">
            <h2 className="font-display text-lg font-semibold text-[#1F1B18]">
              {t('Não foi possível acessar os pedidos', 'No se pudo acceder a los pedidos')}
            </h2>
            <p className="text-sm text-[#6B645C] leading-relaxed">{error}</p>
            <button
              type="button"
              onClick={() => void load(true)}
              className="mt-2 inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium text-[#5C2A35] bg-[#F6EEF0] hover:bg-[#ECDDE1] rounded-md transition-colors cursor-pointer"
            >
              <RefreshCw className="w-4 h-4" />
              <span>{t('Tentar novamente', 'Intentar de nuevo')}</span>
            </button>
          </div>
        </div>
      ) : (
        <>
          {/* Summary KPI Strip */}
          <section
            aria-label={t('Resumo de pedidos', 'Resumen de pedidos')}
            className="bg-white border border-[#E6E2DB] rounded-lg grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 divide-x-0 lg:divide-x divide-[#E6E2DB]"
          >
            <div className="p-5 sm:p-6">
              <div className="text-xs font-medium text-[#6B645C]">{t('Hoje', 'Hoy')}</div>
              <div className="mt-2 font-mono text-2xl font-semibold text-[#1F1B18] tabular-nums">
                {formatBRL(summary.todayRevenue)}
              </div>
              <div className="mt-1 text-xs text-[#8C847B]">
                {summary.todayCount}{' '}
                {summary.todayCount === 1
                  ? t('pedido não cancelado', 'pedido no cancelado')
                  : t('pedidos não cancelados', 'pedidos no cancelados')}
              </div>
            </div>

            <div className="p-5 sm:p-6">
              <div className="text-xs font-medium text-[#6B645C]">{t('Este mês', 'Este mes')}</div>
              <div className="mt-2 font-mono text-2xl font-semibold text-[#1E6F4C] tabular-nums">
                {formatBRL(summary.monthRevenue)}
              </div>
              <div className="mt-1 text-xs text-[#8C847B]">
                {summary.monthCount}{' '}
                {summary.monthCount === 1
                  ? t('pedido não cancelado', 'pedido no cancelado')
                  : t('pedidos não cancelados', 'pedidos no cancelados')}
              </div>
            </div>

            <div className="p-5 sm:p-6 border-t lg:border-t-0 border-[#E6E2DB]">
              <div className="text-xs font-medium text-[#6B645C]">
                {t('Ticket médio (período)', 'Ticket promedio (período)')}
              </div>
              <div className="mt-2 font-mono text-2xl font-semibold text-[#1F1B18] tabular-nums">
                {formatBRL(summary.averageTicket)}
              </div>
              <div className="mt-1 text-xs text-[#8C847B]">
                {t('Base:', 'Base:')} {summary.activePeriodCount}{' '}
                {summary.activePeriodCount === 1
                  ? t('pedido ativo', 'pedido activo')
                  : t('pedidos ativos', 'pedidos activos')}
              </div>
            </div>

            <div className="p-5 sm:p-6 border-t lg:border-t-0 border-[#E6E2DB]">
              <div className="text-xs font-medium text-[#6B645C]">
                {t('Cancelados (período)', 'Cancelados (período)')}
              </div>
              <div className="mt-2 font-mono text-2xl font-semibold text-[#6B645C] tabular-nums">
                {summary.canceledPeriodCount}
              </div>
              <div className="mt-1 text-xs text-[#8C847B]">
                {t('Excluídos do faturamento', 'Excluidos de la facturación')}
              </div>
            </div>
          </section>

          {/* Top Products in Period */}
          {summary.topProducts.length > 0 && (
            <section className="bg-white border border-[#E6E2DB] rounded-lg p-5 sm:p-6 space-y-3">
              <h2 className="font-display text-lg font-semibold text-[#1F1B18]">
                {t('Produtos mais vendidos no período', 'Productos más vendidos en el período')}
              </h2>
              <div className="overflow-x-auto">
                <table className="w-full text-sm border-collapse">
                  <thead>
                    <tr className="border-b border-[#E6E2DB] text-xs font-medium text-[#6B645C]">
                      <th className="py-2 text-left">{t('Produto', 'Producto')}</th>
                      <th className="py-2 text-right">{t('Qtd. vendida', 'Cant. vendida')}</th>
                      <th className="py-2 text-right">{t('Subtotal informado', 'Subtotal informado')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E6E2DB]">
                    {summary.topProducts.map((prod) => (
                      <tr key={prod.name}>
                        <td className="py-2 text-[#1F1B18]">{prod.name}</td>
                        <td className="py-2 text-right font-mono tabular-nums font-medium text-[#5C2A35]">
                          {formatQty(prod.qty)}
                        </td>
                        <td className="py-2 text-right font-mono tabular-nums text-[#6B645C]">
                          {prod.revenue > 0 ? formatBRL(prod.revenue) : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {/* Filters */}
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div
              className="inline-flex items-center p-1 bg-[#F3F0EB] rounded-md self-start overflow-x-auto max-w-full"
              role="tablist"
              aria-label={t('Filtrar por período', 'Filtrar por período')}
            >
              {(
                [
                  { id: 'today', label: t('Hoje', 'Hoy') },
                  { id: '7d', label: t('7 dias', '7 días') },
                  { id: '30d', label: t('30 dias', '30 días') },
                  { id: 'all', label: t('Todos', 'Todos') },
                ] as { id: PeriodFilter; label: string }[]
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={period === tab.id}
                  onClick={() => setPeriod(tab.id)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    period === tab.id
                      ? 'bg-white text-[#1F1B18] shadow-xs'
                      : 'text-[#6B645C] hover:text-[#1F1B18]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div
              className="inline-flex items-center p-1 bg-[#F3F0EB] rounded-md self-start overflow-x-auto max-w-full"
              role="tablist"
              aria-label={t('Filtrar por status', 'Filtrar por estado')}
            >
              {(
                [
                  { id: 'all', label: t('Todos os status', 'Todos los estados') },
                  { id: 'pendiente', label: getStatusLabel('pendiente', lang) },
                  { id: 'confirmado', label: getStatusLabel('confirmado', lang) },
                  { id: 'entregado', label: getStatusLabel('entregado', lang) },
                  { id: 'cancelado', label: getStatusLabel('cancelado', lang) },
                ] as { id: StatusFilter; label: string }[]
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={statusFilter === tab.id}
                  onClick={() => setStatusFilter(tab.id)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    statusFilter === tab.id
                      ? 'bg-white text-[#1F1B18] shadow-xs'
                      : 'text-[#6B645C] hover:text-[#1F1B18]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {/* Orders List */}
          {loading ? (
            <div className="bg-white border border-[#E6E2DB] rounded-lg p-10 text-center text-sm text-[#6B645C]">
              <RefreshCw className="w-5 h-5 animate-spin text-[#5C2A35] mx-auto mb-2" />
              {t('Carregando pedidos...', 'Cargando pedidos...')}
            </div>
          ) : visibleOrders.length === 0 ? (
            <div className="bg-white border border-[#E6E2DB] rounded-lg px-6 py-16 text-center">
              <Package className="w-8 h-8 text-[#8C847B] mx-auto" />
              <h2 className="mt-3 font-display text-xl font-medium text-[#1F1B18]">
                {orders.length === 0
                  ? t('Nenhum pedido registrado ainda', 'Aún no hay pedidos registrados')
                  : t(
                      'Nenhum pedido encontrado para este filtro',
                      'No se encontraron pedidos para este filtro'
                    )}
              </h2>
              <p className="mt-1 text-sm text-[#6B645C]">
                {orders.length === 0
                  ? t(
                      'Quando novos pedidos forem salvos na tabela "pedidos" do Supabase, eles aparecerão aqui automaticamente.',
                      'Cuando se guarden nuevos pedidos en la tabla "pedidos" de Supabase, aparecerán aquí automáticamente.'
                    )
                  : t(
                      'Tente alterar o período ou o status selecionado.',
                      'Intenta cambiar el período o el estado seleccionado.'
                    )}
              </p>
            </div>
          ) : (
            <div className="bg-white border border-[#E6E2DB] rounded-lg overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-[#E6E2DB] bg-[#FAF9F7] text-xs font-medium text-[#6B645C]">
                      <th className="py-3 px-4">{t('Data / hora', 'Fecha / hora')}</th>
                      <th className="py-3 px-3">{t('Cliente', 'Cliente')}</th>
                      <th className="py-3 px-3">{t('Itens', 'Artículos')}</th>
                      <th className="py-3 px-3 text-right">{t('Total', 'Total')}</th>
                      <th className="py-3 px-3">{t('Canal / Pagto.', 'Canal / Pago')}</th>
                      <th className="py-3 px-3">{t('Status', 'Estado')}</th>
                      <th className="py-3 px-4 text-right">{t('Ações', 'Acciones')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E6E2DB] text-sm align-top">
                    {visibleOrders.map((order) => {
                      const waUrl = buildWhatsAppUrl(order, lang);
                      const isUpdating = updatingId === order.id;
                      const matchedCustomer = order.customerPhone
                        ? customers.find((c) => phonesMatch(c.phone, order.customerPhone)) ?? null
                        : null;

                      return (
                        <tr key={String(order.id)} className="hover:bg-[#FAF9F7]/70 transition-colors">
                          <td className="py-3.5 px-4 whitespace-nowrap">
                            <div className="font-mono text-xs tabular-nums text-[#1F1B18]">
                              {formatOrderDateTime(order.createdAt, lang)}
                            </div>
                            <div className="text-[11px] font-mono text-[#8C847B] mt-0.5">
                              #{String(order.id)}
                            </div>
                          </td>

                          <td className="py-3.5 px-3">
                            <div className="font-medium text-[#1F1B18]">
                              {matchedCustomer ? matchedCustomer.name : order.customerName}
                            </div>
                            {matchedCustomer &&
                              matchedCustomer.name.trim().toLowerCase() !==
                                order.customerName.trim().toLowerCase() && (
                                <div className="text-[11px] text-[#8C847B]">
                                  {t('No pedido:', 'En el pedido:')} {order.customerName}
                                </div>
                              )}
                            <div className="text-xs font-mono text-[#6B645C] mt-0.5">
                              {order.customerPhone || t('Sem telefone', 'Sin teléfono')}
                            </div>
                          </td>

                          <td className="py-3.5 px-3 max-w-xs">
                            {order.items.length === 0 ? (
                              <span className="text-xs text-[#8C847B]">—</span>
                            ) : (
                              <ul className="space-y-0.5 text-xs text-[#1F1B18]">
                                {order.items.map((item, idx) => (
                                  <li key={`${item.name}-${idx}`}>
                                    <span className="font-mono font-medium">
                                      {formatQty(item.qty)}×
                                    </span>{' '}
                                    {item.name}
                                  </li>
                                ))}
                              </ul>
                            )}
                          </td>

                          <td className="py-3.5 px-3 text-right font-mono tabular-nums font-semibold text-[#1F1B18] whitespace-nowrap">
                            {formatBRL(order.total)}
                          </td>

                          <td className="py-3.5 px-3 text-xs text-[#6B645C] whitespace-nowrap">
                            <div className="text-[#1F1B18] font-medium">
                              {formatChannelLabel(order.channel)}
                            </div>
                            <div className="text-[#8C847B] mt-0.5">
                              {order.paymentMethod || '—'}
                            </div>
                          </td>

                          <td className="py-3.5 px-3 whitespace-nowrap">
                            <select
                              aria-label={t(`Status do pedido #${order.id}`, `Estado del pedido #${order.id}`)}
                              value={order.status}
                              disabled={isUpdating}
                              onChange={(e) =>
                                void handleStatusChange(order, e.target.value as OrderStatus)
                              }
                              className={`h-8 px-2.5 text-xs font-medium rounded-md border transition-colors cursor-pointer disabled:opacity-60 ${getStatusColorClasses(
                                order.status
                              )}`}
                            >
                              {STATUS_OPTIONS.map((st) => (
                                <option key={st} value={st}>
                                  {getStatusLabel(st, lang)}
                                </option>
                              ))}
                            </select>
                          </td>

                          <td className="py-3.5 px-4 text-right whitespace-nowrap">
                            <div className="inline-flex items-center justify-end gap-1.5 flex-wrap">
                              {onScheduleOrder && order.status !== 'cancelado' && (
                                <button
                                  type="button"
                                  onClick={() => onScheduleOrder(order, matchedCustomer)}
                                  title={t('Criar encomenda na Agenda', 'Crear encargo en la Agenda')}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#5C2A35] bg-[#F6EEF0] hover:bg-[#ECDDE1] rounded-md transition-colors cursor-pointer"
                                >
                                  <CalendarPlus className="w-3.5 h-3.5" />
                                  <span>{t('Agendar', 'Agendar')}</span>
                                </button>
                              )}

                              {onLaunchRevenue && order.status === 'entregado' && (
                                <button
                                  type="button"
                                  onClick={() => onLaunchRevenue(order, matchedCustomer)}
                                  title={t('Lançar receita no Financeiro', 'Registrar ingreso en Finanzas')}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#1F1B18] bg-[#F3F0EB] hover:bg-[#E6E2DB] rounded-md transition-colors cursor-pointer"
                                >
                                  <Wallet className="w-3.5 h-3.5" />
                                  <span>{t('Lançar receita', 'Registrar ingreso')}</span>
                                </button>
                              )}

                              {waUrl && (
                                <a
                                  href={waUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-[#1E6F4C] bg-[#EAF4EF] hover:bg-[#D7EBDF] rounded-md transition-colors"
                                >
                                  <MessageCircle className="w-3.5 h-3.5" />
                                  <span>WhatsApp</span>
                                </a>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
