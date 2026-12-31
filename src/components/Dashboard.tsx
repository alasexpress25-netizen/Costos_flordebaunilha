import {
  AlertTriangle,
  ChefHat,
  Copy,
  FileText,
  Pencil,
  Search,
  Trash2,
  UtensilsCrossed,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  calculateRecipeBreakdown,
  formatBRL,
  formatPercent,
  formatQty,
  getLaborRate,
} from '../lib/calc';
import {
  translateCategory,
  translateOpLevel,
  useI18n,
} from '../lib/i18n';
import { computeRecipeBatchFinancials, formatBRLRange } from '../lib/production';
import type { AppData, Recipe, RecipeCostBreakdown } from '../types';

interface DashboardProps {
  data: AppData;
  onEditRecipe: (recipeId: string) => void;
  onViewSheet: (recipeId: string) => void;
  onProduceRecipe: (recipe: Recipe) => void;
  onDuplicateRecipe: (recipeId: string) => void;
  onDeleteRecipe: (recipeId: string) => void;
  onNewRecipe: () => void;
  onGoToIngredients: () => void;
}

type RecipeFilter = 'all' | 'final' | 'subrecipe';

export function Dashboard({
  data,
  onEditRecipe,
  onViewSheet,
  onProduceRecipe,
  onDuplicateRecipe,
  onDeleteRecipe,
  onNewRecipe,
  onGoToIngredients,
}: DashboardProps) {
  const { lang, t } = useI18n();
  const [filter, setFilter] = useState<RecipeFilter>('all');
  const [search, setSearch] = useState('');

  const breakdownMap = useMemo(() => {
    const map = new Map<string, RecipeCostBreakdown>();
    for (const r of data.recipes) {
      map.set(r.id, calculateRecipeBreakdown(r, data.ingredients, data.recipes, data.settings));
    }
    return map;
  }, [data]);

  const filteredRecipes = useMemo(() => {
    const q = search.trim().toLowerCase();
    return data.recipes.filter((r) => {
      if (filter === 'final' && r.isSubrecipe) return false;
      if (filter === 'subrecipe' && !r.isSubrecipe) return false;
      if (
        q &&
        !r.name.toLowerCase().includes(q) &&
        !r.category.toLowerCase().includes(q) &&
        !translateCategory(r.category, lang).toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [data.recipes, filter, search, lang]);

  const stats = useMemo(() => {
    const finalRecipes = data.recipes.filter((r) => !r.isSubrecipe);
    const subrecipes = data.recipes.filter((r) => r.isSubrecipe);
    const retailMargins = finalRecipes
      .map((r) => breakdownMap.get(r.id)?.retail?.netMarginOnPricePercent)
      .filter((v): v is number => typeof v === 'number');
    const avgNetMargin =
      retailMargins.length > 0
        ? retailMargins.reduce((a, b) => a + b, 0) / retailMargins.length
        : 0;

    return {
      finalCount: finalRecipes.length,
      subCount: subrecipes.length,
      ingredientsCount: data.ingredients.length,
      laborRate: getLaborRate(data.settings),
      avgNetMargin,
      hasExamples: data.recipes.some((r) => r.isExample),
    };
  }, [data, breakdownMap]);

  return (
    <div className="space-y-8">
      {/* Page Heading */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl sm:text-[34px] font-semibold tracking-tight text-[#1F1B18] leading-tight">
            {t('Painel de Precificação', 'Panel de Precios')}
          </h1>
          <p className="mt-1.5 text-sm text-[#6B645C] max-w-2xl">
            {t(
              'Custos atualizados automaticamente a partir dos ingredientes, embalagens, subreceitas e hora de trabalho.',
              'Costos actualizados automáticamente a partir de los ingredientes, embalajes, subrecetas y hora de trabajo.'
            )}
          </p>
        </div>

        <button
          type="button"
          onClick={onGoToIngredients}
          className="text-sm font-medium text-[#5C2A35] hover:underline underline-offset-4 whitespace-nowrap shrink-0 self-start sm:self-auto cursor-pointer"
        >
          {t('Atualizar preços de ingredientes →', 'Actualizar precios de ingredientes →')}
        </button>
      </div>

      {stats.hasExamples && (
        <div className="px-4 py-3 bg-[#FBF4E7] border border-[#E6D0A7] rounded-md text-xs sm:text-sm text-[#7A5318]">
          {t(
            'Os dados iniciais (brigadeiro, torta, donut base, fornecedores e preços) são ',
            'Los datos iniciales (brigadeiro, torta, donut base, proveedores y precios) son '
          )}
          <strong>{t('exemplos fictícios para testar', 'ejemplos ficticios para probar')}</strong>
          {t(
            ' o cálculo. Edite ou substitua pelos seus valores reais quando quiser.',
            ' el cálculo. Edítalos o reemplázalos por tus valores reales cuando quieras.'
          )}
        </div>
      )}

      {/* KPI Summary Strip */}
      <section
        aria-label={t('Resumo da confeitaria', 'Resumen de la pastelería')}
        className="bg-white border border-[#E6E2DB] rounded-lg grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 divide-x-0 lg:divide-x divide-[#E6E2DB]"
      >
        <div className="p-5 sm:p-6">
          <div className="text-xs font-medium text-[#6B645C]">
            {t('Receitas finais', 'Recetas finales')}
          </div>
          <div className="mt-2 font-mono text-2xl font-semibold text-[#1F1B18] tabular-nums">
            {stats.finalCount}
          </div>
          <div className="mt-1 text-xs text-[#8C847B]">
            {stats.subCount}{' '}
            {stats.subCount === 1
              ? t('subreceita base', 'subreceta base')
              : t('subreceitas base', 'subrecetas base')}
          </div>
        </div>

        <div className="p-5 sm:p-6">
          <div className="text-xs font-medium text-[#6B645C]">
            {t('Itens cadastrados', 'Ítems registrados')}
          </div>
          <div className="mt-2 font-mono text-2xl font-semibold text-[#1F1B18] tabular-nums">
            {stats.ingredientsCount}
          </div>
          <div className="mt-1 text-xs text-[#8C847B]">
            {t('Ingredientes e embalagens', 'Ingredientes y embalajes')}
          </div>
        </div>

        <div className="p-5 sm:p-6 border-t lg:border-t-0 border-[#E6E2DB]">
          <div className="text-xs font-medium text-[#6B645C]">
            {t('Hora de trabalho', 'Hora de trabajo')}
          </div>
          <div className="mt-2 font-mono text-2xl font-semibold text-[#1F1B18] tabular-nums">
            {formatBRL(stats.laborRate)}
          </div>
          <div className="mt-1 text-xs text-[#8C847B]">
            {t('Meta', 'Meta')} {formatBRL(data.settings.desiredMonthlyIncome)}
            {t('/mês', '/mes')}
          </div>
        </div>

        <div className="p-5 sm:p-6 border-t lg:border-t-0 border-[#E6E2DB]">
          <div className="text-xs font-medium text-[#6B645C]">
            {t('Margem média de lucro', 'Margen promedio de ganancia')}
          </div>
          <div className="mt-2 font-mono text-2xl font-semibold text-[#1E6F4C] tabular-nums">
            {formatPercent(stats.avgNetMargin)}
          </div>
          <div className="mt-1 text-xs text-[#8C847B]">
            {t('Lucro sobre varejo (sem MO no custo)', 'Ganancia sobre minorista (sin MO en costo)')}
          </div>
        </div>
      </section>

      {/* Filter & Search Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div
          className="inline-flex items-center p-1 bg-[#F3F0EB] rounded-md self-start"
          role="tablist"
          aria-label={t('Filtrar receitas', 'Filtrar recetas')}
        >
          {(
            [
              { id: 'all', label: `${t('Todas', 'Todas')} (${data.recipes.length})` },
              { id: 'final', label: `${t('Finais', 'Finales')} (${stats.finalCount})` },
              { id: 'subrecipe', label: `${t('Subreceitas', 'Subrecetas')} (${stats.subCount})` },
            ] as { id: RecipeFilter; label: string }[]
          ).map((tab) => {
            const active = filter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setFilter(tab.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-white text-[#1F1B18] shadow-xs'
                    : 'text-[#6B645C] hover:text-[#1F1B18]'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="w-4 h-4 text-[#8C847B] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t('Buscar receita ou categoria...', 'Buscar receta o categoría...')}
            className="w-full h-10 pl-9 pr-3 text-sm bg-white border border-[#E6E2DB] rounded-md text-[#1F1B18] placeholder:text-[#8C847B] focus:border-[#5C2A35]"
          />
        </div>
      </div>

      {/* Empty State */}
      {filteredRecipes.length === 0 ? (
        <div className="bg-white border border-[#E6E2DB] rounded-lg px-6 py-16 text-center">
          <UtensilsCrossed className="w-8 h-8 text-[#8C847B] mx-auto" />
          <h2 className="mt-3 font-display text-xl font-medium text-[#1F1B18]">
            {t('Nenhuma receita encontrada', 'No se encontraron recetas')}
          </h2>
          <p className="mt-1 text-sm text-[#6B645C]">
            {t(
              'Ajuste a busca ou cadastre uma nova receita para calcular custos e preços sugeridos.',
              'Ajusta la búsqueda o registra una nueva receta para calcular costos y precios sugeridos.'
            )}
          </p>
          <button
            type="button"
            onClick={onNewRecipe}
            className="mt-5 px-4 py-2 text-sm font-medium text-white bg-[#5C2A35] hover:bg-[#471F28] rounded-md transition-colors cursor-pointer"
          >
            {t('Criar primeira receita', 'Crear primera receta')}
          </button>
        </div>
      ) : (
        /* Recipe Cards Grid */
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
          {filteredRecipes.map((recipe) => {
            const b = breakdownMap.get(recipe.id)!;
            const chosenPctLabel = formatQty(b.chosenProfitPercent);
            const retailBatch = computeRecipeBatchFinancials(recipe, b, 'varejo');
            const wholesaleBatch = computeRecipeBatchFinancials(recipe, b, 'atacado');
            const channels = [
              { id: 'varejo' as const, label: t('Varejo', 'Minorista'), data: retailBatch },
              { id: 'atacado' as const, label: t('Atacado', 'Mayorista'), data: wholesaleBatch },
            ];

            return (
              <article
                key={recipe.id}
                className="group bg-white border border-[#E6E2DB] rounded-lg overflow-hidden flex flex-col transition-colors hover:border-[#C9C1B6]"
              >
                {/* Photo with graceful fallback */}
                <button
                  type="button"
                  onClick={() => onEditRecipe(recipe.id)}
                  className="block w-full aspect-[4/3] bg-[#F3F0EB] overflow-hidden relative text-left cursor-pointer"
                  aria-label={`${t('Editar', 'Editar')} ${recipe.name}`}
                >
                  {recipe.photoUrl ? (
                    <img
                      src={recipe.photoUrl}
                      alt={recipe.name}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
                    />
                  ) : (
                    <div className="w-full h-full flex flex-col items-center justify-center text-[#8C847B] gap-2 bg-gradient-to-br from-[#F3F0EB] to-[#E6E2DB]/50">
                      <UtensilsCrossed className="w-7 h-7 opacity-60" />
                      <span className="text-xs font-medium">
                        {translateCategory(recipe.category, lang)}
                      </span>
                    </div>
                  )}
                </button>

                <div className="p-5 flex-1 flex flex-col">
                  {/* Quiet unboxed metadata line */}
                  <div className="text-xs text-[#6B645C] flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                    <span>
                      {recipe.isSubrecipe
                        ? t('Subreceita', 'Subreceta')
                        : translateCategory(recipe.category, lang)}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {formatQty(recipe.yieldQty)} {recipe.yieldUnit}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{recipe.prepTimeMinutes} min</span>
                    <span aria-hidden="true">·</span>
                    <span>Op. {translateOpLevel(recipe.operationalLevel, lang)}</span>
                    {recipe.isExample && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-[#9A6B25] font-medium">
                          {t('Exemplo fictício', 'Ejemplo ficticio')}
                        </span>
                      </>
                    )}
                  </div>

                  <h2 className="mt-1.5 font-display text-xl font-semibold text-[#1F1B18] leading-snug">
                    <button
                      type="button"
                      onClick={() => onEditRecipe(recipe.id)}
                      className="text-left hover:text-[#5C2A35] transition-colors cursor-pointer"
                    >
                      {recipe.name}
                    </button>
                  </h2>

                  {(b.hasCycle || b.hasIncompatibleUnit) && (
                    <p className="mt-2 text-xs font-medium text-[#A83232]">
                      {b.hasCycle
                        ? t(
                            'Atenção: ciclo detectado em subreceita.',
                            'Atención: ciclo detectado en subreceta.'
                          )
                        : t(
                            'Atenção: ingrediente com unidade incompatível.',
                            'Atención: ingrediente con unidad incompatible.'
                          )}
                    </p>
                  )}

                  {/* Pricing rows separated by hairline dividers */}
                  <div className="mt-4 pt-4 border-t border-[#E6E2DB] space-y-2.5 text-sm">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-[#6B645C]">
                        {t('Custo direto/', 'Costo directo/')}{recipe.yieldUnit}{' '}
                        <span className="text-[11px] text-[#8C847B]">{t('(sem MO)', '(sin MO)')}</span>
                      </span>
                      <span className="font-mono font-semibold text-[#1F1B18] tabular-nums">
                        {formatBRL(b.directUnitCost)}
                      </span>
                    </div>

                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-[#6B645C]">
                        {t('Sugerido', 'Sugerido')} ({chosenPctLabel}% {t('s/ direto', 's/ directo')})
                      </span>
                      <span className="font-mono font-medium text-[#5C2A35] tabular-nums">
                        {formatBRL(b.suggestedPrice)}
                      </span>
                    </div>

                    {!recipe.isSubrecipe && (
                      <div className="mt-3 pt-3 border-t border-dashed border-[#E6E2DB] space-y-2 text-xs">
                        {/* Shared certain direct cost + estimated MO range for the base batch */}
                        <div className="space-y-0.5">
                          <div className="flex items-baseline justify-between gap-2">
                            <span className="font-medium text-[#1F1B18]">
                              {t('Lote base', 'Lote base')} ({formatQty(recipe.yieldQty)}{' '}
                              {recipe.yieldUnit})
                            </span>
                            <span className="font-mono text-[11px] text-[#6B645C] tabular-nums">
                              {t('Direto', 'Directo')} {formatBRL(retailBatch.directCostWithoutLabor)}
                            </span>
                          </div>
                          <div className="flex items-baseline justify-between gap-2 text-[11px] text-[#8C847B]">
                            <span>{t('MO est. (−20% a +30%)', 'MO est. (−20% a +30%)')}</span>
                            <span className="font-mono tabular-nums">
                              {formatBRLRange(
                                retailBatch.scenarios.laborMin,
                                retailBatch.scenarios.laborMax
                              )}
                            </span>
                          </div>
                        </div>

                        {/* Side-by-side Varejo vs Atacado comparison */}
                        <div className="grid grid-cols-2 divide-x divide-[#E6E2DB] border border-[#E6E2DB] rounded-md overflow-hidden bg-white">
                          {channels.map(({ id, label, data: ch }) => {
                            const hasWarn = ch.hasSalePrice && ch.scenarios.pessimisticUncovered;
                            const isSevere =
                              ch.scenarios.directCostUncovered ||
                              ch.scenarios.realisticUncovered;
                            const colBg = hasWarn
                              ? isSevere
                                ? 'bg-[#FDF4F4]'
                                : 'bg-[#FBF4E7]/60'
                              : 'bg-white';

                            return (
                              <div key={id} className={`flex flex-col ${colBg}`}>
                                <div className="px-2.5 py-1.5 border-b border-[#E6E2DB] bg-[#FAF9F7]/80 flex items-center justify-between gap-1">
                                  <span className="font-semibold text-[#1F1B18] text-[11px] uppercase tracking-wide">
                                    {label}
                                  </span>
                                  {hasWarn && (
                                    <AlertTriangle
                                      className={`w-3.5 h-3.5 shrink-0 ${
                                        isSevere ? 'text-[#A83232]' : 'text-[#9A6B25]'
                                      }`}
                                      aria-label={`${label}: ${t(
                                        'não cobre MO no cenário pessimista',
                                        'no cubre MO en el escenario pesimista'
                                      )}`}
                                    />
                                  )}
                                </div>

                                <div className="p-2.5 space-y-2 flex-1">
                                  <div>
                                    <div className="text-[10px] text-[#8C847B]">
                                      {t('Preço', 'Precio')}/{recipe.yieldUnit}
                                    </div>
                                    <div className="font-mono text-sm font-semibold text-[#1F1B18] tabular-nums">
                                      {ch.hasSalePrice ? formatBRL(ch.unitSalePrice) : '—'}
                                    </div>
                                  </div>

                                  <div>
                                    <div className="text-[10px] text-[#8C847B]">
                                      {t('Total venda', 'Total venta')}
                                    </div>
                                    <div className="font-mono text-xs font-semibold text-[#5C2A35] tabular-nums">
                                      {ch.hasSalePrice ? formatBRL(ch.totalSale) : '—'}
                                    </div>
                                  </div>

                                  <div className="pt-1.5 border-t border-dashed border-[#E6E2DB]">
                                    <div className="text-[10px] text-[#8C847B]">
                                      {t('Sobra após MO (faixa)', 'Resta tras MO (rango)')}
                                    </div>
                                    {ch.hasSalePrice ? (
                                      <div
                                        className={`font-mono text-[11px] font-semibold tabular-nums leading-snug ${
                                          ch.scenarios.profitMin < 0
                                            ? 'text-[#A83232]'
                                            : 'text-[#1E6F4C]'
                                        }`}
                                      >
                                        <div>{formatBRL(ch.scenarios.profitMin)}</div>
                                        <div className="text-[10px] font-normal text-[#8C847B]">
                                          a {formatBRL(ch.scenarios.profitMax)}
                                        </div>
                                      </div>
                                    ) : (
                                      <div className="text-[11px] text-[#8C847B]">
                                        {t('Não definido', 'No definido')}
                                      </div>
                                    )}
                                  </div>
                                </div>

                                <div className="px-2.5 py-2 border-t border-[#BCDCC9] bg-[#EAF4EF]">
                                  <div className="text-[10px] font-medium text-[#17573B]">
                                    {t('Lucro (no bolso)', 'Ganancia (bolsillo)')}
                                  </div>
                                  <div
                                    className={`font-mono text-xs font-semibold tabular-nums ${
                                      ch.hasSalePrice && ch.profitAfterDirect < 0
                                        ? 'text-[#A83232]'
                                        : 'text-[#17573B]'
                                    }`}
                                  >
                                    {ch.hasSalePrice ? formatBRL(ch.profitAfterDirect) : '—'}
                                  </div>
                                </div>
                              </div>
                            );
                          })}
                        </div>

                        {/* Pessimistic MO warnings per channel with minimum unit price */}
                        {channels.map(({ id, label, data: ch }) =>
                          ch.hasSalePrice && ch.scenarios.pessimisticUncovered ? (
                            <div
                              key={`warn-${id}`}
                              role="alert"
                              className={`flex items-start gap-1.5 px-2.5 py-1.5 rounded text-[11px] leading-snug border ${
                                ch.scenarios.directCostUncovered ||
                                ch.scenarios.realisticUncovered
                                  ? 'bg-[#FBECEC] border-[#E5BABA] text-[#8C2323]'
                                  : 'bg-[#FBF4E7] border-[#E6D0A7] text-[#7A5318]'
                              }`}
                            >
                              <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                              <span>
                                <strong>{label}:</strong>{' '}
                                {ch.scenarios.directCostUncovered
                                  ? t(
                                      'não cobre nem o custo direto certo.',
                                      'no cubre ni el costo directo cierto.'
                                    )
                                  : ch.scenarios.realisticUncovered
                                    ? t(
                                        'não cobre a MO realista nem pessimista.',
                                        'no cubre la MO realista ni pesimista.'
                                      )
                                    : t(
                                        'não cobre a MO no cenário pessimista (+30%).',
                                        'no cubre la MO en el escenario pesimista (+30%).'
                                      )}{' '}
                                {t('Mín.:', 'Mín.:')}{' '}
                                <strong className="font-mono tabular-nums">
                                  {formatBRL(ch.scenarios.minUnitPriceForPessimistic)}/
                                  {recipe.yieldUnit}
                                </strong>
                              </span>
                            </div>
                          ) : null
                        )}
                      </div>
                    )}
                  </div>

                  {/* Card Actions */}
                  <div className="mt-5 pt-4 border-t border-[#E6E2DB] flex items-center justify-between gap-2">
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() => onEditRecipe(recipe.id)}
                        className="inline-flex items-center gap-1.5 text-xs font-medium text-[#5C2A35] hover:text-[#471F28] transition-colors cursor-pointer"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                        <span>{t('Editar', 'Editar')}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => onViewSheet(recipe.id)}
                        className="inline-flex items-center gap-1.5 text-xs font-medium text-[#6B645C] hover:text-[#1F1B18] transition-colors cursor-pointer"
                      >
                        <FileText className="w-3.5 h-3.5" />
                        <span>{t('Ficha', 'Ficha')}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => onProduceRecipe(recipe)}
                        className="inline-flex items-center gap-1.5 text-xs font-medium text-[#1E6F4C] hover:text-[#17573B] transition-colors cursor-pointer"
                      >
                        <ChefHat className="w-3.5 h-3.5" />
                        <span>{t('Produzi', 'Produje')}</span>
                      </button>
                    </div>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => onDuplicateRecipe(recipe.id)}
                        title={t('Duplicar receita', 'Duplicar receta')}
                        aria-label={`${t('Duplicar', 'Duplicar')} ${recipe.name}`}
                        className="p-1.5 text-[#8C847B] hover:text-[#1F1B18] hover:bg-[#F3F0EB] rounded transition-colors cursor-pointer"
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteRecipe(recipe.id)}
                        title={t('Excluir receita', 'Eliminar receta')}
                        aria-label={`${t('Excluir', 'Eliminar')} ${recipe.name}`}
                        className="p-1.5 text-[#8C847B] hover:text-[#A83232] hover:bg-[#FBECEC] rounded transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
