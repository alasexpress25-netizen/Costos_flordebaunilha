import { ChefHat, Copy, FileText, Pencil, Search, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  calculateRecipeBreakdown,
  formatBRL,
  formatPercent,
  formatQty,
} from '../lib/calc';
import { computeRecipeBatchFinancials } from '../lib/production';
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
            Lote base com custo (sem MO + MO), total de venda, lucro líquido e ganho total no bolso.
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
        <strong>Lucro líquido</strong> = venda − custo total (já paga sua mão de obra).{' '}
        <strong className="text-[#1E6F4C]">No bolso</strong> = lucro líquido + sua mão de obra.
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

                <div className="grid grid-cols-2 gap-x-4 gap-y-2 bg-[#FAF9F7] border border-[#E6E2DB] rounded-md p-3 text-xs">
                  <div>
                    <div className="text-[#6B645C]">Custo total</div>
                    <div className="font-mono text-sm font-semibold text-[#1F1B18] tabular-nums">
                      {formatBRL(f.totalCostWithLabor)}
                    </div>
                    <div className="font-mono text-[10px] text-[#8C847B] tabular-nums">
                      Sem MO {formatBRL(f.directCostWithoutLabor)} + MO {formatBRL(f.laborCost)}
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

                  <div>
                    <div className="text-[#6B645C]">Lucro líq.</div>
                    <div
                      className={`font-mono text-sm font-semibold tabular-nums ${
                        !f.hasSalePrice
                          ? 'text-[#8C847B]'
                          : f.netProfit >= 0
                            ? 'text-[#1E6F4C]'
                            : 'text-[#A83232]'
                      }`}
                    >
                      {f.hasSalePrice ? formatBRL(f.netProfit) : '—'}
                    </div>
                    <div className="text-[10px] text-[#8C847B]">
                      {f.hasSalePrice ? `${formatPercent(f.netMarginPercent)} líq.` : '—'}
                    </div>
                  </div>

                  <div>
                    <div className="text-[#1E6F4C] font-medium">No bolso</div>
                    <div
                      className={`font-mono text-sm font-semibold tabular-nums ${
                        f.hasSalePrice && f.totalGainWithLabor < 0
                          ? 'text-[#A83232]'
                          : 'text-[#1E6F4C]'
                      }`}
                    >
                      {f.hasSalePrice ? formatBRL(f.totalGainWithLabor) : formatBRL(f.laborCost)}
                    </div>
                    <div className="text-[10px] text-[#5A6E62]">
                      {f.hasSalePrice ? 'Lucro + sua MO' : 'Apenas sua MO'}
                    </div>
                  </div>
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
                <th className="py-3 px-3 text-right">Rend.</th>
                <th className="py-3 px-3 text-right">Custo/un</th>
                <th className="py-3 px-3 text-right whitespace-nowrap">Custo total</th>
                <th className="py-3 px-3 text-right whitespace-nowrap">Total venda</th>
                <th className="py-3 px-3 text-right whitespace-nowrap">Lucro líq.</th>
                <th className="py-3 px-3 text-right whitespace-nowrap">No bolso</th>
                <th className="py-3 px-4 text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E6E2DB] text-sm">
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-12 px-4 text-center text-[#6B645C]">
                    Nenhuma receita corresponde ao filtro aplicado.
                  </td>
                </tr>
              ) : (
                rows.map(({ recipe, breakdown: b, financials: f }) => (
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
                        {recipe.isSubrecipe ? 'Subreceita' : recipe.category}
                        {recipe.subrecipes.length > 0 &&
                          ` · ${recipe.subrecipes.length} ${
                            recipe.subrecipes.length === 1 ? 'subreceita' : 'subreceitas'
                          }`}
                        {recipe.isExample && (
                          <span className="text-[#9A6B25]"> · Exemplo fictício</span>
                        )}
                      </div>
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-[#6B645C] whitespace-nowrap">
                      {formatQty(recipe.yieldQty)} {recipe.yieldUnit}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-[#6B645C] whitespace-nowrap">
                      {formatBRL(b.unitCost)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                      <div className="font-semibold text-[#1F1B18]">
                        {formatBRL(f.totalCostWithLabor)}
                      </div>
                      <div className="text-[11px] text-[#8C847B]">
                        Sem MO {formatBRL(f.directCostWithoutLabor)} + MO {formatBRL(f.laborCost)}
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
                              f.netProfit >= 0 ? 'text-[#1E6F4C]' : 'text-[#A83232]'
                            }`}
                          >
                            {formatBRL(f.netProfit)}
                          </div>
                          <div className="text-[11px] text-[#8C847B]">
                            {formatPercent(f.netMarginPercent)} líq.
                          </div>
                        </div>
                      ) : (
                        <span className="text-[#8C847B]">—</span>
                      )}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap bg-[#F7FAF8]/70">
                      <div
                        className={`font-semibold ${
                          f.hasSalePrice && f.totalGainWithLabor < 0
                            ? 'text-[#A83232]'
                            : 'text-[#1E6F4C]'
                        }`}
                      >
                        {f.hasSalePrice ? formatBRL(f.totalGainWithLabor) : formatBRL(f.laborCost)}
                      </div>
                      <div className="text-[11px] font-sans text-[#5A6E62]">
                        {f.hasSalePrice
                          ? `Lucro + MO (${formatPercent(f.totalGainMarginPercent)})`
                          : 'Só MO'}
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
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

