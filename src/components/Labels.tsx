import { Printer } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useI18n } from '../lib/i18n';
import type { Recipe } from '../types';

interface LabelsProps {
  recipes: Recipe[];
  businessName: string;
}

function todayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate()
  ).padStart(2, '0')}`;
}

function formatIsoBR(iso: string): string {
  if (!iso) return '—';
  const [y, m, d] = iso.split('-').map(Number);
  if (!y || !m || !d) return iso;
  return `${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}/${y}`;
}

function addDaysToIso(iso: string, days: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  if (!y || !m || !d) return iso;
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + days);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(
    dt.getDate()
  ).padStart(2, '0')}`;
}

const GRID_COL_CLASSES: Record<number, string> = {
  2: 'grid-cols-2',
  3: 'grid-cols-3',
  4: 'grid-cols-4',
};

export function Labels({ recipes, businessName }: LabelsProps) {
  const { t } = useI18n();
  const [selectedRecipeId, setSelectedRecipeId] = useState<string>('');
  const [productName, setProductName] = useState<string>(recipes[0]?.name ?? '');
  const [brandName, setBrandName] = useState<string>(businessName || 'Flor de Baunilha');
  const [productionDate, setProductionDate] = useState<string>(todayIso());
  const [validityDays, setValidityDays] = useState<number>(7);
  const [extraNote, setExtraNote] = useState<string>(() =>
    t('Conservar em local fresco', 'Conservar en un lugar fresco')
  );
  const [cols, setCols] = useState<2 | 3 | 4>(3);
  const [rows, setRows] = useState<number>(7);
  const [customCount, setCustomCount] = useState<number>(21);

  const expiryDate = useMemo(
    () => addDaysToIso(productionDate, Math.max(0, validityDays || 0)),
    [productionDate, validityDays]
  );

  const effectiveCount = useMemo(() => {
    const maxSheet = cols * rows;
    if (!Number.isFinite(customCount) || customCount <= 0) return maxSheet;
    return Math.min(120, Math.round(customCount));
  }, [cols, rows, customCount]);

  const labelsArray = useMemo(
    () => Array.from({ length: effectiveCount }, (_, i) => i),
    [effectiveCount]
  );

  const handleSelectRecipe = (recipeId: string) => {
    setSelectedRecipeId(recipeId);
    const found = recipes.find((r) => r.id === recipeId);
    if (found) setProductName(found.name);
  };

  return (
    <div className="space-y-6">
      {/* Screen-only Header */}
      <div className="no-print flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-semibold tracking-tight text-[#1F1B18]">
            {t('Etiquetas de Validade', 'Etiquetas de Vencimiento')}
          </h1>
          <p className="mt-1 text-sm text-[#6B645C]">
            {t(
              'Gere uma folha A4 pronta para impressão com fabricação, validade calculada e nome da marca.',
              'Genera una hoja A4 lista para imprimir con elaboración, vencimiento calculado y nombre de la marca.'
            )}
          </p>
        </div>

        <button
          type="button"
          onClick={() => window.print()}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-[#5C2A35] hover:bg-[#471F28] rounded-md transition-colors whitespace-nowrap self-start sm:self-auto cursor-pointer"
        >
          <Printer className="w-4 h-4" />
          <span>{t('Imprimir etiquetas', 'Imprimir etiquetas')}</span>
        </button>
      </div>

      {/* Screen-only Controls */}
      <section className="no-print bg-white border border-[#E6E2DB] rounded-lg p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div>
          <label className="block text-xs font-medium text-[#6B645C] mb-1">
            {t('Escolher receita (opcional)', 'Elegir receta (opcional)')}
          </label>
          <select
            value={selectedRecipeId}
            onChange={(e) => handleSelectRecipe(e.target.value)}
            className="w-full h-10 px-3 text-sm bg-white border border-[#E6E2DB] rounded-md text-[#1F1B18]"
          >
            <option value="">{t('Texto livre', 'Texto libre')}</option>
            {recipes.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </select>
        </div>

        <div className="lg:col-span-2">
          <label className="block text-xs font-medium text-[#6B645C] mb-1">
            {t('Nome do produto na etiqueta', 'Nombre del producto en la etiqueta')}
          </label>
          <input
            type="text"
            value={productName}
            onChange={(e) => {
              setSelectedRecipeId('');
              setProductName(e.target.value);
            }}
            placeholder={t('Ex.: Brigadeiro Gourmet de Baunilha', 'Ej.: Brigadeiro Gourmet de Vainilla')}
            className="w-full h-10 px-3 text-sm bg-white border border-[#E6E2DB] rounded-md text-[#1F1B18]"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-[#6B645C] mb-1">
            {t('Nome da marca', 'Nombre de la marca')}
          </label>
          <input
            type="text"
            value={brandName}
            onChange={(e) => setBrandName(e.target.value)}
            className="w-full h-10 px-3 text-sm bg-white border border-[#E6E2DB] rounded-md text-[#1F1B18]"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-[#6B645C] mb-1">
            {t('Data de produção', 'Fecha de producción')}
          </label>
          <input
            type="date"
            value={productionDate}
            onChange={(e) => setProductionDate(e.target.value)}
            className="w-full h-10 px-3 text-sm bg-white border border-[#E6E2DB] rounded-md text-[#1F1B18]"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-[#6B645C] mb-1">
            {t('Validade (dias)', 'Vencimiento (días)')}
          </label>
          <input
            type="number"
            min="0"
            max="3650"
            value={validityDays}
            onChange={(e) => setValidityDays(parseInt(e.target.value, 10) || 0)}
            className="w-full h-10 px-3 text-sm font-mono tabular-nums bg-white border border-[#E6E2DB] rounded-md text-[#1F1B18]"
          />
        </div>

        <div className="lg:col-span-2">
          <label className="block text-xs font-medium text-[#6B645C] mb-1">
            {t('Conservação / observação (opcional)', 'Conservación / observación (opcional)')}
          </label>
          <input
            type="text"
            value={extraNote}
            onChange={(e) => setExtraNote(e.target.value)}
            placeholder={t('Ex.: Conservar refrigerado', 'Ej.: Conservar refrigerado')}
            className="w-full h-10 px-3 text-sm bg-white border border-[#E6E2DB] rounded-md text-[#1F1B18]"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-[#6B645C] mb-1">
            {t('Colunas na A4', 'Columnas en A4')}
          </label>
          <select
            value={cols}
            onChange={(e) => {
              const nextCols = Number(e.target.value) as 2 | 3 | 4;
              setCols(nextCols);
              setCustomCount(nextCols * rows);
            }}
            className="w-full h-10 px-3 text-sm bg-white border border-[#E6E2DB] rounded-md text-[#1F1B18]"
          >
            <option value={2}>{t('2 colunas', '2 columnas')}</option>
            <option value={3}>{t('3 colunas', '3 columnas')}</option>
            <option value={4}>{t('4 colunas', '4 columnas')}</option>
          </select>
        </div>

        <div>
          <label className="block text-xs font-medium text-[#6B645C] mb-1">
            {t('Linhas na A4', 'Filas en A4')}
          </label>
          <select
            value={rows}
            onChange={(e) => {
              const nextRows = Number(e.target.value);
              setRows(nextRows);
              setCustomCount(cols * nextRows);
            }}
            className="w-full h-10 px-3 text-sm bg-white border border-[#E6E2DB] rounded-md text-[#1F1B18]"
          >
            {[4, 5, 6, 7, 8, 9, 10].map((r) => (
              <option key={r} value={r}>
                {r} {t('linhas', 'filas')}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-xs font-medium text-[#6B645C] mb-1">
            {t('Qtd. de etiquetas', 'Cant. de etiquetas')}
          </label>
          <input
            type="number"
            min="1"
            max="120"
            value={customCount}
            onChange={(e) => setCustomCount(parseInt(e.target.value, 10) || 1)}
            className="w-full h-10 px-3 text-sm font-mono tabular-nums bg-white border border-[#E6E2DB] rounded-md text-[#1F1B18]"
          />
        </div>

        <div className="flex flex-col justify-end pb-2 text-xs text-[#6B645C]">
          <span>
            {t('Validade final:', 'Vencimiento final:')}{' '}
            <strong className="font-mono text-[#5C2A35]">{formatIsoBR(expiryDate)}</strong>
          </span>
          <span>
            {t('Grade:', 'Grilla:')} {cols} × {rows} ({cols * rows} {t('por folha A4', 'por hoja A4')})
          </span>
        </div>
      </section>

      {/* Printable A4 Sheet Preview */}
      <div className="labels-print-sheet bg-white border border-[#E6E2DB] rounded-lg p-4 sm:p-6">
        <div className={`grid gap-2 ${GRID_COL_CLASSES[cols] ?? 'grid-cols-3'}`}>
          {labelsArray.map((idx) => (
            <div
              key={idx}
              className="label-cell border border-dashed border-[#B8B0A6] rounded-sm p-3 flex flex-col justify-between min-h-[112px] text-center bg-white"
            >
              <div className="font-display text-[11px] font-semibold tracking-wide text-[#5C2A35] uppercase">
                {brandName || 'Flor de Baunilha'}
              </div>

              <div className="text-xs sm:text-sm font-semibold text-[#1F1B18] leading-tight my-1.5 break-words">
                {productName.trim() || t('Produto', 'Producto')}
              </div>

              <div className="space-y-0.5 text-[10px] font-mono tabular-nums text-[#1F1B18]">
                <div>
                  <span className="text-[#6B645C]">{t('Fab.:', 'Elab.:')}</span> {formatIsoBR(productionDate)}
                </div>
                <div className="font-semibold">
                  <span className="text-[#6B645C] font-normal">{t('Val.:', 'Vto.:')}</span>{' '}
                  {formatIsoBR(expiryDate)}
                </div>
                {extraNote.trim() && (
                  <div className="font-sans text-[9px] text-[#6B645C] pt-0.5 truncate">
                    {extraNote}
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
