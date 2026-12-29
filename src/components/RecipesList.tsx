import { AlertTriangle, ChefHat, Copy, FileText, Pencil, Search, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  calculateRecipeBreakdown,
  formatBRL,
  formatPercent,
  formatQty,
} from '../lib/calc';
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
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | 'final' | 'subrecipe'>('all');
  const [channelMode, setChannelMode] = useState<ListChannelMode>('auto');

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return data.recipes
      .filter((r) => {
        if (typeFilter === 'final' && r.isSubrecipe) return false;
        if (typeFilter === 'subrecipe' && !r.isSubrecipe) return false;
        if (q && !r.name.toLowerCase().includes(q) && !r.category.toLowerCase().includes(q)) {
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
  }, [data, search, typeFilter, channelMode]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-semibold tracking-tight text-[#1F1B18]">
            Receitas e Subreceitas
          </h1>
          <p className="mt-1 text-sm text-[#6B645C]">
            Separação entre custo direto certo e mão de obra estimada (otimista −20%, realista e pessimista +30%), com lucro em faixa e ganho no bolso.
          </p>
        </div>
        <button
          type="button"
          onClick={onNewRecipe}
          className="px-4 py-2 text-sm font-medium text-white bg-[#5C2A35] hover:bg-[#471F28] rounded-md transition-colors whitespace-nowrap shrink-0 self-start sm:self-auto cursor-pointer"
        >
          Adicionar receita
        </button>
      </div>

      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="inline-flex items-center p-1 bg-[#F3F0EB] rounded-md">
            {(
              [
                { id: 'all', label: 'Todas' },
                { id: 'final', label: 'Receitas finais' },
                { id: 'subrecipe', label: 'Subreceitas' },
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
            aria-label="Canal de preço de venda no recetario"
          >
            {(
              [
                { id: 'auto', label: 'Auto' },
                { id: 'varejo', label: 'Varejo' },
                { id: 'atacado', label: 'Atacado' },
                { id: 'sugerido70', label: 'Sug. 70%' },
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
            placeholder="Filtrar por nome ou categoria..."
            className="w-full h-10 pl-9 pr-3 text-sm bg-white border border-[#E6E2DB] rounded-md text-[#1F1B18] placeholder:text-[#8C847B]"
          />
        </div>
      </div>

      <p className="text-xs text-[#6B645C] -mt-2">
        <strong>Lucro (faixa)</strong> = do cenário pessimista (+30% MO) ao otimista (−20% MO).{' '}
        <strong className="text-[#17573B]">No bolso</strong> = lucro + sua MO (igual nos 3 cenários).
      </p>

      <div className="bg-white border border-[#E6E2DB] rounded-lg overflow-hidden">
        {/* Mobile stacked cards so Cost, Sale, Net Profit, and Take-Home are immediately readable */}
        <ul className="md:hidden divide-y divide-[#E6E2DB]">
          {rows.length === 0 ? (
            <li className="py-12 px-4 text-center text-sm text-[#6B645C]">
              Nenhuma receita corresponde ao filtro aplicado.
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
                      {recipe.isSubrecipe ? 'Subreceita' : recipe.category} ·{' '}
                      <span className="font-mono tabular-nums">
                        {formatQty(recipe.yieldQty)} {recipe.yieldUnit}
                      </span>{' '}
                      ·{' '}
                      <span className="font-mono tabular-nums">
                        {formatBRL(b.unitCost)}/{recipe.yieldUnit}
                      </span>
                      {recipe.isExample && (
                        <span className="text-[#9A6B25]"> · Exemplo fictício</span>
                      )}
                    </div>
                  </div>
                  <span className="text-[11px] text-[#6B645C] whitespace-nowrap shrink-0">
                    {f.hasSalePrice ? f.channelLabel : 'Sem preço'}
                  </span>
                </div>

                <div className="space-y-2">
                  <div className="grid grid-cols-2 gap-x-4 gap-y-2 bg-[#FAF9F7] border border-[#E6E2DB] rounded-md p-3 text-xs">
                    <div>
                      <div className="text-[#6B645C]">Direto certo</div>
                      <div className="font-mono text-sm font-semibold text-[#1F1B18] tabular-nums">
                        {formatBRL(f.directCostWithoutLabor)}
                      </div>
                      <div className="font-mono text-[10px] text-[#8C847B] tabular-nums">
                        MO est. {formatBRLRange(f.scenarios.laborMin, f.scenarios.laborMax)}
                      </div>
                    </div>

                    <div>
                      <div className="text-[#6B645C]">Total venda</div>
                      <div className="font-mono text-sm font-semibold text-[#5C2A35] tabular-nums">
                        {f.hasSalePrice ? formatBRL(f.totalSale) : '—'}
                      </div>
                      <div className="font-mono text-[10px] text-[#8C847B] tabular-nums">
                        {f.hasSalePrice
                          ? `${formatBRL(f.unitSalePrice)}/${recipe.yieldUnit}`
                          : 'Defina na receita'}
                      </div>
                    </div>

                    <div className="col-span-2 pt-1.5 border-t border-dashed border-[#E6E2DB] flex items-baseline justify-between gap-2">
                      <span className="text-[#6B645C]">Lucro (faixa)</span>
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
                            {formatPercent(f.scenarios.profitMarginMin)} a{' '}
                            {formatPercent(f.scenarios.profitMarginMax)}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="col-span-2 px-2.5 py-2 bg-[#EAF4EF] border border-[#BCDCC9] rounded flex items-baseline justify-between gap-2">
                      <span className="text-[#17573B] font-semibold">No bolso (lucro + MO)</span>
                      <span
                        className={`font-mono text-sm font-semibold tabular-nums ${
                          f.hasSalePrice && f.totalGainWithLabor < 0
                            ? 'text-[#A83232]'
                            : 'text-[#17573B]'
                        }`}
                      >
                        {f.hasSalePrice ? formatBRL(f.totalGainWithLabor) : formatBRL(f.laborCost)}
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
                          ? 'Não cobre nem o custo direto certo.'
                          : f.scenarios.realisticUncovered
                            ? 'Não cobre MO no realista nem no pessimista.'
                            : 'Não cobre MO no cenário pessimista (+30%).'}{' '}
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
                      <span>Produzi</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onEditRecipe(recipe.id)}
                      className="inline-flex items-center gap-1 text-xs font-medium text-[#5C2A35] cursor-pointer"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                      <span>Editar</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onViewSheet(recipe.id)}
                      className="inline-flex items-center gap-1 text-xs font-medium text-[#6B645C] cursor-pointer"
                    >
                      <FileText className="w-3.5 h-3.5" />
                      <span>Ficha</span>
                    </button>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => onDuplicateRecipe(recipe.id)}
                      aria-label={`Duplicar ${recipe.name}`}
                      className="p-1.5 text-[#6B645C] hover:bg-[#F3F0EB] rounded cursor-pointer"
                    >
                      <Copy className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteRecipe(recipe.id)}
                      aria-label={`Excluir ${recipe.name}`}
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
                <th className="py-3 px-4">Receita</th>
                <th className="py-3 px-3 text-right whitespace-nowrap">Direto certo</th>
                <th className="py-3 px-3 text-right whitespace-nowrap">MO est. (faixa)</th>
                <th className="py-3 px-3 text-right whitespace-nowrap">Total venda</th>
                <th className="py-3 px-3 text-right whitespace-nowrap">Lucro (faixa)</th>
                <th className="py-3 px-3 text-right whitespace-nowrap">No bolso</th>
                <th className="py-3 px-4 text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E6E2DB] text-sm">
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 px-4 text-center text-[#6B645C]">
                    Nenhuma receita corresponde ao filtro aplicado.
                  </td>
                </tr>
              ) : (
                rows.map(({ recipe, breakdown: b, financials: f }) => {
                  const hasPessWarning = f.hasSalePrice && f.scenarios.pessimisticUncovered;
                  const isSevere = f.scenarios.directCostUncovered || f.scenarios.realisticUncovered;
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
                          {recipe.isSubrecipe ? 'Subreceita' : recipe.category} ·{' '}
                          <span className="font-mono tabular-nums">
                            {formatQty(recipe.yieldQty)} {recipe.yieldUnit}
                          </span>{' '}
                          ·{' '}
                          <span className="font-mono tabular-nums">
                            {formatBRL(b.unitCost)}/{recipe.yieldUnit}
                          </span>
                          {recipe.isExample && (
                            <span className="text-[#9A6B25]"> · Exemplo fictício</span>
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
                                ? 'Abaixo do custo direto'
                                : f.scenarios.realisticUncovered
                                  ? 'Não cobre MO realista/pessimista'
                                  : 'Não cobre MO pessimista'}{' '}
                              · mín.{' '}
                              <span className="font-mono tabular-nums">
                                {formatBRL(f.scenarios.minUnitPriceForPessimistic)}/{recipe.yieldUnit}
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
                              {f.channelLabel} · {formatBRL(f.unitSalePrice)}/{recipe.yieldUnit}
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
                            f.hasSalePrice && f.totalGainWithLabor < 0
                              ? 'text-[#A83232]'
                              : 'text-[#17573B]'
                          }`}
                        >
                          {f.hasSalePrice ? formatBRL(f.totalGainWithLabor) : formatBRL(f.laborCost)}
                        </div>
                        <div className="text-[11px] font-sans text-[#2D6A4F]">
                          {f.hasSalePrice ? 'Lucro + MO' : 'Só MO'}
                        </div>
                      </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => onProduceRecipe(recipe)}
                          title="Produzi (baixar estoque)"
                          aria-label={`Produzi ${recipe.name}`}
                          className="p-1.5 text-[#1E6F4C] hover:bg-[#EDF6F1] rounded transition-colors cursor-pointer"
                        >
                          <ChefHat className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onEditRecipe(recipe.id)}
                          title="Editar"
                          aria-label={`Editar ${recipe.name}`}
                          className="p-1.5 text-[#6B645C] hover:text-[#5C2A35] hover:bg-[#F6EEF0] rounded transition-colors cursor-pointer"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onViewSheet(recipe.id)}
                          title="Ficha técnica"
                          aria-label={`Ficha técnica de ${recipe.name}`}
                          className="p-1.5 text-[#6B645C] hover:text-[#1F1B18] hover:bg-[#F3F0EB] rounded transition-colors cursor-pointer"
                        >
                          <FileText className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDuplicateRecipe(recipe.id)}
                          title="Duplicar"
                          aria-label={`Duplicar ${recipe.name}`}
                          className="p-1.5 text-[#6B645C] hover:text-[#1F1B18] hover:bg-[#F3F0EB] rounded transition-colors cursor-pointer"
                        >
                          <Copy className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteRecipe(recipe.id)}
                          title="Excluir"
                          aria-label={`Excluir ${recipe.name}`}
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

