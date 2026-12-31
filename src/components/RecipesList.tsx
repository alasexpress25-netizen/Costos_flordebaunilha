import { AlertTriangle, ChefHat, Copy, FileText, Pencil, Search, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  calculateRecipeBreakdown,
  formatBRL,
  formatPercent,
  formatQty,
} from '../lib/calc';
import {
  translateCategory,
  translateChannelLabel,
  useI18n,
} from '../lib/i18n';
import { computeRecipeBatchFinancials, formatBRLRange } from '../lib/production';
import type { ProductionSaleChannel } from '../lib/production';
import type { AppData, Recipe } from '../types';

interface RecipesListProps {
  data: AppData;
  onEditRecipe: (recipeId: string) => void;
  onViewSheet: (recipeId: string) => void;
  onProduceRecipe: (recipe: Recipe) => void;
  onDuplicateRecipe: (recipeId: string) => void;
  onDeleteRecipe: (recipeId: string) => void;
  onNewRecipe: () => void;
}

type ListChannelMode = 'auto' | ProductionSaleChannel;

export function RecipesList({
  data,
  onEditRecipe,
  onViewSheet,
  onProduceRecipe,
  onDuplicateRecipe,
  onDeleteRecipe,
  onNewRecipe,
}: RecipesListProps) {
  const { lang, t } = useI18n();
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | 'final' | 'subrecipe'>('all');
  const [channelMode, setChannelMode] = useState<ListChannelMode>('auto');

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return data.recipes
      .filter((r) => {
        if (typeFilter === 'final' && r.isSubrecipe) return false;
        if (typeFilter === 'subrecipe' && !r.isSubrecipe) return false;
        if (
          q &&
          !r.name.toLowerCase().includes(q) &&
          !r.category.toLowerCase().includes(q) &&
          !translateCategory(r.category, lang).toLowerCase().includes(q)
        ) {
          return false;
        }
        return true;
      })
      .map((recipe) => {
        const breakdown = calculateRecipeBreakdown(recipe, data.ingredients, data.recipes, data.settings);
        const financials = computeRecipeBatchFinancials(
          recipe,
          breakdown,
          channelMode === 'auto' ? undefined : channelMode
        );
        return { recipe, breakdown, financials };
      });
  }, [data, search, typeFilter, channelMode, lang]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-semibold tracking-tight text-[#1F1B18]">
            {t('Receitas e Subreceitas', 'Recetas y Subrecetas')}
          </h1>
          <p className="mt-1 text-sm text-[#6B645C]">
            {t(
              'Custo direto sem mão de obra. O percentual é sobre o custo direto e a mão de obra estimada (otimista −20%, realista e pessimista +30%) sai do lucro.',
              'Costo directo sin mano de obra. El porcentaje es sobre el costo directo y la mano de obra estimada (optimista −20%, realista y pesimista +30%) sale de la ganancia.'
            )}
          </p>
        </div>
        <button
          type="button"
          onClick={onNewRecipe}
          className="px-4 py-2 text-sm font-medium text-white bg-[#5C2A35] hover:bg-[#471F28] rounded-md transition-colors whitespace-nowrap shrink-0 self-start sm:self-auto cursor-pointer"
        >
          {t('Adicionar receita', 'Agregar receta')}
        </button>
      </div>

      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="inline-flex items-center p-1 bg-[#F3F0EB] rounded-md">
            {(
              [
                { id: 'all', label: t('Todas', 'Todas') },
                { id: 'final', label: t('Receitas finais', 'Recetas finales') },
                { id: 'subrecipe', label: t('Subreceitas', 'Subrecetas') },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setTypeFilter(tab.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-sm transition-colors whitespace-nowrap cursor-pointer ${
                  typeFilter === tab.id
                    ? 'bg-white text-[#1F1B18] shadow-xs'
                    : 'text-[#6B645C] hover:text-[#1F1B18]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div
            className="inline-flex items-center p-1 bg-[#F3F0EB] rounded-md"
            role="group"
            aria-label={t('Canal de preço de venda no recetario', 'Canal de precio de venta en el recetario')}
          >
            {(
              [
                { id: 'auto', label: t('Auto', 'Auto') },
                { id: 'varejo', label: t('Varejo', 'Minorista') },
                { id: 'atacado', label: t('Atacado', 'Mayorista') },
                { id: 'sugerido70', label: t('Sug. da receita', 'Sug. de receta') },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setChannelMode(opt.id)}
                className={`px-2.5 py-1.5 text-xs font-medium rounded-sm transition-colors whitespace-nowrap cursor-pointer ${
                  channelMode === opt.id
                    ? 'bg-white text-[#1F1B18] shadow-xs'
                    : 'text-[#6B645C] hover:text-[#1F1B18]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="relative w-full lg:w-72">
          <Search className="w-4 h-4 text-[#8C847B] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t('Filtrar por nome ou categoria...', 'Filtrar por nombre o categoría...')}
            className="w-full h-10 pl-9 pr-3 text-sm bg-white border border-[#E6E2DB] rounded-md text-[#1F1B18] placeholder:text-[#8C847B]"
          />
        </div>
      </div>

      <p className="text-xs text-[#6B645C] -mt-2">
        <strong className="text-[#17573B]">{t('Lucro (no bolso)', 'Ganancia (bolsillo)')}</strong> ={' '}
        {t(
          'venda − custo direto (é a soma da MO + sobra). ',
          'venta − costo directo (es la suma de MO + resta). '
        )}
        <strong>{t('Sobra após MO (faixa)', 'Resta tras MO (rango)')}</strong> ={' '}
        {t(
          'do cenário pessimista (+30% MO) ao otimista (−20% MO).',
          'del escenario pesimista (+30% MO) al optimista (−20% MO).'
        )}
      </p>

      <div className="bg-white border border-[#E6E2DB] rounded-lg overflow-hidden">
        {/* Mobile stacked cards */}
        <ul className="md:hidden divide-y divide-[#E6E2DB]">
          {rows.length === 0 ? (
            <li className="py-12 px-4 text-center text-sm text-[#6B645C]">
              {t(
                'Nenhuma receita corresponde ao filtro aplicado.',
                'Ninguna receta coincide con el filtro aplicado.'
              )}
            </li>
          ) : (
            rows.map(({ recipe, breakdown: b, financials: f }) => (
              <li key={recipe.id} className="p-4 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <button
                      type="button"
                      onClick={() => onEditRecipe(recipe.id)}
                      className="font-medium text-base text-[#1F1B18] hover:text-[#5C2A35] text-left cursor-pointer"
                    >
                      {recipe.name}
                    </button>
                    <div className="text-xs text-[#8C847B] mt-0.5">
                      {recipe.isSubrecipe
                        ? t('Subreceita', 'Subreceta')
                        : translateCategory(recipe.category, lang)}{' '}
                      ·{' '}
                      <span className="font-mono tabular-nums">
                        {formatQty(recipe.yieldQty)} {recipe.yieldUnit}
                      </span>{' '}
                      ·{' '}
                      <span className="font-mono tabular-nums">
                        {formatBRL(b.unitCost)}/{recipe.yieldUnit}
                      </span>
                      {recipe.isExample && (
                        <span className="text-[#9A6B25]">
                          {' '}
                          · {t('Exemplo fictício', 'Ejemplo ficticio')}
                        </span>
                      )}
                    </div>
                  </div>
                  <span className="text-[11px] text-[#6B645C] whitespace-nowrap shrink-0">
                    {f.hasSalePrice
                      ? translateChannelLabel(f.channelLabel, lang)
                      : t('Sem preço', 'Sin precio')}
                  </span>
                </div>

                <div className="space-y-2">
                  <div className="grid grid-cols-2 gap-x-4 gap-y-2 bg-[#FAF9F7] border border-[#E6E2DB] rounded-md p-3 text-xs">
                    <div>
                      <div className="text-[#6B645C]">{t('Direto certo', 'Directo cierto')}</div>
                      <div className="font-mono text-sm font-semibold text-[#1F1B18] tabular-nums">
                        {formatBRL(f.directCostWithoutLabor)}
                      </div>
                      <div className="font-mono text-[10px] text-[#8C847B] tabular-nums">
                        MO est. {formatBRLRange(f.scenarios.laborMin, f.scenarios.laborMax)}
                      </div>
                    </div>

                    <div>
                      <div className="text-[#6B645C]">{t('Total venda', 'Total venta')}</div>
                      <div className="font-mono text-sm font-semibold text-[#5C2A35] tabular-nums">
                        {f.hasSalePrice ? formatBRL(f.totalSale) : '—'}
                      </div>
                      <div className="font-mono text-[10px] text-[#8C847B] tabular-nums">
                        {f.hasSalePrice
                          ? `${formatBRL(f.unitSalePrice)}/${recipe.yieldUnit}`
                          : t('Defina na receita', 'Defínelo en la receta')}
                      </div>
                    </div>

                    <div className="col-span-2 pt-1.5 border-t border-dashed border-[#E6E2DB] flex items-baseline justify-between gap-2">
                      <span className="text-[#6B645C]">
                        {t('Sobra após MO (faixa)', 'Resta tras MO (rango)')}
                      </span>
                      <div className="text-right">
                        <div
                          className={`font-mono text-sm font-semibold tabular-nums ${
                            !f.hasSalePrice
                              ? 'text-[#8C847B]'
                              : f.scenarios.profitMin < 0
                                ? 'text-[#A83232]'
                                : 'text-[#1E6F4C]'
                          }`}
                        >
                          {f.hasSalePrice
                            ? formatBRLRange(f.scenarios.profitMin, f.scenarios.profitMax)
                            : '—'}
                        </div>
                        {f.hasSalePrice && (
                          <div className="font-mono text-[10px] text-[#8C847B] tabular-nums">
                            {t('Sug.:', 'Sug.:')} {formatQty(b.chosenProfitPercent)}% = {formatBRL(b.suggestedPrice)}/{recipe.yieldUnit}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="col-span-2 px-2.5 py-2 bg-[#EAF4EF] border border-[#BCDCC9] rounded flex items-baseline justify-between gap-2">
                      <span className="text-[#17573B] font-semibold">
                        {t('Lucro = no bolso (MO + sobra)', 'Ganancia = bolsillo (MO + resta)')}
                      </span>
                      <span
                        className={`font-mono text-sm font-semibold tabular-nums ${
                          f.hasSalePrice && f.profitAfterDirect < 0
                            ? 'text-[#A83232]'
                            : 'text-[#17573B]'
                        }`}
                      >
                        {f.hasSalePrice ? formatBRL(f.profitAfterDirect) : formatBRL(f.laborCost)}
                      </span>
                    </div>
                  </div>

                  {f.hasSalePrice && f.scenarios.pessimisticUncovered && (
                    <div
                      className={`flex items-start gap-1.5 px-2.5 py-2 rounded text-[11px] leading-snug border ${
                        f.scenarios.directCostUncovered || f.scenarios.realisticUncovered
                          ? 'bg-[#FBECEC] border-[#E5BABA] text-[#8C2323]'
                          : 'bg-[#FBF4E7] border-[#E6D0A7] text-[#7A5318]'
                      }`}
                    >
                      <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                      <span>
                        {f.scenarios.directCostUncovered
                          ? t(
                              'Não cobre nem o custo direto certo.',
                              'No cubre ni el costo directo cierto.'
                            )
                          : f.scenarios.realisticUncovered
                            ? t(
                                'Não cobre MO no realista nem no pessimista.',
                                'No cubre MO en realista ni en pesimista.'
                              )
                            : t(
                                'Não cobre MO no cenário pessimista (+30%).',
                                'No cubre MO en el escenario pesimista (+30%).'
                              )}{' '}
                        Mín.:{' '}
                        <strong className="font-mono tabular-nums">
                          {formatBRL(f.scenarios.minUnitPriceForPessimistic)}/{recipe.yieldUnit}
                        </strong>
                      </span>
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-between gap-2 pt-1">
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => onProduceRecipe(recipe)}
                      className="inline-flex items-center gap-1 text-xs font-medium text-[#1E6F4C] cursor-pointer"
                    >
                      <ChefHat className="w-3.5 h-3.5" />
                      <span>{t('Produzi', 'Produje')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onEditRecipe(recipe.id)}
                      className="inline-flex items-center gap-1 text-xs font-medium text-[#5C2A35] cursor-pointer"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                      <span>{t('Editar', 'Editar')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onViewSheet(recipe.id)}
                      className="inline-flex items-center gap-1 text-xs font-medium text-[#6B645C] cursor-pointer"
                    >
                      <FileText className="w-3.5 h-3.5" />
                      <span>{t('Ficha', 'Ficha')}</span>
                    </button>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => onDuplicateRecipe(recipe.id)}
                      aria-label={`${t('Duplicar', 'Duplicar')} ${recipe.name}`}
                      className="p-1.5 text-[#6B645C] hover:bg-[#F3F0EB] rounded cursor-pointer"
                    >
                      <Copy className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteRecipe(recipe.id)}
                      aria-label={`${t('Excluir', 'Eliminar')} ${recipe.name}`}
                      className="p-1.5 text-[#6B645C] hover:text-[#A83232] hover:bg-[#FBECEC] rounded cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </li>
            ))
          )}
        </ul>

        {/* Desktop Table */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#E6E2DB] bg-[#FAF9F7] text-xs font-medium text-[#6B645C]">
                <th className="py-3 px-4">{t('Receita', 'Receta')}</th>
                <th className="py-3 px-3 text-right whitespace-nowrap">
                  {t('Direto certo', 'Directo cierto')}
                </th>
                <th className="py-3 px-3 text-right whitespace-nowrap">
                  {t('MO est. (faixa)', 'MO est. (rango)')}
                </th>
                <th className="py-3 px-3 text-right whitespace-nowrap">
                  {t('Total venda', 'Total venta')}
                </th>
                <th className="py-3 px-3 text-right whitespace-nowrap">
                  {t('Sobra após MO', 'Resta tras MO')}
                </th>
                <th className="py-3 px-3 text-right whitespace-nowrap">
                  {t('Lucro (no bolso)', 'Ganancia (bolsillo)')}
                </th>
                <th className="py-3 px-4 text-right">{t('Ações', 'Acciones')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E6E2DB] text-sm">
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 px-4 text-center text-[#6B645C]">
                    {t(
                      'Nenhuma receita corresponde ao filtro aplicado.',
                      'Ninguna receta coincide con el filtro aplicado.'
                    )}
                  </td>
                </tr>
              ) : (
                rows.map(({ recipe, breakdown: b, financials: f }) => {
                  const hasPessWarning = f.hasSalePrice && f.scenarios.pessimisticUncovered;
                  const isSevere =
                    f.scenarios.directCostUncovered || f.scenarios.realisticUncovered;
                  return (
                    <tr key={recipe.id} className="hover:bg-[#FAF9F7] transition-colors">
                      <td className="py-3 px-4">
                        <button
                          type="button"
                          onClick={() => onEditRecipe(recipe.id)}
                          className="font-medium text-[#1F1B18] hover:text-[#5C2A35] text-left cursor-pointer"
                        >
                          {recipe.name}
                        </button>
                        <div className="text-xs text-[#8C847B]">
                          {recipe.isSubrecipe
                            ? t('Subreceita', 'Subreceta')
                            : translateCategory(recipe.category, lang)}{' '}
                          ·{' '}
                          <span className="font-mono tabular-nums">
                            {formatQty(recipe.yieldQty)} {recipe.yieldUnit}
                          </span>{' '}
                          ·{' '}
                          <span className="font-mono tabular-nums">
                            {formatBRL(b.unitCost)}/{recipe.yieldUnit}
                          </span>
                          {recipe.isExample && (
                            <span className="text-[#9A6B25]">
                              {' '}
                              · {t('Exemplo fictício', 'Ejemplo ficticio')}
                            </span>
                          )}
                        </div>
                        {hasPessWarning && (
                          <div
                            className={`mt-1 inline-flex items-center gap-1 text-[11px] font-medium ${
                              isSevere ? 'text-[#A83232]' : 'text-[#7A5318]'
                            }`}
                          >
                            <AlertTriangle className="w-3 h-3 shrink-0" />
                            <span>
                              {f.scenarios.directCostUncovered
                                ? t('Abaixo do custo direto', 'Bajo el costo directo')
                                : f.scenarios.realisticUncovered
                                  ? t(
                                      'Não cobre MO realista/pessimista',
                                      'No cubre MO realista/pesimista'
                                    )
                                  : t('Não cobre MO pessimista', 'No cubre MO pesimista')}{' '}
                              · mín.{' '}
                              <span className="font-mono tabular-nums">
                                {formatBRL(f.scenarios.minUnitPriceForPessimistic)}/
                                {recipe.yieldUnit}
                              </span>
                            </span>
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                        <div className="font-semibold text-[#1F1B18]">
                          {formatBRL(f.directCostWithoutLabor)}
                        </div>
                        <div className="text-[11px] font-sans text-[#8C847B]">
                          Mat. + emb. + op.
                        </div>
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap text-xs text-[#6B645C]">
                        <div>{formatBRLRange(f.scenarios.laborMin, f.scenarios.laborMax)}</div>
                        <div className="text-[11px] text-[#8C847B]">
                          base {formatBRL(f.scenarios.realista.laborCost)}
                        </div>
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                        {f.hasSalePrice ? (
                          <div>
                            <div className="font-medium text-[#5C2A35]">
                              {formatBRL(f.totalSale)}
                            </div>
                            <div className="text-[11px] font-sans text-[#8C847B]">
                              {translateChannelLabel(f.channelLabel, lang)} ·{' '}
                              {formatBRL(f.unitSalePrice)}/{recipe.yieldUnit}
                            </div>
                          </div>
                        ) : (
                          <span className="text-[#8C847B]">—</span>
                        )}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                        {f.hasSalePrice ? (
                          <div>
                            <div
                              className={`font-semibold ${
                                f.scenarios.profitMin < 0 ? 'text-[#A83232]' : 'text-[#1E6F4C]'
                              }`}
                            >
                              {formatBRLRange(f.scenarios.profitMin, f.scenarios.profitMax)}
                            </div>
                            <div className="text-[11px] text-[#8C847B]">
                              {formatPercent(f.scenarios.profitMarginMin)} a{' '}
                              {formatPercent(f.scenarios.profitMarginMax)}
                            </div>
                          </div>
                        ) : (
                          <span className="text-[#8C847B]">—</span>
                        )}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap bg-[#EAF4EF]/65">
                        <div
                          className={`font-semibold ${
                            f.hasSalePrice && f.profitAfterDirect < 0
                              ? 'text-[#A83232]'
                              : 'text-[#17573B]'
                          }`}
                        >
                          {f.hasSalePrice ? formatBRL(f.profitAfterDirect) : formatBRL(f.laborCost)}
                        </div>
                        <div className="text-[11px] font-sans text-[#2D6A4F]">
                          {f.hasSalePrice
                            ? t('MO + sobra', 'MO + resta')
                            : t('Só MO', 'Solo MO')}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => onProduceRecipe(recipe)}
                            title={t('Produzi (baixar estoque)', 'Produje (descontar stock)')}
                            aria-label={`${t('Produzi', 'Produje')} ${recipe.name}`}
                            className="p-1.5 text-[#1E6F4C] hover:bg-[#EDF6F1] rounded transition-colors cursor-pointer"
                          >
                            <ChefHat className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onEditRecipe(recipe.id)}
                            title={t('Editar', 'Editar')}
                            aria-label={`${t('Editar', 'Editar')} ${recipe.name}`}
                            className="p-1.5 text-[#6B645C] hover:text-[#5C2A35] hover:bg-[#F6EEF0] rounded transition-colors cursor-pointer"
                          >
                            <Pencil className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onViewSheet(recipe.id)}
                            title={t('Ficha técnica', 'Ficha técnica')}
                            aria-label={`${t('Ficha técnica de', 'Ficha técnica de')} ${recipe.name}`}
                            className="p-1.5 text-[#6B645C] hover:text-[#1F1B18] hover:bg-[#F3F0EB] rounded transition-colors cursor-pointer"
                          >
                            <FileText className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDuplicateRecipe(recipe.id)}
                            title={t('Duplicar', 'Duplicar')}
                            aria-label={`${t('Duplicar', 'Duplicar')} ${recipe.name}`}
                            className="p-1.5 text-[#6B645C] hover:text-[#1F1B18] hover:bg-[#F3F0EB] rounded transition-colors cursor-pointer"
                          >
                            <Copy className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteRecipe(recipe.id)}
                            title={t('Excluir', 'Eliminar')}
                            aria-label={`${t('Excluir', 'Eliminar')} ${recipe.name}`}
                            className="p-1.5 text-[#6B645C] hover:text-[#A83232] hover:bg-[#FBECEC] rounded transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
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
    </div>
  );
}
