import {
  AlertTriangle,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { useI18n, type Language } from '../lib/i18n';
import type { AgendaItem, AgendaStatus, Customer } from '../types';

interface AgendaProps {
  items: AgendaItem[];
  customers: Customer[];
  tablesReady: boolean;
  loading: boolean;
  onRefresh: () => Promise<void>;
  onSaveItem: (input: {
    id?: string;
    customerId: string | null;
    orderId: string | null;
    title: string;
    deliveryDate: string;
    deliveryTime: string;
    description: string;
    status: AgendaStatus;
  }) => Promise<{ ok: boolean; error: string | null }>;
  onDeleteItem: (item: AgendaItem) => void;
}

const STATUS_OPTIONS: { value: AgendaStatus; pt: string; es: string }[] = [
  { value: 'pendente', pt: 'Pendente', es: 'Pendiente' },
  { value: 'em_producao', pt: 'Em produção', es: 'En producción' },
  { value: 'entregue', pt: 'Entregue', es: 'Entregado' },
  { value: 'cancelado', pt: 'Cancelado', es: 'Cancelado' },
];

function toIsoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function addDays(iso: string, days: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + days);
  return toIsoDate(dt);
}

function getWeekStartIso(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  const dow = dt.getDay(); // 0 = Sun
  const diff = dow === 0 ? -6 : 1 - dow; // Start on Monday
  dt.setDate(dt.getDate() + diff);
  return toIsoDate(dt);
}

function formatDateLabel(iso: string, lang: Language): string {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(lang === 'es' ? 'es' : 'pt-BR', {
    weekday: 'short',
    day: '2-digit',
    month: '2-digit',
  });
}

function getStatusClasses(status: AgendaStatus): string {
  switch (status) {
    case 'em_producao':
      return 'border-[#BBD9C9] bg-[#EAF4EF] text-[#1E6F4C]';
    case 'entregue':
      return 'border-[#D6D0C7] bg-[#F3F0EB] text-[#1F1B18]';
    case 'cancelado':
      return 'border-[#E5B8B8] bg-[#FBECEC] text-[#A83232]';
    case 'pendente':
    default:
      return 'border-[#E6D0A7] bg-[#FBF4E7] text-[#9A6B25]';
  }
}

export function Agenda({
  items,
  customers,
  tablesReady,
  loading,
  onRefresh,
  onSaveItem,
  onDeleteItem,
}: AgendaProps) {
  const { t, lang } = useI18n();
  const todayIso = toIsoDate(new Date());
  const [viewMode, setViewMode] = useState<'week' | 'day'>('week');
  const [cursorDate, setCursorDate] = useState<string>(todayIso);

  // Modal state
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [customerId, setCustomerId] = useState<string>('');
  const [orderId, setOrderId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [deliveryDate, setDeliveryDate] = useState(todayIso);
  const [deliveryTime, setDeliveryTime] = useState('');
  const [description, setDescription] = useState('');
  const [status, setStatus] = useState<AgendaStatus>('pendente');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const customerMap = useMemo(() => new Map(customers.map((c) => [c.id, c])), [customers]);

  const overdueItems = useMemo(
    () =>
      items
        .filter(
          (i) =>
            i.deliveryDate < todayIso && i.status !== 'entregue' && i.status !== 'cancelado'
        )
        .sort((a, b) => a.deliveryDate.localeCompare(b.deliveryDate)),
    [items, todayIso]
  );

  const todayCount = useMemo(
    () =>
      items.filter(
        (i) => i.deliveryDate === todayIso && i.status !== 'entregue' && i.status !== 'cancelado'
      ).length,
    [items, todayIso]
  );

  const visibleDays = useMemo(() => {
    if (viewMode === 'day') return [cursorDate];
    const start = getWeekStartIso(cursorDate);
    return Array.from({ length: 7 }, (_, idx) => addDays(start, idx));
  }, [viewMode, cursorDate]);

  const itemsByDate = useMemo(() => {
    const map = new Map<string, AgendaItem[]>();
    for (const item of items) {
      const list = map.get(item.deliveryDate) ?? [];
      list.push(item);
      map.set(item.deliveryDate, list);
    }
    for (const list of map.values()) {
      list.sort((a, b) => (a.deliveryTime || '99:99').localeCompare(b.deliveryTime || '99:99'));
    }
    return map;
  }, [items]);

  const openNew = (defaultDate?: string) => {
    setEditingId(null);
    setCustomerId('');
    setOrderId(null);
    setTitle('');
    setDeliveryDate(defaultDate ?? cursorDate);
    setDeliveryTime('');
    setDescription('');
    setStatus('pendente');
    setFormError(null);
    setFormOpen(true);
  };

  const openEdit = (item: AgendaItem) => {
    setEditingId(item.id);
    setCustomerId(item.customerId ?? '');
    setOrderId(item.orderId);
    setTitle(item.title);
    setDeliveryDate(item.deliveryDate);
    setDeliveryTime(item.deliveryTime);
    setDescription(item.description);
    setStatus(item.status);
    setFormError(null);
    setFormOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    if (!title.trim()) {
      setFormError(t('Informe o título da encomenda.', 'Ingresa el título del encargo.'));
      return;
    }
    if (!deliveryDate) {
      setFormError(t('Selecione a data de entrega.', 'Selecciona la fecha de entrega.'));
      return;
    }
    setFormError(null);
    setSaving(true);
    const res = await onSaveItem({
      id: editingId ?? undefined,
      customerId: customerId || null,
      orderId,
      title,
      deliveryDate,
      deliveryTime,
      description,
      status,
    });
    setSaving(false);
    if (!res.ok) {
      setFormError(res.error || t('Não foi possível salvar a encomenda.', 'No se pudo guardar el encargo.'));
      return;
    }
    setFormOpen(false);
  };

  const handleQuickStatus = async (item: AgendaItem, nextStatus: AgendaStatus) => {
    if (nextStatus === item.status) return;
    await onSaveItem({
      id: item.id,
      customerId: item.customerId,
      orderId: item.orderId,
      title: item.title,
      deliveryDate: item.deliveryDate,
      deliveryTime: item.deliveryTime,
      description: item.description,
      status: nextStatus,
    });
  };

  const rangeLabel =
    viewMode === 'day'
      ? formatDateLabel(cursorDate, lang)
      : `${formatDateLabel(visibleDays[0], lang)} — ${formatDateLabel(visibleDays[6], lang)}`;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-semibold tracking-tight text-[#1F1B18]">
            {t('Agenda de Encomendas', 'Agenda de Encargos')}
          </h1>
          <p className="mt-1 text-sm text-[#6B645C]">
            {t(
              'Organize entregas por dia ou semana, acompanhando encomendas de hoje e atrasadas.',
              'Organiza entregas por día o semana, siguiendo los encargos de hoy y los atrasados.'
            )}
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
            <span>{t('Atualizar', 'Actualizar')}</span>
          </button>
          <button
            type="button"
            onClick={() => openNew(todayIso)}
            disabled={!tablesReady}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-[#5C2A35] hover:bg-[#471F28] disabled:opacity-50 rounded-md transition-colors whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>{t('Nova encomenda', 'Nuevo encargo')}</span>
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

      {/* Overdue alert block */}
      {overdueItems.length > 0 && (
        <section className="bg-[#FDF6F6] border border-[#E5BABA] rounded-lg p-4 space-y-2.5">
          <div className="flex items-center gap-2 text-sm font-semibold text-[#A83232]">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>
              {overdueItems.length}{' '}
              {overdueItems.length === 1
                ? t('encomenda atrasada', 'encargo atrasado')
                : t('encomendas atrasadas', 'encargos atrasados')}
            </span>
          </div>
          <div className="divide-y divide-[#EED2D2]">
            {overdueItems.map((item) => {
              const cli = item.customerId ? customerMap.get(item.customerId) : null;
              return (
                <div
                  key={item.id}
                  className="py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
                >
                  <div>
                    <span className="font-mono font-medium text-[#A83232]">
                      {formatDateLabel(item.deliveryDate, lang)}
                      {item.deliveryTime ? ` ${item.deliveryTime}` : ''}
                    </span>
                    <span className="mx-1.5 text-[#C9A3A3]">·</span>
                    <span className="font-medium text-[#1F1B18]">{item.title}</span>
                    {cli && <span className="text-[#6B645C]"> — {cli.name}</span>}
                  </div>
                  <button
                    type="button"
                    onClick={() => openEdit(item)}
                    className="text-[#5C2A35] font-medium hover:underline cursor-pointer"
                  >
                    {t('Abrir', 'Abrir')}
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Toolbar: view toggle + date navigation */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3 flex-wrap">
          <div className="inline-flex items-center p-1 bg-[#F3F0EB] rounded-md">
            <button
              type="button"
              onClick={() => setViewMode('day')}
              className={`px-3 py-1.5 text-xs font-medium rounded-sm cursor-pointer ${
                viewMode === 'day'
                  ? 'bg-white text-[#1F1B18] shadow-xs'
                  : 'text-[#6B645C] hover:text-[#1F1B18]'
              }`}
            >
              {t('Dia', 'Día')}
            </button>
            <button
              type="button"
              onClick={() => setViewMode('week')}
              className={`px-3 py-1.5 text-xs font-medium rounded-sm cursor-pointer ${
                viewMode === 'week'
                  ? 'bg-white text-[#1F1B18] shadow-xs'
                  : 'text-[#6B645C] hover:text-[#1F1B18]'
              }`}
            >
              {t('Semana', 'Semana')}
            </button>
          </div>

          <span className="text-xs text-[#6B645C]">
            {t('Hoje:', 'Hoy:')} <strong className="text-[#1F1B18]">{todayCount}</strong>{' '}
            {todayCount === 1
              ? t('entrega pendente', 'entrega pendiente')
              : t('entregas pendentes', 'entregas pendientes')}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setCursorDate(addDays(cursorDate, viewMode === 'day' ? -1 : -7))}
            aria-label={t('Período anterior', 'Período anterior')}
            className="p-2 bg-white border border-[#E6E2DB] hover:bg-[#F3F0EB] rounded-md cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setCursorDate(todayIso)}
            className="px-3 py-1.5 text-xs font-medium bg-white border border-[#E6E2DB] hover:bg-[#F3F0EB] rounded-md cursor-pointer"
          >
            {t('Hoje', 'Hoy')}
          </button>
          <span className="text-sm font-medium text-[#1F1B18] min-w-[160px] text-center capitalize">
            {rangeLabel}
          </span>
          <button
            type="button"
            onClick={() => setCursorDate(addDays(cursorDate, viewMode === 'day' ? 1 : 7))}
            aria-label={t('Próximo período', 'Próximo período')}
            className="p-2 bg-white border border-[#E6E2DB] hover:bg-[#F3F0EB] rounded-md cursor-pointer"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Days grid */}
      <div className={`grid gap-4 ${viewMode === 'week' ? 'grid-cols-1 md:grid-cols-2 xl:grid-cols-3' : 'grid-cols-1'}`}>
        {visibleDays.map((dayIso) => {
          const dayItems = itemsByDate.get(dayIso) ?? [];
          const isToday = dayIso === todayIso;
          const isPast = dayIso < todayIso;

          return (
            <section
              key={dayIso}
              className={`bg-white border rounded-lg overflow-hidden flex flex-col ${
                isToday ? 'border-[#C99B4E]' : 'border-[#E6E2DB]'
              }`}
            >
              <div
                className={`px-4 py-2.5 border-b flex items-center justify-between gap-2 ${
                  isToday
                    ? 'bg-[#FBF4E7] border-[#E6D0A7]'
                    : 'bg-[#FAF9F7] border-[#E6E2DB]'
                }`}
              >
                <div className="flex items-center gap-2">
                  <CalendarDays className={`w-4 h-4 ${isToday ? 'text-[#9A6B25]' : 'text-[#8C847B]'}`} />
                  <span className="text-sm font-semibold text-[#1F1B18] capitalize">
                    {formatDateLabel(dayIso, lang)}
                  </span>
                  {isToday && (
                    <span className="text-[11px] font-medium text-[#9A6B25]">
                      · {t('Hoje', 'Hoy')}
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  disabled={!tablesReady}
                  onClick={() => openNew(dayIso)}
                  className="text-xs font-medium text-[#5C2A35] hover:underline disabled:opacity-40 cursor-pointer"
                >
                  {t('+ Adicionar', '+ Agregar')}
                </button>
              </div>

              <div className="p-3 space-y-2.5 flex-1">
                {dayItems.length === 0 ? (
                  <p className="py-4 text-center text-xs text-[#8C847B]">
                    {t('Sem entregas neste dia.', 'Sin entregas este día.')}
                  </p>
                ) : (
                  dayItems.map((item) => {
                    const cli = item.customerId ? customerMap.get(item.customerId) : null;
                    const overdue =
                      isPast && item.status !== 'entregue' && item.status !== 'cancelado';

                    return (
                      <article
                        key={item.id}
                        className={`p-3 border rounded-md space-y-2 ${
                          overdue
                            ? 'bg-[#FDF6F6] border-[#E5BABA]'
                            : 'bg-[#FAF9F7] border-[#E6E2DB]'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="text-sm font-medium text-[#1F1B18]">{item.title}</div>
                            <div className="text-xs text-[#6B645C] mt-0.5">
                              {item.deliveryTime ? (
                                <span className="font-mono font-medium text-[#1F1B18]">
                                  {item.deliveryTime}
                                </span>
                              ) : (
                                t('Horário a definir', 'Horario a definir')
                              )}
                              {cli ? ` · ${cli.name}` : ''}
                              {overdue && (
                                <span className="text-[#A83232] font-medium">
                                  {' '}
                                  · {t('Atrasada', 'Atrasado')}
                                </span>
                              )}
                            </div>
                          </div>
                          <div className="flex items-center gap-0.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => openEdit(item)}
                              aria-label={t(`Editar ${item.title}`, `Editar ${item.title}`)}
                              className="p-1 text-[#6B645C] hover:text-[#5C2A35] cursor-pointer"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onDeleteItem(item)}
                              aria-label={t(`Excluir ${item.title}`, `Eliminar ${item.title}`)}
                              className="p-1 text-[#6B645C] hover:text-[#A83232] cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>

                        {item.description && (
                          <p className="text-xs text-[#6B645C] whitespace-pre-line">
                            {item.description}
                          </p>
                        )}

                        <select
                          aria-label={t(`Status de ${item.title}`, `Estado de ${item.title}`)}
                          value={item.status}
                          onChange={(e) =>
                            void handleQuickStatus(item, e.target.value as AgendaStatus)
                          }
                          className={`h-7 px-2 text-xs font-medium rounded border cursor-pointer ${getStatusClasses(
                            item.status
                          )}`}
                        >
                          {STATUS_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {lang === 'es' ? opt.es : opt.pt}
                            </option>
                          ))}
                        </select>
                      </article>
                    );
                  })
                )}
              </div>
            </section>
          );
        })}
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
                {editingId ? t('Editar encomenda', 'Editar encargo') : t('Nova encomenda', 'Nuevo encargo')}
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
              <div>
                <label className="block text-xs font-medium text-[#6B645C] mb-1">
                  {t('Título *', 'Título *')}
                </label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder={t(
                    'Ex.: Caixa com 24 brigadeiros gourmet',
                    'Ej.: Caja con 24 brigadeiros gourmet'
                  )}
                  className="w-full h-10 px-3 text-sm bg-white border border-[#E6E2DB] rounded-md text-[#1F1B18]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#6B645C] mb-1">
                  {t('Cliente (opcional)', 'Cliente (opcional)')}
                </label>
                <select
                  value={customerId}
                  onChange={(e) => setCustomerId(e.target.value)}
                  className="w-full h-10 px-3 text-sm bg-white border border-[#E6E2DB] rounded-md text-[#1F1B18]"
                >
                  <option value="">{t('Sem cliente vinculado', 'Sin cliente vinculado')}</option>
                  {customers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#6B645C] mb-1">
                    {t('Data de entrega *', 'Fecha de entrega *')}
                  </label>
                  <input
                    type="date"
                    value={deliveryDate}
                    onChange={(e) => setDeliveryDate(e.target.value)}
                    className="w-full h-10 px-3 text-sm bg-white border border-[#E6E2DB] rounded-md text-[#1F1B18]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#6B645C] mb-1">
                    {t('Hora (opcional)', 'Hora (opcional)')}
                  </label>
                  <input
                    type="time"
                    value={deliveryTime}
                    onChange={(e) => setDeliveryTime(e.target.value)}
                    className="w-full h-10 px-3 text-sm bg-white border border-[#E6E2DB] rounded-md text-[#1F1B18]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#6B645C] mb-1">
                  {t('Status', 'Estado')}
                </label>
                <select
                  value={status}
                  onChange={(e) => setStatus(e.target.value as AgendaStatus)}
                  className="w-full h-10 px-3 text-sm bg-white border border-[#E6E2DB] rounded-md text-[#1F1B18]"
                >
                  {STATUS_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {lang === 'es' ? opt.es : opt.pt}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#6B645C] mb-1">
                  {t('Descrição', 'Descripción')}
                </label>
                <textarea
                  rows={3}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder={t(
                    'Itens, endereço de entrega, detalhes...',
                    'Artículos, dirección de entrega, detalles...'
                  )}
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
                    : t('Agendar encomenda', 'Agendar encargo')}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
