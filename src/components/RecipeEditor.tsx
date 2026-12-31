import {
  AlertTriangle,
  ArrowLeft,
  ChefHat,
  FileText,
  ImagePlus,
  Plus,
  Save,
  Settings2,
  Trash2,
  X,
} from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import {
  calculateIngredientUnitCost,
  calculateRecipeBreakdown,
  formatBRL,
  formatPercent,
  formatQty,
  getCompatibleUnits,
  getLaborRate,
  wouldCreateCycle,
} from '../lib/calc';
import {
  computeProductionTime,
  computeRecipeBatchFinancials,
  formatBRLRange,
  formatDurationMinutes,
} from '../lib/production';
import {
  translateCategory,
  translateChannelLabel,
  translateLaborLevel,
  translateOpLevel,
  translateScenarioLabel,
  useI18n,
} from '../lib/i18n';
import { dataUrlToBlob, uploadRecipePhotoToR2 } from '../lib/r2Upload';
import { compressImageFile } from '../lib/state';
import type {
  AppData,
  LaborLevelKey,
  OperationalLevelKey,
  Recipe,
  SupabaseConfig,
  Unit,
} from '../types';

interface RecipeEditorProps {
  draft: Recipe;
  isNew: boolean;
  data: AppData;
  supabaseConfig: SupabaseConfig;
  onChangeDraft: (updater: (prev: Recipe) => Recipe) => void;
  onSave: (recipe: Recipe) => void;
  onCancel: () => void;
  onManageIngredients: () => void;
  onOpenSheet: (recipe: Recipe) => void;
  onProduce: (recipe: Recipe) => void;
  onR2PhotoUploaded?: (publicUrl: string) => void;
  onNotify?: (message: string) => void;
}

const CATEGORIES = [
  'Doces Finos',
  'Bolos e Tortas',
  'Bolo no Pote',
  'Cookies e Brownies',
  'Salgados',
  'Bases e Massas',
  'Recheios e Coberturas',
  'Outros',
];

export function RecipeEditor({
  draft,
  isNew,
  data,
  supabaseConfig,
  onChangeDraft,
  onSave,
  onCancel,
  onManageIngredients,
  onOpenSheet,
  onProduce,
  onR2PhotoUploaded,
  onNotify,
}: RecipeEditorProps) {
  const { lang, t } = useI18n();
  const [validationError, setValidationError] = useState<string | null>(null);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [photoNotice, setPhotoNotice] = useState<string | null>(null);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const ingredientCatalog = useMemo(
    () => data.ingredients.filter((i) => i.category === 'ingrediente'),
    [data.ingredients]
  );

  const packagingCatalog = useMemo(
    () => data.ingredients.filter((i) => i.category === 'embalagem'),
    [data.ingredients]
  );

  // Merge current draft into recipes list so live calculations reflect changes accurately
  const allRecipesWithDraft = useMemo(() => {
    const exists = data.recipes.some((r) => r.id === draft.id);
    return exists
      ? data.recipes.map((r) => (r.id === draft.id ? draft : r))
      : [...data.recipes, draft];
  }, [data.recipes, draft]);

  const breakdown = useMemo(
    () => calculateRecipeBreakdown(draft, data.ingredients, allRecipesWithDraft, data.settings),
    [draft, data.ingredients, allRecipesWithDraft, data.settings]
  );

  const batchFinancials = useMemo(
    () => computeRecipeBatchFinancials(draft, breakdown),
    [draft, breakdown]
  );

  // Available subrecipes (excluding self and any recipe that would introduce a cycle)
  const subrecipeOptions = useMemo(() => {
    return data.recipes.map((candidate) => ({
      recipe: candidate,
      blocked: wouldCreateCycle(draft.id, candidate.id, allRecipesWithDraft),
    }));
  }, [data.recipes, draft.id, allRecipesWithDraft]);

  const update = (patch: Partial<Recipe>) => {
    setValidationError(null);
    onChangeDraft((prev) => ({ ...prev, ...patch }));
  };

  const handleAddIngredient = () => {
    const first = ingredientCatalog[0] || data.ingredients[0];
    if (!first) {
      setValidationError(
        t(
          'Cadastre ao menos um ingrediente antes de adicioná-lo à receita.',
          'Registra al menos un ingrediente antes de agregarlo a la receta.'
        )
      );
      return;
    }
    update({
      ingredients: [
        ...draft.ingredients,
        { ingredientId: first.id, qty: 100, unit: first.packageUnit },
      ],
    });
  };

  const handleAddPackaging = () => {
    const first = packagingCatalog[0] || data.ingredients[0];
    if (!first) {
      setValidationError(
        t(
          'Cadastre uma embalagem em Gerenciar Cadastro primeiro.',
          'Registra un embalaje en Gestionar registro primero.'
        )
      );
      return;
    }
    update({
      packaging: [
        ...draft.packaging,
        { ingredientId: first.id, qty: 1, unit: first.packageUnit },
      ],
    });
  };

  const handleAddSubrecipe = () => {
    const firstValid = subrecipeOptions.find((o) => !o.blocked);
    if (!firstValid) {
      setValidationError(
        t(
          'Não há outras receitas disponíveis sem criar ciclo.',
          'No hay otras recetas disponibles sin crear un ciclo.'
        )
      );
      return;
    }
    update({
      subrecipes: [...draft.subrecipes, { recipeId: firstValid.recipe.id, qty: 1 }],
    });
  };

  const handlePhotoUpload = async (file: File | undefined) => {
    if (!file) return;
    setPhotoError(null);
    setPhotoNotice(null);
    setUploadingPhoto(true);
    try {
      const dataUrl = await compressImageFile(file, 900, 0.78);
      const blob = dataUrlToBlob(dataUrl);
      const uploadRes = await uploadRecipePhotoToR2(supabaseConfig, draft.id, blob);

      if (uploadRes.ok && uploadRes.publicUrl) {
        onR2PhotoUploaded?.(uploadRes.publicUrl);
        update({ photoUrl: uploadRes.publicUrl });
        onNotify?.(t('Foto enviada para o Cloudflare R2.', 'Foto enviada a Cloudflare R2.'));
        return;
      }

      if (uploadRes.notConfigured) {
        update({ photoUrl: dataUrl });
        setPhotoNotice(
          t(
            'R2 não configurado — foto salva em base64. Configure a Edge Function assinar-upload-foto para usar o Cloudflare R2.',
            'R2 no configurado — foto guardada en base64. Configura la Edge Function assinar-upload-foto para usar Cloudflare R2.'
          )
        );
        return;
      }

      setPhotoError(
        uploadRes.error ||
          t(
            'Falha ao enviar foto para o R2. Foto anterior mantida.',
            'Error al enviar la foto a R2. Se mantuvo la foto anterior.'
          )
      );
    } catch (err) {
      setPhotoError(
        err instanceof Error
          ? err.message
          : t('Falha ao carregar imagem.', 'Error al cargar la imagen.')
      );
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleSave = () => {
    if (uploadingPhoto) {
      setValidationError(t('Aguarde o envio da foto...', 'Espera mientras se sube la foto...'));
      return;
    }
    if (!draft.name.trim()) {
      setValidationError(
        t('Informe um nome para a receita antes de salvar.', 'Ingresa un nombre para la receta antes de guardar.')
      );
      return;
    }
    if (draft.yieldQty <= 0) {
      setValidationError(
        t('O rendimento precisa ser maior que zero.', 'El rendimiento debe ser mayor que cero.')
      );
      return;
    }
    if (draft.ingredients.length === 0 && draft.subrecipes.length === 0) {
      setValidationError(
        t(
          'Adicione pelo menos um ingrediente ou subreceita para salvar a receita.',
          'Agrega al menos un ingrediente o subreceta para guardar la receta.'
        )
      );
      return;
    }
    if (breakdown.hasCycle) {
      setValidationError(
        t(
          'Não é possível salvar: uma subreceita está criando uma referência circular.',
          'No es posible guardar: una subreceta está creando una referencia circular.'
        )
      );
      return;
    }
    setValidationError(null);
    onSave({ ...draft, name: draft.name.trim(), updatedAt: new Date().toISOString() });
  };

  const totalCostForShare = Math.max(0.01, breakdown.directBatchCost);
  const costSegments = [
    { label: t('Ingredientes e subreceitas', 'Ingredientes y subrecetas'), value: breakdown.ingredientsWithWasteCost, color: 'bg-[#5C2A35]' },
    { label: t('Embalagens', 'Embalajes'), value: breakdown.packagingCost, color: 'bg-[#9A6B25]' },
    { label: t('Operacional', 'Operativo'), value: breakdown.operationalCost, color: 'bg-[#6B645C]' },
  ];

  return (
    <div className="space-y-6">
      {/* Top Action Row */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onCancel}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-[#6B645C] hover:text-[#1F1B18] transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>{t('Voltar', 'Volver')}</span>
          </button>
          <span className="text-[#D6D0C7]">/</span>
          <h1 className="font-display text-2xl sm:text-[28px] font-semibold tracking-tight text-[#1F1B18]">
            {isNew ? t('Nova receita', 'Nueva receta') : draft.name || t('Editar receita', 'Editar receta')}
          </h1>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          {!isNew && (
            <button
              type="button"
              onClick={() => onProduce(draft)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium text-[#1E6F4C] bg-white border border-[#BCDCC9] hover:bg-[#EDF6F1] rounded-md transition-colors cursor-pointer whitespace-nowrap"
            >
              <ChefHat className="w-4 h-4" />
              <span>{t('Produzi', 'Produje')}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => onOpenSheet(draft)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium text-[#1F1B18] bg-white border border-[#E6E2DB] hover:bg-[#F3F0EB] rounded-md transition-colors cursor-pointer whitespace-nowrap"
          >
            <FileText className="w-4 h-4" />
            <span>{t('Ficha técnica', 'Ficha técnica')}</span>
          </button>
          <button
            type="button"
            disabled={uploadingPhoto}
            onClick={handleSave}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-[#5C2A35] hover:bg-[#471F28] disabled:opacity-60 disabled:cursor-not-allowed rounded-md transition-colors cursor-pointer whitespace-nowrap"
          >
            <Save className="w-4 h-4" />
            <span>
              {uploadingPhoto
                ? t('Aguarde o envio da foto...', 'Espera mientras se sube la foto...')
                : t('Salvar receita', 'Guardar receta')}
            </span>
          </button>
        </div>
      </div>

      {validationError && (
        <div
          role="alert"
          className="flex items-start gap-2.5 p-3.5 bg-[#FBECEC] border border-[#E5B8B8] text-[#A83232] rounded-md text-sm"
        >
          <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
          <span>{validationError}</span>
        </div>
      )}

      {(breakdown.hasCycle || breakdown.hasIncompatibleUnit) && (
        <div className="flex items-start gap-2.5 p-3.5 bg-[#FBF4E7] border border-[#E6D0A7] text-[#9A6B25] rounded-md text-sm">
          <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
          <span>
            {breakdown.hasCycle
              ? t(
                  'Referência circular detectada nas subreceitas. Remova a subreceita que aponta para si mesma.',
                  'Se detectó una referencia circular en las subrecetas. Elimina la subreceta que apunta a sí misma.'
                )
              : t(
                  'Um ou mais itens estão com unidade incompatível com o cadastro (ex.: ml para um item comprado em unidade). Ajuste a unidade antes de salvar.',
                  'Uno o más artículos tienen una unidad incompatible con el registro (ej.: ml para un artículo comprado por unidad). Ajusta la unidad antes de guardar.'
                )}
          </span>
        </div>
      )}

      {/* Main 2-column layout: Form left, Sticky live pricing right */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-7 xl:col-span-8 space-y-6">
          {/* Dados básicos + Foto */}
          <section className="bg-white border border-[#E6E2DB] rounded-lg p-5 sm:p-6 space-y-5">
            <h2 className="font-display text-lg font-semibold text-[#1F1B18]">
              {t('Dados da receita', 'Datos de la receta')}
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-5">
              {/* Photo uploader */}
              <div className="sm:col-span-4 space-y-2">
                <div className="aspect-[4/3] w-full rounded-md overflow-hidden bg-[#F3F0EB] border border-[#E6E2DB] relative">
                  {draft.photoUrl ? (
                    <>
                      <img
                        src={draft.photoUrl}
                        alt={draft.name || t('Foto da receita', 'Foto de la receta')}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                      <button
                        type="button"
                        disabled={uploadingPhoto}
                        onClick={() => {
                          setPhotoError(null);
                          setPhotoNotice(null);
                          update({ photoUrl: '' });
                        }}
                        aria-label={t('Remover foto', 'Quitar foto')}
                        className="absolute top-2 right-2 p-1 bg-white/90 hover:bg-white text-[#1F1B18] disabled:opacity-50 rounded-md shadow-xs cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      disabled={uploadingPhoto}
                      onClick={() => fileInputRef.current?.click()}
                      className="w-full h-full flex flex-col items-center justify-center gap-1.5 text-[#6B645C] hover:text-[#5C2A35] disabled:opacity-60 transition-colors cursor-pointer"
                    >
                      <ImagePlus className="w-6 h-6" />
                      <span className="text-xs font-medium">
                        {uploadingPhoto ? t('Enviando...', 'Enviando...') : t('Adicionar foto', 'Agregar foto')}
                      </span>
                    </button>
                  )}
                </div>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    void handlePhotoUpload(e.target.files?.[0]);
                    e.target.value = '';
                  }}
                />
                {draft.photoUrl && (
                  <button
                    type="button"
                    disabled={uploadingPhoto}
                    onClick={() => fileInputRef.current?.click()}
                    className="text-xs font-medium text-[#5C2A35] hover:underline disabled:opacity-50 cursor-pointer"
                  >
                    {uploadingPhoto ? t('Enviando foto...', 'Subiendo foto...') : t('Trocar foto', 'Cambiar foto')}
                  </button>
                )}
                {photoNotice && (
                  <p className="text-xs text-[#9A6B25] leading-snug">{photoNotice}</p>
                )}
                {photoError && <p className="text-xs text-[#A83232] leading-snug">{photoError}</p>}
              </div>

              {/* Fields */}
              <div className="sm:col-span-8 space-y-4">
                <div>
                  <label className="block text-xs font-medium text-[#6B645C] mb-1">
                    {t('Nome da receita', 'Nombre de la receta')}
                  </label>
                  <input
                    type="text"
                    value={draft.name}
                    onChange={(e) => update({ name: e.target.value })}
                    placeholder={t('Ex.: Brigadeiro Gourmet de Baunilha', 'Ej.: Brigadeiro gourmet de vainilla')}
                    className="w-full h-10 px-3 text-sm bg-white border border-[#E6E2DB] rounded-md text-[#1F1B18]"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-[#6B645C] mb-1">
                      {t('Categoria', 'Categoría')}
                    </label>
                    <select
                      value={draft.category}
                      onChange={(e) => update({ category: e.target.value })}
                      className="w-full h-10 px-3 text-sm bg-white border border-[#E6E2DB] rounded-md text-[#1F1B18]"
                    >
                      {CATEGORIES.map((c) => (
                        <option key={c} value={c}>
                          {translateCategory(c, lang)}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="flex items-end pb-1">
                    <label className="inline-flex items-center gap-2 text-sm text-[#1F1B18] cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={draft.isSubrecipe}
                        onChange={(e) => update({ isSubrecipe: e.target.checked })}
                        className="w-4 h-4 rounded accent-[#5C2A35]"
                      />
                      <span>{t('É uma subreceita (massa, recheio ou base)', 'Es una subreceta (masa, relleno o base)')}</span>
                    </label>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-[#6B645C] mb-1">
                      {t('Rendimento', 'Rendimiento')}
                    </label>
                    <input
                      type="number"
                      min="0.1"
                      step="any"
                      value={draft.yieldQty || ''}
                      onChange={(e) => update({ yieldQty: parseFloat(e.target.value) || 0 })}
                      className="w-full h-10 px-3 text-sm font-mono tabular-nums bg-white border border-[#E6E2DB] rounded-md text-[#1F1B18]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#6B645C] mb-1">
                      {t('Unidade rend.', 'Unidad rend.')}
                    </label>
                    <input
                      type="text"
                      value={draft.yieldUnit}
                      onChange={(e) => update({ yieldUnit: e.target.value })}
                      placeholder={t('un, fatia, disco', 'un, porción, disco')}
                      className="w-full h-10 px-3 text-sm bg-white border border-[#E6E2DB] rounded-md text-[#1F1B18]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#6B645C] mb-1">
                      {t('Tempo (min)', 'Tiempo (min)')}
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="5"
                      value={draft.prepTimeMinutes || 0}
                      onChange={(e) => update({ prepTimeMinutes: parseFloat(e.target.value) || 0 })}
                      className="w-full h-10 px-3 text-sm font-mono tabular-nums bg-white border border-[#E6E2DB] rounded-md text-[#1F1B18]"
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* Tempos detalhados de produção (usado na tela Produzi) */}
            <div className="pt-4 border-t border-[#E6E2DB] space-y-3">
              <div>
                <h3 className="text-sm font-semibold text-[#1F1B18]">
                  {t('Tempos de produção por quantidade (tela Produzi)', 'Tiempos de producción por cantidad (pantalla Produje)')}
                </h3>
                <p className="text-xs text-[#6B645C] mt-0.5">
                  {t(
                    `Opcional. Separa o tempo fixo de preparo base, o tempo ativo por ${draft.yieldUnit} e o tempo de descanso/espera (que não entra como mão de obra). O campo “Tempo (min)” acima continua sendo usado na precificação base.`,
                    `Opcional. Separa el tiempo fijo de preparación base, el tiempo activo por ${draft.yieldUnit} y el tiempo de descanso/espera (que no cuenta como mano de obra). El campo “Tiempo (min)” de arriba sigue usándose en el cálculo base.`
                  )}
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label
                    htmlFor="recipe-fixed-active-min"
                    className="block text-xs font-medium text-[#6B645C] mb-1"
                  >
                    {t('Tempo fixo ativo (min)', 'Tiempo fijo activo (min)')}
                  </label>
                  <input
                    id="recipe-fixed-active-min"
                    type="number"
                    min="0"
                    step="1"
                    value={draft.fixedActiveMinutes ?? ''}
                    onChange={(e) => {
                      const raw = e.target.value.trim();
                      update({
                        fixedActiveMinutes: raw === '' ? null : Math.max(0, parseFloat(raw) || 0),
                      });
                    }}
                    placeholder={t('Ex.: 30', 'Ej.: 30')}
                    className="w-full h-10 px-3 text-sm font-mono tabular-nums bg-white border border-[#E6E2DB] rounded-md text-[#1F1B18]"
                  />
                  <span className="mt-1 block text-[11px] text-[#8C847B]">
                    {t('Massa, preparo base, organização', 'Masa, preparación base, organización')}
                  </span>
                </div>

                <div>
                  <label
                    htmlFor="recipe-active-per-unit-min"
                    className="block text-xs font-medium text-[#6B645C] mb-1"
                  >
                    {t(`Tempo ativo por ${draft.yieldUnit} (min)`, `Tiempo activo por ${draft.yieldUnit} (min)`)}
                  </label>
                  <input
                    id="recipe-active-per-unit-min"
                    type="number"
                    min="0"
                    step="0.1"
                    value={draft.activeMinutesPerUnit ?? ''}
                    onChange={(e) => {
                      const raw = e.target.value.trim();
                      update({
                        activeMinutesPerUnit: raw === '' ? null : Math.max(0, parseFloat(raw) || 0),
                      });
                    }}
                    placeholder={t('Ex.: 2,5', 'Ej.: 2,5')}
                    className="w-full h-10 px-3 text-sm font-mono tabular-nums bg-white border border-[#E6E2DB] rounded-md text-[#1F1B18]"
                  />
                  <span className="mt-1 block text-[11px] text-[#8C847B]">
                    {t('Cortar, modelar, fritar, decorar', 'Cortar, moldear, freír, decorar')}
                  </span>
                </div>

                <div>
                  <label
                    htmlFor="recipe-rest-min"
                    className="block text-xs font-medium text-[#6B645C] mb-1"
                  >
                    {t('Tempo de descanso/espera (min)', 'Tiempo de descanso/espera (min)')}
                  </label>
                  <input
                    id="recipe-rest-min"
                    type="number"
                    min="0"
                    step="5"
                    value={draft.restMinutes ?? ''}
                    onChange={(e) => {
                      const raw = e.target.value.trim();
                      update({
                        restMinutes: raw === '' ? null : Math.max(0, parseFloat(raw) || 0),
                      });
                    }}
                    placeholder={t('Ex.: 120', 'Ej.: 120')}
                    className="w-full h-10 px-3 text-sm font-mono tabular-nums bg-white border border-[#E6E2DB] rounded-md text-[#1F1B18]"
                  />
                  <span className="mt-1 block text-[11px] text-[#8C847B]">
                    {t('Não conta como mão de obra', 'No cuenta como mano de obra')}
                  </span>
                </div>
              </div>

              {((draft.fixedActiveMinutes ?? 0) > 0 ||
                (draft.activeMinutesPerUnit ?? 0) > 0 ||
                (draft.restMinutes ?? 0) > 0) && (() => {
                const y = draft.yieldQty > 0 ? draft.yieldQty : 1;
                const tQuarter = computeProductionTime(draft, Math.max(0.25, y * 0.25));
                const tHalf = computeProductionTime(draft, Math.max(0.5, y * 0.5));
                const tFull = computeProductionTime(draft, y);
                return (
                  <div className="px-3.5 py-2.5 bg-[#FAF9F7] border border-[#E6E2DB] rounded-md text-xs text-[#6B645C] flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <span className="font-medium text-[#1F1B18]">
                        {t('Simulação de tempo ativo:', 'Simulación de tiempo activo:')}
                      </span>
                      <span className="font-mono tabular-nums">
                        {formatQty(y * 0.25)} {draft.yieldUnit} = {formatDurationMinutes(tQuarter.activeMinutes)}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        {formatQty(y * 0.5)} {draft.yieldUnit} = {formatDurationMinutes(tHalf.activeMinutes)}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums text-[#1F1B18] font-medium">
                        {formatQty(y)} {draft.yieldUnit} = {formatDurationMinutes(tFull.activeMinutes)}
                      </span>
                      {tFull.restMinutes > 0 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-[#8C847B]">
                            {t('Descanso:', 'Descanso:')} {formatDurationMinutes(tFull.restMinutes)} ({t('separado', 'separado')})
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                );
              })()}
            </div>
          </section>

          {/* Ingredientes */}
          <section className="bg-white border border-[#E6E2DB] rounded-lg p-5 sm:p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-lg font-semibold text-[#1F1B18]">
                  {t('Ingredientes', 'Ingredientes')}
                </h2>
                <p className="text-xs text-[#6B645C]">
                  {t(
                    'A conversão entre g/kg e ml/L é feita automaticamente.',
                    'La conversión entre g/kg y ml/L se realiza automáticamente.'
                  )}
                </p>
              </div>
              <button
                type="button"
                onClick={onManageIngredients}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[#5C2A35] hover:underline underline-offset-4 self-start sm:self-auto cursor-pointer whitespace-nowrap"
              >
                <Settings2 className="w-3.5 h-3.5" />
                <span>{t('Gerenciar Cadastro', 'Gestionar registro')}</span>
              </button>
            </div>

            {draft.ingredients.length === 0 ? (
              <p className="text-sm text-[#8C847B] py-4 border-y border-dashed border-[#E6E2DB] text-center">
                {t('Nenhum ingrediente adicionado ainda.', 'Ningún ingrediente agregado aún.')}
              </p>
            ) : (
              <div className="divide-y divide-[#E6E2DB] border-y border-[#E6E2DB]">
                {draft.ingredients.map((line, index) => {
                  const ing = data.ingredients.find((i) => i.id === line.ingredientId);
                  const compatibleUnits = ing ? getCompatibleUnits(ing.packageUnit) : (['g', 'kg', 'ml', 'L', 'un'] as Unit[]);
                  const calc = ing ? calculateIngredientUnitCost(ing, line.qty, line.unit) : { cost: 0, incompatible: false };

                  return (
                    <div
                      key={`${line.ingredientId}-${index}`}
                      className="py-3 grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-center"
                    >
                      <div className="sm:col-span-5">
                        <select
                          value={line.ingredientId}
                          onChange={(e) => {
                            const nextIng = data.ingredients.find((i) => i.id === e.target.value);
                            const nextList = [...draft.ingredients];
                            nextList[index] = {
                              ...line,
                              ingredientId: e.target.value,
                              unit: nextIng ? nextIng.packageUnit : line.unit,
                            };
                            update({ ingredients: nextList });
                          }}
                          className="w-full h-9 px-2.5 text-sm bg-white border border-[#E6E2DB] rounded-md text-[#1F1B18]"
                        >
                          {ingredientCatalog.map((i) => (
                            <option key={i.id} value={i.id}>
                              {i.name} ({formatBRL(i.packagePrice)} / {formatQty(i.packageQty)}
                              {i.packageUnit})
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="sm:col-span-2">
                        <input
                          type="number"
                          min="0"
                          step="any"
                          value={line.qty || ''}
                          onChange={(e) => {
                            const nextList = [...draft.ingredients];
                            nextList[index] = {
                              ...line,
                              qty: parseFloat(e.target.value) || 0,
                            };
                            update({ ingredients: nextList });
                          }}
                          aria-label={t('Quantidade', 'Cantidad')}
                          className="w-full h-9 px-2.5 text-sm font-mono tabular-nums bg-white border border-[#E6E2DB] rounded-md text-[#1F1B18]"
                        />
                      </div>

                      <div className="sm:col-span-2">
                        <select
                          value={line.unit}
                          onChange={(e) => {
                            const nextList = [...draft.ingredients];
                            nextList[index] = { ...line, unit: e.target.value as Unit };
                            update({ ingredients: nextList });
                          }}
                          aria-label={t('Unidade', 'Unidad')}
                          className={`w-full h-9 px-2 text-sm bg-white border rounded-md ${
                            calc.incompatible
                              ? 'border-[#A83232] text-[#A83232]'
                              : 'border-[#E6E2DB] text-[#1F1B18]'
                          }`}
                        >
                          {!compatibleUnits.includes(line.unit) && (
                            <option value={line.unit}>{line.unit} (!)</option>
                          )}
                          {compatibleUnits.map((u) => (
                            <option key={u} value={u}>
                              {u}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="sm:col-span-2 text-right font-mono text-sm tabular-nums text-[#1F1B18]">
                        {calc.incompatible ? (
                          <span className="text-xs text-[#A83232] font-sans">
                            {t('Incompatível', 'Incompatible')}
                          </span>
                        ) : (
                          formatBRL(calc.cost)
                        )}
                      </div>

                      <div className="sm:col-span-1 flex justify-end">
                        <button
                          type="button"
                          onClick={() =>
                            update({
                              ingredients: draft.ingredients.filter((_, i) => i !== index),
                            })
                          }
                          aria-label={t('Remover ingrediente', 'Quitar ingrediente')}
                          className="p-1.5 text-[#8C847B] hover:text-[#A83232] hover:bg-[#FBECEC] rounded transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            <div className="flex items-center justify-between gap-4 pt-1">
              <button
                type="button"
                onClick={handleAddIngredient}
                className="inline-flex items-center gap-1.5 text-sm font-medium text-[#5C2A35] hover:text-[#471F28] cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>{t('Adicionar ingrediente', 'Agregar ingrediente')}</span>
              </button>
              <span className="font-mono text-sm font-medium tabular-nums text-[#1F1B18]">
                Subtotal: {formatBRL(breakdown.ingredientsRawCost)}
              </span>
            </div>
          </section>

          {/* Subreceitas */}
          <section className="bg-white border border-[#E6E2DB] rounded-lg p-5 sm:p-6 space-y-4">
            <div>
              <h2 className="font-display text-lg font-semibold text-[#1F1B18]">
                {t('Subreceitas (opcional)', 'Subrecetas (opcional)')}
              </h2>
              <p className="text-xs text-[#6B645C]">
                {t(
                  'Reutilize massas, recheios ou coberturas já cadastrados. O custo é somado proporcionalmente e ciclos são bloqueados.',
                  'Reutiliza masas, rellenos o coberturas ya registrados. El costo se suma proporcionalmente y se bloquean ciclos.'
                )}
              </p>
            </div>

            {draft.subrecipes.length > 0 && (
              <div className="divide-y divide-[#E6E2DB] border-y border-[#E6E2DB]">
                {draft.subrecipes.map((line, index) => {
                  const subLine = breakdown.subrecipeLines[index];
                  return (
                    <div
                      key={`${line.recipeId}-${index}`}
                      className="py-3 grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-center"
                    >
                      <div className="sm:col-span-6">
                        <select
                          value={line.recipeId}
                          onChange={(e) => {
                            const nextList = [...draft.subrecipes];
                            nextList[index] = { ...line, recipeId: e.target.value };
                            update({ subrecipes: nextList });
                          }}
                          className="w-full h-9 px-2.5 text-sm bg-white border border-[#E6E2DB] rounded-md text-[#1F1B18]"
                        >
                          {subrecipeOptions.map(({ recipe: opt, blocked }) => (
                            <option
                              key={opt.id}
                              value={opt.id}
                              disabled={blocked && opt.id !== line.recipeId}
                            >
                              {opt.name} ({opt.yieldUnit})
                              {blocked && opt.id !== line.recipeId
                                ? t(' — criaria ciclo', ' — crearía ciclo')
                                : ''}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="sm:col-span-3 flex items-center gap-2">
                        <input
                          type="number"
                          min="0.05"
                          step="any"
                          value={line.qty || ''}
                          onChange={(e) => {
                            const nextList = [...draft.subrecipes];
                            nextList[index] = { ...line, qty: parseFloat(e.target.value) || 0 };
                            update({ subrecipes: nextList });
                          }}
                          aria-label={t('Quantidade da subreceita', 'Cantidad de la subreceta')}
                          className="w-full h-9 px-2.5 text-sm font-mono tabular-nums bg-white border border-[#E6E2DB] rounded-md text-[#1F1B18]"
                        />
                        <span className="text-xs text-[#6B645C] whitespace-nowrap">
                          {subLine?.yieldUnit || 'un'}
                        </span>
                      </div>

                      <div className="sm:col-span-2 text-right font-mono text-sm tabular-nums text-[#1F1B18]">
                        {subLine?.cycleDetected ? (
                          <span className="text-xs text-[#A83232] font-sans">
                            {t('Ciclo!', '¡Ciclo!')}
                          </span>
                        ) : (
                          formatBRL(subLine?.totalCost || 0)
                        )}
                      </div>

                      <div className="sm:col-span-1 flex justify-end">
                        <button
                          type="button"
                          onClick={() =>
                            update({
                              subrecipes: draft.subrecipes.filter((_, i) => i !== index),
                            })
                          }
                          aria-label={t('Remover subreceita', 'Quitar subreceta')}
                          className="p-1.5 text-[#8C847B] hover:text-[#A83232] hover:bg-[#FBECEC] rounded transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            <div className="flex items-center justify-between gap-4">
              <button
                type="button"
                onClick={handleAddSubrecipe}
                className="inline-flex items-center gap-1.5 text-sm font-medium text-[#5C2A35] hover:text-[#471F28] cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>{t('Adicionar subreceita', 'Agregar subreceta')}</span>
              </button>
              {breakdown.subrecipesCost > 0 && (
                <span className="font-mono text-sm font-medium tabular-nums text-[#1F1B18]">
                  Subtotal: {formatBRL(breakdown.subrecipesCost)}
                </span>
              )}
            </div>
          </section>

          {/* Embalagens */}
          <section className="bg-white border border-[#E6E2DB] rounded-lg p-5 sm:p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <h2 className="font-display text-lg font-semibold text-[#1F1B18]">
                {t('Embalagens', 'Embalajes')}
              </h2>
              <button
                type="button"
                onClick={onManageIngredients}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[#5C2A35] hover:underline underline-offset-4 self-start sm:self-auto cursor-pointer"
              >
                <Settings2 className="w-3.5 h-3.5" />
                <span>{t('Gerenciar Cadastro', 'Gestionar registro')}</span>
              </button>
            </div>

            {draft.packaging.length > 0 && (
              <div className="divide-y divide-[#E6E2DB] border-y border-[#E6E2DB]">
                {draft.packaging.map((line, index) => {
                  const pkg = data.ingredients.find((i) => i.id === line.ingredientId);
                  const calc = pkg ? calculateIngredientUnitCost(pkg, line.qty, line.unit) : { cost: 0, incompatible: false };
                  const list = packagingCatalog.length > 0 ? packagingCatalog : data.ingredients;

                  return (
                    <div
                      key={`${line.ingredientId}-${index}`}
                      className="py-3 grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-center"
                    >
                      <div className="sm:col-span-7">
                        <select
                          value={line.ingredientId}
                          onChange={(e) => {
                            const nextPkg = data.ingredients.find((i) => i.id === e.target.value);
                            const nextList = [...draft.packaging];
                            nextList[index] = {
                              ...line,
                              ingredientId: e.target.value,
                              unit: nextPkg ? nextPkg.packageUnit : line.unit,
                            };
                            update({ packaging: nextList });
                          }}
                          className="w-full h-9 px-2.5 text-sm bg-white border border-[#E6E2DB] rounded-md text-[#1F1B18]"
                        >
                          {list.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name} ({formatBRL(p.packagePrice)} / {formatQty(p.packageQty)}
                              {p.packageUnit})
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="sm:col-span-2">
                        <input
                          type="number"
                          min="0"
                          step="any"
                          value={line.qty || ''}
                          onChange={(e) => {
                            const nextList = [...draft.packaging];
                            nextList[index] = { ...line, qty: parseFloat(e.target.value) || 0 };
                            update({ packaging: nextList });
                          }}
                          aria-label={t('Quantidade de embalagem', 'Cantidad de embalaje')}
                          className="w-full h-9 px-2.5 text-sm font-mono tabular-nums bg-white border border-[#E6E2DB] rounded-md text-[#1F1B18]"
                        />
                      </div>

                      <div className="sm:col-span-2 text-right font-mono text-sm tabular-nums text-[#1F1B18]">
                        {formatBRL(calc.cost)}
                      </div>

                      <div className="sm:col-span-1 flex justify-end">
                        <button
                          type="button"
                          onClick={() =>
                            update({
                              packaging: draft.packaging.filter((_, i) => i !== index),
                            })
                          }
                          aria-label={t('Remover embalagem', 'Quitar embalaje')}
                          className="p-1.5 text-[#8C847B] hover:text-[#A83232] hover:bg-[#FBECEC] rounded transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            <div className="flex items-center justify-between gap-4">
              <button
                type="button"
                onClick={handleAddPackaging}
                className="inline-flex items-center gap-1.5 text-sm font-medium text-[#5C2A35] hover:text-[#471F28] cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>{t('Adicionar embalagem', 'Agregar embalaje')}</span>
              </button>
              <span className="font-mono text-sm font-medium tabular-nums text-[#1F1B18]">
                Subtotal: {formatBRL(breakdown.packagingCost)}
              </span>
            </div>
          </section>

          {/* Operacional + Opcionais */}
          <section className="bg-white border border-[#E6E2DB] rounded-lg p-5 sm:p-6 space-y-5">
            <h2 className="font-display text-lg font-semibold text-[#1F1B18]">
              {t('Custo operacional e ajustes opcionais', 'Costo operativo y ajustes opcionales')}
            </h2>

            <div>
              <label className="block text-xs font-medium text-[#6B645C] mb-2">
                {t(
                  'Nível operacional (gás, energia, água, equipamentos)',
                  'Nivel operativo (gas, energía, agua, equipos)'
                )}
              </label>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {(
                  [
                    { key: 'leve', label: translateOpLevel('leve', lang), rate: data.settings.operationalLevels.leve },
                    { key: 'moderada', label: translateOpLevel('moderada', lang), rate: data.settings.operationalLevels.moderada },
                    { key: 'intensa', label: translateOpLevel('intensa', lang), rate: data.settings.operationalLevels.intensa },
                    { key: 'manual', label: translateOpLevel('manual', lang), rate: draft.manualOperationalRate },
                  ] as { key: OperationalLevelKey; label: string; rate: number }[]
                ).map((opt) => {
                  const active = draft.operationalLevel === opt.key;
                  return (
                    <button
                      key={opt.key}
                      type="button"
                      onClick={() => update({ operationalLevel: opt.key })}
                      className={`p-3 rounded-md border text-left transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#F6EEF0] border-[#5C2A35] text-[#5C2A35]'
                          : 'bg-white border-[#E6E2DB] text-[#1F1B18] hover:bg-[#FAF9F7]'
                      }`}
                    >
                      <div className="text-xs font-medium">{opt.label}</div>
                      <div className="mt-0.5 font-mono text-sm font-semibold tabular-nums">
                        {formatBRL(opt.rate)}/h
                      </div>
                    </button>
                  );
                })}
              </div>

              {draft.operationalLevel === 'manual' && (
                <div className="mt-3 max-w-xs">
                  <label className="block text-xs font-medium text-[#6B645C] mb-1">
                    {t('Valor manual (R$/hora)', 'Valor manual (R$/hora)')}
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.5"
                    value={draft.manualOperationalRate}
                    onChange={(e) =>
                      update({ manualOperationalRate: parseFloat(e.target.value) || 0 })
                    }
                    className="w-full h-10 px-3 text-sm font-mono tabular-nums bg-white border border-[#E6E2DB] rounded-md text-[#1F1B18]"
                  />
                </div>
              )}
            </div>

            {/* Mão de obra desta receita */}
            <div className="pt-4 border-t border-[#E6E2DB]">
              <label className="block text-xs font-medium text-[#6B645C] mb-2">
                {t('Mão de obra desta receita', 'Mano de obra de esta receta')}
              </label>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {(
                  [
                    {
                      key: 'simples',
                      label: translateLaborLevel('simples', lang),
                      rate: data.settings.laborRates?.simples ?? getLaborRate(data.settings),
                    },
                    {
                      key: 'comum',
                      label: translateLaborLevel('comum', lang),
                      rate: data.settings.laborRates?.comum ?? getLaborRate(data.settings),
                    },
                    {
                      key: 'especial',
                      label: translateLaborLevel('especial', lang),
                      rate: data.settings.laborRates?.especial ?? getLaborRate(data.settings),
                    },
                    {
                      key: 'manual',
                      label: translateLaborLevel('manual', lang),
                      rate:
                        draft.manualLaborRate != null && Number.isFinite(draft.manualLaborRate)
                          ? draft.manualLaborRate
                          : getLaborRate(data.settings),
                    },
                  ] as { key: Exclude<LaborLevelKey, 'global'>; label: string; rate: number }[]
                ).map((opt) => {
                  const active = draft.laborLevel === opt.key;
                  return (
                    <button
                      key={opt.key}
                      type="button"
                      onClick={() =>
                        update(
                          opt.key === 'manual' && draft.manualLaborRate == null
                            ? {
                                laborLevel: 'manual',
                                manualLaborRate: Number(getLaborRate(data.settings).toFixed(2)),
                              }
                            : { laborLevel: opt.key }
                        )
                      }
                      className={`p-3 rounded-md border text-left transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#EDF6F1] border-[#1E6F4C] text-[#1E6F4C]'
                          : 'bg-white border-[#E6E2DB] text-[#1F1B18] hover:bg-[#FAF9F7]'
                      }`}
                    >
                      <div className="text-xs font-medium">{opt.label}</div>
                      <div className="mt-0.5 font-mono text-sm font-semibold tabular-nums">
                        {formatBRL(opt.rate)}/h
                      </div>
                    </button>
                  );
                })}
              </div>

              {(!draft.laborLevel || draft.laborLevel === 'global') && (
                <p className="mt-2 text-xs text-[#6B645C]">
                  {t(
                    `Esta receita usa a tarifa global atual (${formatBRL(getLaborRate(data.settings))}/h). Selecione uma opção acima para definir uma tarifa individual.`,
                    `Esta receta usa la tarifa global actual (${formatBRL(getLaborRate(data.settings))}/h). Selecciona una opción arriba para definir una tarifa individual.`
                  )}
                </p>
              )}

              {draft.laborLevel === 'manual' && (
                <div className="mt-3 max-w-xs">
                  <label className="block text-xs font-medium text-[#6B645C] mb-1">
                    {t(
                      'Valor da mão de obra nesta receita (R$/h)',
                      'Valor de la mano de obra en esta receta (R$/h)'
                    )}
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.5"
                    value={draft.manualLaborRate ?? 0}
                    onChange={(e) =>
                      update({ manualLaborRate: parseFloat(e.target.value) || 0 })
                    }
                    className="w-full h-10 px-3 text-sm font-mono tabular-nums bg-white border border-[#E6E2DB] rounded-md text-[#1F1B18]"
                  />
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2 border-t border-[#E6E2DB]">
              <div>
                <label className="block text-xs font-medium text-[#6B645C] mb-1">
                  {t('Perda / desperdício (%)', 'Merma / desperdicio (%)')}
                </label>
                <input
                  type="number"
                  min="0"
                  max="100"
                  step="0.5"
                  value={draft.wastePercent || 0}
                  onChange={(e) => update({ wastePercent: parseFloat(e.target.value) || 0 })}
                  className="w-full h-10 px-3 text-sm font-mono tabular-nums bg-white border border-[#E6E2DB] rounded-md text-[#1F1B18]"
                />
                <span className="mt-1 block text-[11px] text-[#8C847B]">
                  {t('Sobre ingredientes e subreceitas', 'Sobre ingredientes y subrecetas')}
                </span>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#6B645C] mb-1">
                  {t(`Entrega por ${draft.yieldUnit} (R$)`, `Envío por ${draft.yieldUnit} (R$)`)}
                </label>
                <input
                  type="number"
                  min="0"
                  step="0.1"
                  value={draft.deliveryCostPerUnit || 0}
                  onChange={(e) =>
                    update({ deliveryCostPerUnit: parseFloat(e.target.value) || 0 })
                  }
                  className="w-full h-10 px-3 text-sm font-mono tabular-nums bg-white border border-[#E6E2DB] rounded-md text-[#1F1B18]"
                />
                <span className="mt-1 block text-[11px] text-[#8C847B]">
                  {t('Abatido no lucro líquido', 'Descontado de la ganancia neta')}
                </span>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#6B645C] mb-1">
                  {t('Taxa de pagamento (%)', 'Comisión de pago (%)')}
                </label>
                <input
                  type="number"
                  min="0"
                  max="50"
                  step="0.1"
                  value={draft.paymentFeePercent || 0}
                  onChange={(e) =>
                    update({ paymentFeePercent: parseFloat(e.target.value) || 0 })
                  }
                  className="w-full h-10 px-3 text-sm font-mono tabular-nums bg-white border border-[#E6E2DB] rounded-md text-[#1F1B18]"
                />
                <span className="mt-1 block text-[11px] text-[#8C847B]">
                  {t('Cartão / maquininha / app', 'Tarjeta / posnet / app')}
                </span>
              </div>
            </div>
          </section>

          {/* Percentual de lucro da receita + Preços atuais */}
          <section className="bg-white border border-[#E6E2DB] rounded-lg p-5 sm:p-6 space-y-5">
            <div className="space-y-2">
              <h2 className="font-display text-lg font-semibold text-[#1F1B18]">
                {t('Lucro desejado e preços praticados', 'Ganancia deseada y precios actuales')}
              </h2>
              <p className="text-xs text-[#6B645C]">
                {t(
                  'O percentual de lucro é escolhido por receita e aplicado somente sobre o custo direto (ingredientes + embalagens + operacional). A mão de obra NÃO entra no custo — ela sai do lucro.',
                  'El porcentaje de ganancia se elige por receta y se aplica únicamente sobre el costo directo (ingredientes + embalajes + operativo). La mano de obra NO entra en el costo — sale de la ganancia.'
                )}
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 items-end p-4 rounded-md bg-[#FAF9F7] border border-[#E6E2DB]">
              <div>
                <label
                  htmlFor="recipe-profit-percent"
                  className="block text-xs font-semibold text-[#5C2A35] mb-1"
                >
                  {t('Lucro sobre custo direto (%)', 'Ganancia sobre costo directo (%)')}
                </label>
                <div className="relative">
                  <input
                    id="recipe-profit-percent"
                    type="number"
                    min="0"
                    max="2000"
                    step="5"
                    value={draft.profitPercent ?? 70}
                    onChange={(e) => {
                      const val = parseFloat(e.target.value);
                      update({
                        profitPercent: Number.isFinite(val) ? Math.max(0, val) : 0,
                      });
                    }}
                    className="w-full h-10 px-3 pr-8 text-sm font-mono font-semibold tabular-nums bg-white border border-[#5C2A35]/40 focus:border-[#5C2A35] rounded-md text-[#1F1B18]"
                  />
                  <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs font-mono text-[#6B645C]">
                    %
                  </span>
                </div>
              </div>

              <div>
                <div className="text-xs text-[#6B645C] mb-1">
                  {t('Preço sugerido', 'Precio sugerido')} (+{formatQty(breakdown.chosenProfitPercent)}%)
                </div>
                <div className="h-10 px-3 flex items-center rounded-md bg-white border border-[#E6E2DB] font-mono text-base font-semibold text-[#5C2A35] tabular-nums">
                  {formatBRL(breakdown.suggestedPrice)}/{draft.yieldUnit}
                </div>
              </div>

              <div>
                <div className="text-xs text-[#6B645C] mb-1">
                  {t('Lucro unit. / Sobra após MO', 'Ganancia unit. / Resta tras MO')}
                </div>
                <div className="h-10 px-3 flex items-center justify-between gap-2 rounded-md bg-white border border-[#E6E2DB] font-mono text-xs tabular-nums">
                  <span className="font-semibold text-[#17573B]">
                    {formatBRL(breakdown.suggestedProfitUnit)}
                  </span>
                  <span className="text-[#8C847B]">→</span>
                  <span
                    className={`font-semibold ${
                      breakdown.suggestedLeftoverUnit >= 0 ? 'text-[#1E6F4C]' : 'text-[#A83232]'
                    }`}
                  >
                    {formatBRL(breakdown.suggestedLeftoverUnit)}
                  </span>
                </div>
              </div>

              <div className="sm:col-span-3 flex flex-wrap items-center gap-1.5 pt-1">
                <span className="text-[11px] text-[#6B645C] mr-1">
                  {t('Atalhos (% sobre custo direto):', 'Atajos (% sobre costo directo):')}
                </span>
                {[50, 70, 100, 150, 200].map((pct) => {
                  const active = Math.abs((draft.profitPercent ?? 70) - pct) < 0.001;
                  return (
                    <button
                      key={pct}
                      type="button"
                      onClick={() => update({ profitPercent: pct })}
                      className={`px-2.5 py-1 text-xs font-mono rounded border transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#5C2A35] border-[#5C2A35] text-white font-semibold'
                          : 'bg-white border-[#E6E2DB] text-[#1F1B18] hover:border-[#5C2A35]'
                      }`}
                    >
                      {pct}%
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
              <div>
                <label className="block text-xs font-medium text-[#6B645C] mb-1">
                  {t(
                    `Varejo atual — cliente final (R$/${draft.yieldUnit})`,
                    `Minorista actual — cliente final (R$/${draft.yieldUnit})`
                  )}
                </label>
                <input
                  type="number"
                  min="0"
                  step="0.1"
                  value={draft.currentRetailPrice || ''}
                  onChange={(e) =>
                    update({ currentRetailPrice: parseFloat(e.target.value) || 0 })
                  }
                  placeholder="0,00"
                  className="w-full h-10 px-3 text-sm font-mono tabular-nums bg-white border border-[#E6E2DB] rounded-md text-[#1F1B18]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#6B645C] mb-1">
                  {t(
                    `Atacado atual — revendedores (R$/${draft.yieldUnit})`,
                    `Mayorista actual — revendedores (R$/${draft.yieldUnit})`
                  )}
                </label>
                <input
                  type="number"
                  min="0"
                  step="0.1"
                  value={draft.currentWholesalePrice || ''}
                  onChange={(e) =>
                    update({ currentWholesalePrice: parseFloat(e.target.value) || 0 })
                  }
                  placeholder="0,00"
                  className="w-full h-10 px-3 text-sm font-mono tabular-nums bg-white border border-[#E6E2DB] rounded-md text-[#1F1B18]"
                />
              </div>
            </div>
          </section>

          {/* Modo de preparo e Observações */}
          <section className="bg-white border border-[#E6E2DB] rounded-lg p-5 sm:p-6 space-y-4">
            <h2 className="font-display text-lg font-semibold text-[#1F1B18]">
              {t('Modo de preparo e observações', 'Preparación y notas')}
            </h2>
            <div>
              <label className="block text-xs font-medium text-[#6B645C] mb-1">
                {t('Modo de preparo (exibido na Ficha técnica)', 'Preparación (se muestra en la Ficha técnica)')}
              </label>
              <textarea
                rows={5}
                value={draft.instructions}
                onChange={(e) => update({ instructions: e.target.value })}
                placeholder={t(
                  'Descreva o passo a passo, temperatura do forno, ponto ideal...',
                  'Describe el paso a paso, temperatura del horno, punto ideal...'
                )}
                className="w-full p-3 text-sm bg-white border border-[#E6E2DB] rounded-md text-[#1F1B18] leading-relaxed"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#6B645C] mb-1">
                {t('Observações internas (validade, conservação, dicas)', 'Notas internas (vencimiento, conservación, consejos)')}
              </label>
              <textarea
                rows={3}
                value={draft.notes}
                onChange={(e) => update({ notes: e.target.value })}
                placeholder={t(
                  'Validade, peso por unidade, cuidados no transporte...',
                  'Vencimiento, peso por unidad, cuidados en el transporte...'
                )}
                className="w-full p-3 text-sm bg-white border border-[#E6E2DB] rounded-md text-[#1F1B18] leading-relaxed"
              />
            </div>
          </section>
        </div>

        {/* Sticky Live Pricing Panel */}
        <aside className="lg:col-span-5 xl:col-span-4 lg:sticky lg:top-24 space-y-5">
          <div className="bg-white border border-[#E6E2DB] rounded-lg p-5 sm:p-6 space-y-5">
            {/* 1. Custo direto (SEM mão de obra) */}
            <div className="flex items-baseline justify-between gap-2 pb-4 border-b border-[#E6E2DB]">
              <div>
                <div className="text-xs font-medium text-[#6B645C]">
                  {t('Custo direto por', 'Costo directo por')} {draft.yieldUnit}
                </div>
                <div className="mt-1 font-mono text-3xl font-semibold text-[#1F1B18] tabular-nums">
                  {formatBRL(breakdown.directUnitCost)}
                </div>
                <div className="mt-0.5 text-[11px] text-[#8C847B]">
                  {t('Sem mão de obra', 'Sin mano de obra')}
                </div>
              </div>
              <div className="text-right">
                <div className="text-xs text-[#6B645C]">{t('Direto do lote', 'Directo del lote')}</div>
                <div className="mt-1 font-mono text-base font-semibold text-[#1F1B18] tabular-nums">
                  {formatBRL(breakdown.directBatchCost)}
                </div>
              </div>
            </div>

            {/* Direct Cost distribution bar (no labor inside!) */}
            <div className="space-y-2.5">
              <div className="h-2.5 w-full rounded-full overflow-hidden flex bg-[#F3F0EB]">
                {costSegments.map((seg) => {
                  const pct = (seg.value / totalCostForShare) * 100;
                  if (pct <= 0) return null;
                  return (
                    <div
                      key={seg.label}
                      className={`${seg.color} h-full`}
                      style={{ width: `${pct}%` }}
                      title={`${seg.label}: ${formatBRL(seg.value)}`}
                    />
                  );
                })}
              </div>

              <div className="space-y-1.5 text-sm">
                <div className="flex justify-between">
                  <span className="text-[#6B645C] flex items-center gap-2">
                    <span className="w-2 h-2 rounded-sm bg-[#5C2A35]" />
                    {t('Ingredientes', 'Ingredientes')}
                    {breakdown.subrecipesCost > 0 ? t(' + subreceitas', ' + subrecetas') : ''}
                  </span>
                  <span className="font-mono tabular-nums text-[#1F1B18]">
                    {formatBRL(breakdown.ingredientsRawCost + breakdown.subrecipesCost)}
                  </span>
                </div>
                {breakdown.wasteCost > 0 && (
                  <div className="flex justify-between text-xs pl-4 text-[#8C847B]">
                    <span>{t('Perda', 'Merma')} ({formatQty(draft.wastePercent)}%)</span>
                    <span className="font-mono tabular-nums">
                      +{formatBRL(breakdown.wasteCost)}
                    </span>
                  </div>
                )}
                <div className="flex justify-between">
                  <span className="text-[#6B645C] flex items-center gap-2">
                    <span className="w-2 h-2 rounded-sm bg-[#9A6B25]" />
                    {t('Embalagens', 'Embalajes')}
                  </span>
                  <span className="font-mono tabular-nums text-[#1F1B18]">
                    {formatBRL(breakdown.packagingCost)}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#6B645C] flex items-center gap-2">
                    <span className="w-2 h-2 rounded-sm bg-[#6B645C]" />
                    {t('Operacional', 'Operativo')} ({formatBRL(breakdown.operationalRatePerHour)}/h)
                  </span>
                  <span className="font-mono tabular-nums text-[#1F1B18]">
                    {formatBRL(breakdown.operationalCost)}
                  </span>
                </div>
              </div>

              {/* Preço sugerido e separação da MO */}
              <div className="p-3.5 rounded-md bg-[#FAF9F7] border border-[#E6E2DB] space-y-1.5 text-xs">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="font-semibold text-[#5C2A35]">
                    {t('Preço sugerido', 'Precio sugerido')} (+{formatQty(breakdown.chosenProfitPercent)}%)
                  </span>
                  <span className="font-mono text-base font-semibold text-[#5C2A35] tabular-nums">
                    {formatBRL(breakdown.suggestedPrice)}/{draft.yieldUnit}
                  </span>
                </div>
                <div className="flex justify-between gap-2 text-[#17573B] font-medium">
                  <span>{t('Lucro (no bolso)', 'Ganancia (en el bolsillo)')}</span>
                  <span className="font-mono tabular-nums">
                    {formatBRL(breakdown.suggestedProfitUnit)}/{draft.yieldUnit}
                  </span>
                </div>
                <div className="flex justify-between gap-2 text-[#6B645C]">
                  <span>
                    {t('Sua mão de obra (estimada)', 'Tu mano de obra (estimada)')}
                  </span>
                  <span className="font-mono tabular-nums">
                    −{formatBRL(breakdown.laborUnitCost)}/{draft.yieldUnit}
                  </span>
                </div>
                <div className="pt-1.5 border-t border-dashed border-[#E6E2DB] flex justify-between gap-2 font-semibold">
                  <span className="text-[#1F1B18]">
                    {t('Sobra depois da sua MO', 'Resta después de tu MO')}
                  </span>
                  <span
                    className={`font-mono tabular-nums ${
                      breakdown.suggestedLeftoverUnit >= 0 ? 'text-[#1E6F4C]' : 'text-[#A83232]'
                    }`}
                  >
                    {formatBRL(breakdown.suggestedLeftoverUnit)}/{draft.yieldUnit}
                  </span>
                </div>
                <div className="text-[10px] text-[#8C847B] pt-0.5">
                  {t(
                    `Lote: lucro ${formatBRL(breakdown.suggestedProfitBatch)} − MO ${formatBRL(breakdown.laborCost)} (${formatBRL(breakdown.laborRatePerHour)}/h) = sobra ${formatBRL(breakdown.suggestedLeftoverBatch)}`,
                    `Lote: ganancia ${formatBRL(breakdown.suggestedProfitBatch)} − MO ${formatBRL(breakdown.laborCost)} (${formatBRL(breakdown.laborRatePerHour)}/h) = resta ${formatBRL(breakdown.suggestedLeftoverBatch)}`
                  )}
                </div>
              </div>
            </div>

            {/* Panorama por percentual sobre custo direto */}
            <div className="pt-4 border-t border-[#E6E2DB] space-y-2.5">
              <div>
                <h3 className="text-sm font-semibold text-[#1F1B18]">
                  {t('Panorama por percentual', 'Panorama por porcentaje')}
                </h3>
                <p className="text-[11px] text-[#6B645C] mt-0.5">
                  {t(
                    'Percentual aplicado sobre o custo direto (sem mão de obra). Clique para usar na receita.',
                    'Porcentaje aplicado sobre el costo directo (sin mano de obra). Haz clic para usar en la receta.'
                  )}
                </p>
              </div>

              <div className="space-y-1.5">
                {breakdown.suggestedTiers.map((tier) => (
                  <button
                    key={tier.marginPercent}
                    type="button"
                    onClick={() => update({ profitPercent: tier.marginPercent })}
                    className={`w-full text-left px-3 py-2 rounded-md border transition-colors cursor-pointer flex items-center justify-between gap-2 text-xs ${
                      tier.isChosen
                        ? 'bg-[#F6EEF0] border-[#5C2A35] ring-1 ring-[#5C2A35]/20'
                        : 'bg-white border-[#E6E2DB] hover:bg-[#FAF9F7]'
                    }`}
                  >
                    <div>
                      <div className="flex items-center gap-1.5">
                        <span
                          className={`font-mono font-semibold tabular-nums ${
                            tier.isChosen ? 'text-[#5C2A35]' : 'text-[#1F1B18]'
                          }`}
                        >
                          {formatQty(tier.marginPercent)}%
                        </span>
                        {tier.isChosen && (
                          <span className="text-[10px] font-semibold uppercase tracking-wide text-[#5C2A35]">
                            {t('escolhido', 'elegido')}
                          </span>
                        )}
                      </div>
                      <div className="text-[10px] text-[#8C847B] font-mono tabular-nums">
                        {t('Sobra/un:', 'Resta/un:')}{' '}
                        <span
                          className={
                            tier.leftoverPerUnit >= 0 ? 'text-[#1E6F4C]' : 'text-[#A83232]'
                          }
                        >
                          {formatBRL(tier.leftoverPerUnit)}
                        </span>
                      </div>
                    </div>
                    <div className="text-right font-mono tabular-nums">
                      <div className="font-semibold text-[#1F1B18]">
                        {formatBRL(tier.perUnit)}
                      </div>
                      <div className="text-[10px] text-[#17573B]">
                        {t('Lucro', 'Ganancia')} {formatBRL(tier.profitPerUnit)}
                      </div>
                    </div>
                  </button>
                ))}
              </div>

              {(draft.deliveryCostPerUnit > 0 || draft.paymentFeePercent > 0) && (
                <div className="pt-1 text-[11px] text-[#6B645C] space-y-1">
                  <p className="font-medium text-[#1F1B18]">
                    {t('Com entrega', 'Con envío')} ({formatBRL(draft.deliveryCostPerUnit)}) {t('e taxa', 'y comisión')} ({formatQty(draft.paymentFeePercent)}%):
                  </p>
                  <div className="flex flex-wrap gap-x-3 gap-y-0.5 font-mono tabular-nums">
                    {breakdown.suggestedTiers.map((tier) => (
                      <span
                        key={tier.marginPercent}
                        className={tier.isChosen ? 'font-semibold text-[#5C2A35]' : ''}
                      >
                        {formatQty(tier.marginPercent)}%: {formatBRL(tier.perUnitWithFees)}/un
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Retail & Wholesale Comparison (each with its own profit, MO deduction, and leftover) */}
            {(breakdown.retail || breakdown.wholesale) && (
              <div className="pt-4 border-t border-[#E6E2DB] space-y-3">
                <h3 className="text-sm font-semibold text-[#1F1B18]">
                  {t('Varejo e atacado atuais', 'Minorista y mayorista actuales')}
                </h3>

                {[
                  {
                    id: 'varejo' as const,
                    label: t('Varejo', 'Minorista'),
                    comp: breakdown.retail,
                    batch: computeRecipeBatchFinancials(draft, breakdown, 'varejo'),
                  },
                  {
                    id: 'atacado' as const,
                    label: t('Atacado', 'Mayorista'),
                    comp: breakdown.wholesale,
                    batch: computeRecipeBatchFinancials(draft, breakdown, 'atacado'),
                  },
                ].map(
                  ({ id, label, comp, batch }) =>
                    comp && (
                      <div
                        key={id}
                        className={`p-3 rounded-md border space-y-1.5 text-xs ${
                          batch.scenarios.pessimisticUncovered
                            ? batch.scenarios.directCostUncovered || batch.scenarios.realisticUncovered
                              ? 'bg-[#FDF4F4] border-[#E5BABA]'
                              : 'bg-[#FBF4E7]/70 border-[#E6D0A7]'
                            : 'bg-[#FAF9F7] border-[#E6E2DB]'
                        }`}
                      >
                        <div className="flex items-baseline justify-between">
                          <span className="font-semibold text-[#1F1B18]">{label}</span>
                          <span className="font-mono font-semibold text-sm text-[#1F1B18] tabular-nums">
                            {formatBRL(comp.price)}/{draft.yieldUnit}
                          </span>
                        </div>
                        <div className="flex justify-between text-[#17573B] font-medium">
                          <span>{t('Lucro (no bolso)/un', 'Ganancia (bolsillo)/un')}</span>
                          <span
                            className={`font-mono font-semibold tabular-nums ${
                              comp.profitAfterDirect >= 0 ? 'text-[#17573B]' : 'text-[#A83232]'
                            }`}
                          >
                            {formatBRL(comp.profitAfterDirect)} ({formatPercent(comp.markupOnCostPercent)})
                          </span>
                        </div>
                        <div className="flex justify-between text-[#6B645C]">
                          <span>{t('Sua MO estimada/un', 'Tu MO estimada/un')}</span>
                          <span className="font-mono tabular-nums">
                            −{formatBRL(comp.laborCostUnit)}
                          </span>
                        </div>
                        <div className="pt-1 border-t border-dashed border-[#E6E2DB] flex justify-between font-semibold">
                          <span className="text-[#1F1B18]">
                            {t('Sobra após MO/un', 'Resta tras MO/un')}
                          </span>
                          <span
                            className={`font-mono tabular-nums ${
                              comp.leftoverAfterLabor >= 0 ? 'text-[#1E6F4C]' : 'text-[#A83232]'
                            }`}
                          >
                            {formatBRL(comp.leftoverAfterLabor)}
                          </span>
                        </div>
                        {(comp.paymentFeeAmount > 0 || draft.deliveryCostPerUnit > 0) && (
                          <div className="flex justify-between text-[11px] text-[#8C847B]">
                            <span>{t('Taxas + entrega/un', 'Comisiones + envío/un')}</span>
                            <span className="font-mono tabular-nums">
                              −{formatBRL(comp.paymentFeeAmount + draft.deliveryCostPerUnit)}
                            </span>
                          </div>
                        )}
                        {batch.scenarios.pessimisticUncovered && (
                          <div className="pt-1 flex items-start gap-1 text-[11px] text-[#8C2323]">
                            <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                            <span>
                              {t('Não cobre MO pessimista. Mín.:', 'No cubre MO pesimista. Mín.:')}{' '}
                              <strong className="font-mono tabular-nums">
                                {formatBRL(batch.scenarios.minUnitPriceForPessimistic)}/{draft.yieldUnit}
                              </strong>
                            </span>
                          </div>
                        )}
                      </div>
                    )
                )}

                {batchFinancials.hasSalePrice && (
                  <div className="pt-2 space-y-2">
                    <div className="text-xs font-semibold text-[#1F1B18]">
                      {t('Cenários de MO · lote', 'Escenarios de MO · lote')} ({formatQty(draft.yieldQty)} {draft.yieldUnit} ·{' '}
                      {translateChannelLabel(batchFinancials.channelLabel, lang)})
                    </div>
                    <div className="px-3 py-2 bg-[#EAF4EF] border border-[#BCDCC9] rounded-md flex items-baseline justify-between gap-2 text-xs">
                      <span className="font-semibold text-[#17573B]">
                        {t('Lucro = no bolso (MO + sobra)', 'Ganancia = bolsillo (MO + resta)')}
                      </span>
                      <span
                        className={`font-mono font-semibold text-sm tabular-nums ${
                          batchFinancials.totalGainWithLabor >= 0
                            ? 'text-[#17573B]'
                            : 'text-[#A83232]'
                        }`}
                      >
                        {formatBRL(batchFinancials.totalGainWithLabor)}
                      </span>
                    </div>
                    <div className="border border-[#E6E2DB] rounded-md divide-y divide-[#E6E2DB] text-xs overflow-hidden">
                      {batchFinancials.scenarios.list.map((sc) => {
                        const uncovered = !sc.coversLabor;
                        const severe =
                          uncovered &&
                          (sc.key !== 'pessimista' ||
                            batchFinancials.scenarios.realisticUncovered ||
                            batchFinancials.scenarios.directCostUncovered);
                        return (
                          <div
                            key={sc.key}
                            className={`px-3 py-2 flex items-center justify-between gap-2 ${
                              uncovered
                                ? severe
                                  ? 'bg-[#FDF4F4]'
                                  : 'bg-[#FBF4E7]/70'
                                : 'bg-white'
                            }`}
                          >
                            <div>
                              <span className="font-medium text-[#1F1B18]">
                                {translateScenarioLabel(sc.key, sc.label, lang)}
                              </span>
                              <span className="ml-1 font-mono text-[11px] text-[#8C847B]">
                                {sc.deltaLabel}
                              </span>
                              <div className="font-mono text-[10px] text-[#8C847B] tabular-nums">
                                {t('MO descontada:', 'MO descontada:')} −{formatBRL(sc.laborCost)}
                              </div>
                            </div>
                            <div className="text-right">
                              <div
                                className={`font-mono font-semibold tabular-nums ${
                                  sc.leftover >= 0 ? 'text-[#1E6F4C]' : 'text-[#A83232]'
                                }`}
                              >
                                {formatBRL(sc.leftover)}
                              </div>
                              <div
                                className={`text-[10px] ${
                                  sc.coversLabor
                                    ? 'text-[#1E6F4C]'
                                    : severe
                                      ? 'text-[#A83232]'
                                      : 'text-[#7A5318]'
                                }`}
                              >
                                {sc.coversLabor
                                  ? t('Sobra após MO', 'Resta tras MO')
                                  : t('Não cobre MO', 'No cubre MO')}
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    {batchFinancials.scenarios.pessimisticUncovered && (
                      <div
                        className={`flex items-start gap-1.5 px-3 py-2 rounded-md text-xs leading-relaxed border ${
                          batchFinancials.scenarios.directCostUncovered ||
                          batchFinancials.scenarios.realisticUncovered
                            ? 'bg-[#FBECEC] border-[#E5BABA] text-[#8C2323]'
                            : 'bg-[#FBF4E7] border-[#E6D0A7] text-[#7A5318]'
                        }`}
                      >
                        <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                        <span>
                          {batchFinancials.scenarios.directCostUncovered
                            ? t('Não cobre nem o custo direto certo.', 'No cubre ni el costo directo cierto.')
                            : batchFinancials.scenarios.realisticUncovered
                              ? t(
                                  'O lucro não cobre a MO nos cenários realista e pessimista.',
                                  'La ganancia no cubre la MO en los escenarios realista y pesimista.'
                                )
                              : t(
                                  'No cenário pessimista (+30%), o lucro não cobre toda a sua MO.',
                                  'En el escenario pesimista (+30%), la ganancia no cubre toda tu MO.'
                                )}{' '}
                          {t('Mínimo para cobrir:', 'Mínimo para cubrir:')}{' '}
                          <strong className="font-mono tabular-nums">
                            {formatBRL(batchFinancials.scenarios.minUnitPriceForPessimistic)}/
                            {draft.yieldUnit}
                          </strong>
                          .
                        </span>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
