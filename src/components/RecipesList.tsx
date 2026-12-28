import { ChefHat, Copy, FileText, Pencil, Search, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  calculateRecipeBreakdown,
  formatBRL,
  formatPercent,
  formatQty,
} from '../lib/calc';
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
      .map((recipe) => ({
        recipe,
        breakdown: calculateRecipeBreakdown(recipe, data.ingredients, data.recipes, data.settings),
      }));
  }, [data, search, typeFilter]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-semibold tracking-tight text-[#1F1B18]">
            Receitas e Subreceitas
          </h1>
          <p className="mt-1 text-sm text-[#6B645C]">
            Comparativo completo de custo unitário, caixa com 6, dúzia e margens de varejo e atacado.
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

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="inline-flex items-center p-1 bg-[#F3F0EB] rounded-md self-start">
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

        <div className="relative w-full sm:w-72">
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

      <div className="bg-white border border-[#E6E2DB] rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#E6E2DB] bg-[#FAF9F7] text-xs font-medium text-[#6B645C]">
                <th className="py-3 px-4">Receita</th>
                <th className="py-3 px-3 text-right">Rend.</th>
                <th className="py-3 px-3 text-right">Custo/un</th>
                <th className="py-3 px-3 text-right">Sug. 70%</th>
                <th className="py-3 px-3 text-right">Caixa 6</th>
                <th className="py-3 px-3 text-right">Dúzia</th>
                <th className="py-3 px-3 text-right">Varejo</th>
                <th className="py-3 px-3 text-right">Atacado</th>
                <th className="py-3 px-4 text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E6E2DB] text-sm">
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-12 px-4 text-center text-[#6B645C]">
                    Nenhuma receita corresponde ao filtro aplicado.
                  </td>
                </tr>
              ) : (
                rows.map(({ recipe, breakdown: b }) => {
                  const s70 =
                    b.suggestedTiers.find((t) => t.marginPercent === 70) ||
                    b.suggestedTiers[1] ||
                    b.suggestedTiers[0];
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
                      <td className="py-3 px-3 text-right font-mono tabular-nums font-semibold text-[#1F1B18] whitespace-nowrap">
                        {formatBRL(b.unitCost)}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-[#5C2A35] whitespace-nowrap">
                        {formatBRL(s70.perUnit)}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-[#6B645C] whitespace-nowrap">
                        {formatBRL(s70.perBox6)}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-[#6B645C] whitespace-nowrap">
                        {formatBRL(s70.perDozen)}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                        {b.retail ? (
                          <div>
                            <div className="text-[#1F1B18]">{formatBRL(b.retail.price)}</div>
                            <div
                              className={`text-[11px] ${
                                b.retail.netProfit > 0 ? 'text-[#1E6F4C]' : 'text-[#A83232]'
                              }`}
                            >
                              {formatPercent(b.retail.netMarginOnPricePercent)} líq.
                            </div>
                          </div>
                        ) : (
                          <span className="text-[#8C847B]">—</span>
                        )}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                        {b.wholesale ? (
                          <div>
                            <div className="text-[#1F1B18]">{formatBRL(b.wholesale.price)}</div>
                            <div
                              className={`text-[11px] ${
                                b.wholesale.netProfit > 0 ? 'text-[#1E6F4C]' : 'text-[#A83232]'
                              }`}
                            >
                              {formatPercent(b.wholesale.netMarginOnPricePercent)} líq.
                            </div>
                          </div>
                        ) : (
                          <span className="text-[#8C847B]">—</span>
                        )}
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
