import { AlertTriangle, CheckCircle2, RefreshCw, RotateCcw, Save, Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import { formatBRL, getBaseUnitLabel, toBaseUnitQty } from '../lib/calc';
import { useI18n } from '../lib/i18n';
import type { BatchPriceChange, Ingredient, IngredientCategory, Unit } from '../types';

interface BatchPricesProps {
  ingredients: Ingredient[];
  onSaveBatch: (changes: BatchPriceChange[]) => Promise<{ ok: boolean; error: string | null }>;
}

interface DraftRow {
  name: string;
  packageUnit: Unit;
  packageQty: string;
  packagePrice: string;
  supplier: string;
}

const UNIT_OPTIONS: Unit[] = ['g', 'kg', 'ml', 'L', 'un'];

function toDraft(item: Ingredient): DraftRow {
  return {
    name: item.name,
    packageUnit: item.packageUnit,
    packageQty: String(item.packageQty),
    packagePrice: item.packagePrice.toFixed(2),
    supplier: item.supplier ?? '',
  };
}

function parseLocaleNumber(raw: string): number {
  const normalized = raw.trim().replace(',', '.');
  const num = Number(normalized);
  return Number.isFinite(num) ? num : NaN;
}

function isRowDirty(item: Ingredient, draft: DraftRow | undefined): boolean {
  if (!draft) return false;
  const qty = parseLocaleNumber(draft.packageQty);
  const price = parseLocaleNumber(draft.packagePrice);
  if (draft.name.trim() !== item.name.trim()) return true;
  if (draft.packageUnit !== item.packageUnit) return true;
  if ((draft.supplier ?? '').trim() !== (item.supplier ?? '').trim()) return true;
  if (!Number.isFinite(qty) || Math.abs(qty - item.packageQty) >= 0.0001) return true;
  if (!Number.isFinite(price) || Math.abs(price - item.packagePrice) >= 0.005) return true;
  return false;
}

function getPreviewUnitCost(qtyRaw: string, unit: Unit, priceRaw: string): string {
  const qty = parseLocaleNumber(qtyRaw);
  const price = parseLocaleNumber(priceRaw);
  if (!Number.isFinite(qty) || qty <= 0 || !Number.isFinite(price) || price < 0) return '—';
  const baseQty = toBaseUnitQty(qty, unit);
  if (baseQty <= 0) return '—';
  const baseUnit = getBaseUnitLabel(unit);
  const perBase = price / baseQty;
  if (baseUnit === 'g') return `${formatBRL(perBase * 1000)}/kg`;
  if (baseUnit === 'ml') return `${formatBRL(perBase * 1000)}/L`;
  return `${formatBRL(perBase)}/un`;
}

export function BatchPrices({ ingredients, onSaveBatch }: BatchPricesProps) {
  const { t, lang } = useI18n();
  const [category, setCategory] = useState<IngredientCategory>('ingrediente');
  const [search, setSearch] = useState('');
  const [drafts, setDrafts] = useState<Record<string, DraftRow>>({});
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const activeIngredientsCount = useMemo(
    () => ingredients.filter((i) => i.active !== false && i.category === 'ingrediente').length,
    [ingredients]
  );
  const activePackagingCount = useMemo(
    () => ingredients.filter((i) => i.active !== false && i.category === 'embalagem').length,
    [ingredients]
  );

  const visibleItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return ingredients
      .filter((item) => {
        if (item.active === false) return false;
        if (item.category !== category) return false;
        if (
          q &&
          !item.name.toLowerCase().includes(q) &&
          !(item.supplier ?? '').toLowerCase().includes(q)
        ) {
          return false;
        }
        return true;
      })
      .sort((a, b) => a.name.localeCompare(b.name, lang === 'es' ? 'es' : 'pt-BR'));
  }, [ingredients, category, search, lang]);

  const dirtyChanges = useMemo(() => {
    const mapById = new Map(ingredients.map((i) => [i.id, i]));
    const list: Array<{ item: Ingredient; draft: DraftRow }> = [];
    for (const [id, draft] of Object.entries(drafts)) {
      const item = mapById.get(id);
      if (!item) continue;
      if (item.active === false) continue;
      if (isRowDirty(item, draft)) {
        list.push({ item, draft });
      }
    }
    return list;
  }, [ingredients, drafts]);

  const dirtyIds = useMemo(
    () => new Set(dirtyChanges.map((entry) => entry.item.id)),
    [dirtyChanges]
  );

  const updateCell = <K extends keyof DraftRow>(item: Ingredient, field: K, value: DraftRow[K]) => {
    setErrorMsg(null);
    setSuccessMsg(null);
    setDrafts((prev) => {
      const current = prev[item.id] ?? toDraft(item);
      return {
        ...prev,
        [item.id]: { ...current, [field]: value },
      };
    });
  };

  const handleDiscardAll = () => {
    setDrafts({});
    setErrorMsg(null);
    setSuccessMsg(null);
  };

  const handleSave = async () => {
    if (dirtyChanges.length === 0 || saving) return;
    setErrorMsg(null);
    setSuccessMsg(null);

    const payload: BatchPriceChange[] = [];
    const todayIso = new Date().toISOString().split('T')[0];

    for (const { item, draft } of dirtyChanges) {
      const trimmedName = draft.name.trim();
      if (!trimmedName) {
        setErrorMsg(
          t(
            'Todos os itens alterados precisam ter um nome.',
            'Todos los artículos modificados deben tener un nombre.'
          )
        );
        return;
      }
      const qty = parseLocaleNumber(draft.packageQty);
      if (!Number.isFinite(qty) || qty <= 0) {
        setErrorMsg(
          t(
            `Quantidade inválida para "${trimmedName}". Use um valor maior que zero.`,
            `Cantidad inválida para "${trimmedName}". Usa un valor mayor que cero.`
          )
        );
        return;
      }
      const price = parseLocaleNumber(draft.packagePrice);
      if (!Number.isFinite(price) || price < 0) {
        setErrorMsg(
          t(
            `Preço inválido para "${trimmedName}". O valor não pode ser negativo.`,
            `Precio inválido para "${trimmedName}". El valor no puede ser negativo.`
          )
        );
        return;
      }

      const priceChanged =
        Math.abs(item.packagePrice - price) >= 0.005 ||
        item.packageQty !== qty ||
        item.packageUnit !== draft.packageUnit;

      const updated: Ingredient = {
        ...item,
        name: trimmedName,
        packageUnit: draft.packageUnit,
        packageQty: qty,
        packagePrice: price,
        supplier: draft.supplier.trim(),
        lastPurchaseDate: priceChanged ? todayIso : item.lastPurchaseDate,
        isExample: false,
      };

      payload.push({ original: item, updated });
    }

    setSaving(true);
    const res = await onSaveBatch(payload);
    setSaving(false);

    if (!res.ok) {
      // Preserva todos os rascunhos digitados pelo usuário em caso de falha
      setErrorMsg(res.error || t('Não foi possível salvar as alterações.', 'No se pudieron guardar los cambios.'));
      return;
    }

    const savedIds = new Set(payload.map((c) => c.updated.id));
    setDrafts((prev) => {
      const next = { ...prev };
      for (const id of savedIds) delete next[id];
      return next;
    });

    const priceHistoryCount = payload.filter(
      (c) => Math.abs(c.original.packagePrice - c.updated.packagePrice) >= 0.005
    ).length;

    setSuccessMsg(
      priceHistoryCount > 0
        ? t(
            `${payload.length} ${payload.length === 1 ? 'item salvo' : 'itens salvos'} (${priceHistoryCount} ${priceHistoryCount === 1 ? 'preço registrado' : 'preços registrados'} no histórico).`,
            `${payload.length} ${payload.length === 1 ? 'artículo guardado' : 'artículos guardados'} (${priceHistoryCount} ${priceHistoryCount === 1 ? 'precio registrado' : 'precios registrados'} en el historial).`
          )
        : t(
            `${payload.length} ${payload.length === 1 ? 'item salvo' : 'itens salvos'}.`,
            `${payload.length} ${payload.length === 1 ? 'artículo guardado' : 'artículos guardados'}.`
          )
    );
  };

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-col sm:flex-row sm:items-center gap-3">
          <div className="inline-flex items-center p-1 bg-[#F3F0EB] rounded-md self-start">
            <button
              type="button"
              onClick={() => setCategory('ingrediente')}
              className={`px-3 py-1.5 text-xs font-medium rounded-sm transition-colors whitespace-nowrap cursor-pointer ${
                category === 'ingrediente'
                  ? 'bg-white text-[#1F1B18] shadow-xs'
                  : 'text-[#6B645C] hover:text-[#1F1B18]'
              }`}
            >
              {t('Ingredientes', 'Ingredientes')} ({activeIngredientsCount})
            </button>
            <button
              type="button"
              onClick={() => setCategory('embalagem')}
              className={`px-3 py-1.5 text-xs font-medium rounded-sm transition-colors whitespace-nowrap cursor-pointer ${
                category === 'embalagem'
                  ? 'bg-white text-[#1F1B18] shadow-xs'
                  : 'text-[#6B645C] hover:text-[#1F1B18]'
              }`}
            >
              {t('Embalagens', 'Embalajes')} ({activePackagingCount})
            </button>
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="w-4 h-4 text-[#8C847B] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t('Buscar por nome...', 'Buscar por nombre...')}
              className="w-full h-10 pl-9 pr-3 text-sm bg-white border border-[#E6E2DB] rounded-md text-[#1F1B18] placeholder:text-[#8C847B]"
            />
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {dirtyChanges.length > 0 && (
            <>
              <span className="text-xs font-medium text-[#5C2A35] mr-1">
                {dirtyChanges.length}{' '}
                {dirtyChanges.length === 1
                  ? t('alteração pendente', 'cambio pendiente')
                  : t('alterações pendentes', 'cambios pendientes')}
              </span>
              <button
                type="button"
                onClick={handleDiscardAll}
                disabled={saving}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-sm font-medium text-[#6B645C] bg-white border border-[#E6E2DB] hover:bg-[#F3F0EB] rounded-md transition-colors disabled:opacity-50 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>{t('Descartar', 'Descartar')}</span>
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => void handleSave()}
            disabled={dirtyChanges.length === 0 || saving}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-[#5C2A35] hover:bg-[#471F28] disabled:bg-[#C9C1BA] disabled:cursor-not-allowed rounded-md transition-colors whitespace-nowrap cursor-pointer"
          >
            {saving ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            <span>{saving ? t('Salvando...', 'Guardando...') : t('Salvar alterações', 'Guardar cambios')}</span>
          </button>
        </div>
      </div>

      {/* Feedback messages */}
      {errorMsg && (
        <div
          role="alert"
          className="flex items-start gap-2 px-4 py-3 bg-[#FBECEC] border border-[#E5BABA] text-[#A83232] text-sm rounded-md"
        >
          <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {successMsg && (
        <div
          role="status"
          className="flex items-start gap-2 px-4 py-3 bg-[#EDF6F1] border border-[#BCDCC9] text-[#1E6F4C] text-sm rounded-md"
        >
          <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      <p className="text-xs text-[#6B645C]">
        {lang === 'es' ? (
          <>
            Edita directamente en las celdas de abajo y haz clic en <strong>Guardar cambios</strong>. Solo se envían los artículos modificados a la base y todo cambio de precio queda registrado en el historial.
          </>
        ) : (
          <>
            Edite diretamente nas células abaixo e clique em <strong>Salvar alterações</strong>. Apenas os itens alterados são enviados ao banco, e toda mudança de preço é registrada no histórico.
          </>
        )}
      </p>

      {/* Editable Grid Table */}
      <div className="bg-white border border-[#E6E2DB] rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[760px]">
            <thead>
              <tr className="border-b border-[#E6E2DB] bg-[#FAF9F7] text-xs font-medium text-[#6B645C]">
                <th className="py-3 px-3 w-[28%]">{t('Nome', 'Nombre')}</th>
                <th className="py-3 px-2 w-[10%]">{t('Unidade', 'Unidad')}</th>
                <th className="py-3 px-2 text-right w-[12%]">{t('Qtd. pacote', 'Cant. paquete')}</th>
                <th className="py-3 px-2 text-right w-[13%]">{t('Preço (R$)', 'Precio (R$)')}</th>
                <th className="py-3 px-2 text-right w-[13%]">{t('Custo base', 'Costo base')}</th>
                <th className="py-3 px-3 w-[24%]">{t('Fornecedor', 'Proveedor')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E6E2DB] text-sm">
              {visibleItems.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 px-4 text-center text-[#6B645C]">
                    {t('Nenhum item ativo encontrado.', 'No se encontraron artículos activos.')}
                  </td>
                </tr>
              ) : (
                visibleItems.map((item) => {
                  const rowDraft = drafts[item.id] ?? toDraft(item);
                  const dirty = dirtyIds.has(item.id);
                  const preview = getPreviewUnitCost(
                    rowDraft.packageQty,
                    rowDraft.packageUnit,
                    rowDraft.packagePrice
                  );

                  return (
                    <tr
                      key={item.id}
                      className={dirty ? 'bg-[#FBF7F8]' : 'hover:bg-[#FAF9F7]/60 transition-colors'}
                    >
                      <td className="py-2 px-3">
                        <div className="flex flex-col gap-0.5">
                          <input
                            type="text"
                            value={rowDraft.name}
                            onChange={(e) => updateCell(item, 'name', e.target.value)}
                            aria-label={t(`Nome de ${item.name}`, `Nombre de ${item.name}`)}
                            className="w-full h-9 px-2.5 text-sm bg-white border border-[#E6E2DB] focus:border-[#5C2A35] focus:outline-none rounded-md text-[#1F1B18]"
                          />
                          {dirty && (
                            <span className="text-[11px] font-medium text-[#5C2A35] pl-0.5">
                              {t('Alterado', 'Modificado')}
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="py-2 px-2">
                        <select
                          value={rowDraft.packageUnit}
                          onChange={(e) =>
                            updateCell(item, 'packageUnit', e.target.value as Unit)
                          }
                          aria-label={t(`Unidade de ${item.name}`, `Unidad de ${item.name}`)}
                          className="w-full h-9 px-2 text-sm bg-white border border-[#E6E2DB] focus:border-[#5C2A35] focus:outline-none rounded-md text-[#1F1B18]"
                        >
                          {UNIT_OPTIONS.map((u) => (
                            <option key={u} value={u}>
                              {u}
                            </option>
                          ))}
                        </select>
                      </td>

                      <td className="py-2 px-2">
                        <input
                          type="number"
                          min="0.01"
                          step="any"
                          value={rowDraft.packageQty}
                          onChange={(e) => updateCell(item, 'packageQty', e.target.value)}
                          aria-label={t(`Quantidade da embalagem de ${item.name}`, `Cantidad del paquete de ${item.name}`)}
                          className="w-full h-9 px-2.5 text-right text-sm font-mono tabular-nums bg-white border border-[#E6E2DB] focus:border-[#5C2A35] focus:outline-none rounded-md text-[#1F1B18]"
                        />
                      </td>

                      <td className="py-2 px-2">
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          value={rowDraft.packagePrice}
                          onChange={(e) => updateCell(item, 'packagePrice', e.target.value)}
                          aria-label={t(`Preço de ${item.name}`, `Precio de ${item.name}`)}
                          className="w-full h-9 px-2.5 text-right text-sm font-mono tabular-nums font-medium bg-white border border-[#E6E2DB] focus:border-[#5C2A35] focus:outline-none rounded-md text-[#1F1B18]"
                        />
                      </td>

                      <td className="py-2 px-2 text-right font-mono tabular-nums text-xs text-[#5C2A35] whitespace-nowrap">
                        {preview}
                      </td>

                      <td className="py-2 px-3">
                        <input
                          type="text"
                          value={rowDraft.supplier}
                          onChange={(e) => updateCell(item, 'supplier', e.target.value)}
                          placeholder="—"
                          aria-label={t(`Fornecedor de ${item.name}`, `Proveedor de ${item.name}`)}
                          className="w-full h-9 px-2.5 text-sm bg-white border border-[#E6E2DB] focus:border-[#5C2A35] focus:outline-none rounded-md text-[#1F1B18] placeholder:text-[#A9A29A]"
                        />
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
