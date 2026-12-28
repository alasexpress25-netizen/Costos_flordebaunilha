import { ArrowLeft, ChefHat, Pencil, Printer } from 'lucide-react';
import { useMemo } from 'react';
import {
  calculateRecipeBreakdown,
  formatBRL,
  formatDateBR,
  formatPercent,
  formatQty,
} from '../lib/calc';
import { formatDurationMinutes } from '../lib/production';
import type { AppData, Recipe } from '../types';

interface TechnicalSheetProps {
  recipe: Recipe;
  data: AppData;
  onBack: () => void;
  onEdit: () => void;
  onProduce: (recipe: Recipe) => void;
}

const OP_LABEL: Record<Recipe['operationalLevel'], string> = {
  leve: 'Leve',
  moderada: 'Moderada',
  intensa: 'Intensa',
  manual: 'Manual',
};

export function TechnicalSheet({ recipe, data, onBack, onEdit, onProduce }: TechnicalSheetProps) {
  const allRecipesWithCurrent = useMemo(() => {
    const exists = data.recipes.some((r) => r.id === recipe.id);
    return exists
      ? data.recipes.map((r) => (r.id === recipe.id ? recipe : r))
      : [...data.recipes, recipe];
  }, [data.recipes, recipe]);

  const b = useMemo(
    () => calculateRecipeBreakdown(recipe, data.ingredients, allRecipesWithCurrent, data.settings),
    [recipe, data.ingredients, allRecipesWithCurrent, data.settings]
  );

  return (
    <div className="space-y-6">
      {/* Screen-only toolbar */}
      <div className="no-print flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-[#6B645C] hover:text-[#1F1B18] transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Voltar</span>
        </button>

        <div className="flex items-center gap-2.5 flex-wrap">
          <button
            type="button"
            onClick={() => onProduce(recipe)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium text-[#1E6F4C] bg-white border border-[#BCDCC9] hover:bg-[#EDF6F1] rounded-md transition-colors cursor-pointer"
          >
            <ChefHat className="w-4 h-4" />
            <span>Produzi</span>
          </button>
          <button
            type="button"
            onClick={onEdit}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium text-[#1F1B18] bg-white border border-[#E6E2DB] hover:bg-[#F3F0EB] rounded-md transition-colors cursor-pointer"
          >
            <Pencil className="w-4 h-4" />
            <span>Editar receita</span>
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-[#5C2A35] hover:bg-[#471F28] rounded-md transition-colors cursor-pointer"
          >
            <Printer className="w-4 h-4" />
            <span>Imprimir / Salvar PDF</span>
          </button>
        </div>
      </div>

      {/* Printable Sheet */}
      <article className="print-sheet max-w-4xl mx-auto bg-white border border-[#E6E2DB] rounded-lg p-6 sm:p-10 space-y-8">
        {/* Document Header */}
        <header className="flex flex-col sm:flex-row gap-6 pb-6 border-b border-[#E6E2DB]">
          {recipe.photoUrl && (
            <div className="w-full sm:w-44 aspect-[4/3] rounded-md overflow-hidden bg-[#F3F0EB] shrink-0">
              <img
                src={recipe.photoUrl}
                alt={recipe.name}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            </div>
          )}

          <div className="flex-1 flex flex-col justify-between">
            <div>
              <div className="text-xs font-medium text-[#6B645C]">
                {data.settings.businessName} · Ficha Técnica de Precificação
              </div>
              <h1 className="mt-1 font-display text-3xl font-semibold text-[#1F1B18] tracking-tight">
                {recipe.name}
              </h1>
              <p className="mt-1.5 text-sm text-[#6B645C]">
                {recipe.isSubrecipe ? 'Subreceita base' : recipe.category} · Atualizada em{' '}
                {formatDateBR(recipe.updatedAt)}
              </p>
            </div>

            <div className="mt-4 pt-4 border-t border-[#E6E2DB] grid grid-cols-2 sm:grid-cols-4 gap-4 text-sm">
              <div>
                <div className="text-xs text-[#8C847B]">Rendimento</div>
                <div className="font-mono font-semibold text-[#1F1B18] tabular-nums">
                  {formatQty(recipe.yieldQty)} {recipe.yieldUnit}
                </div>
              </div>
              <div>
                <div className="text-xs text-[#8C847B]">Tempo de preparo</div>
                <div className="font-mono font-semibold text-[#1F1B18] tabular-nums">
                  {recipe.prepTimeMinutes} min
                </div>
              </div>
              <div>
                <div className="text-xs text-[#8C847B]">Operacional</div>
                <div className="font-medium text-[#1F1B18]">
                  {OP_LABEL[recipe.operationalLevel]} ({formatBRL(b.operationalRatePerHour)}/h)
                </div>
              </div>
              <div>
                <div className="text-xs text-[#8C847B]">Custo unitário</div>
                <div className="font-mono font-semibold text-[#5C2A35] tabular-nums">
                  {formatBRL(b.unitCost)}
                </div>
              </div>
            </div>
            {((recipe.fixedActiveMinutes ?? 0) > 0 ||
              (recipe.activeMinutesPerUnit ?? 0) > 0 ||
              (recipe.restMinutes ?? 0) > 0) && (
              <div className="mt-3 text-xs text-[#6B645C] flex flex-wrap gap-x-3 gap-y-1">
                <span>
                  Produção: {formatQty(recipe.fixedActiveMinutes ?? 0)} min fixos +{' '}
                  {formatQty(recipe.activeMinutesPerUnit ?? 0)} min/{recipe.yieldUnit}
                </span>
                {(recipe.restMinutes ?? 0) > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>
                      Descanso: {formatDurationMinutes(recipe.restMinutes ?? 0)} (sem mão de obra)
                    </span>
                  </>
                )}
              </div>
            )}
          </div>
        </header>

        {/* Ingredients & Subrecipes */}
        <section className="space-y-3">
          <h2 className="font-display text-xl font-semibold text-[#1F1B18]">
            Composição de ingredientes e subreceitas
          </h2>
          <table className="w-full text-sm border-collapse">
            <thead>
              <tr className="border-b border-[#E6E2DB] text-xs font-medium text-[#6B645C]">
                <th className="py-2 text-left">Item</th>
                <th className="py-2 text-right">Quantidade</th>
                <th className="py-2 text-right">Custo ref.</th>
                <th className="py-2 text-right">Subtotal</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E6E2DB]">
              {b.ingredientLines.map((line, i) => (
                <tr key={`ing-${line.ingredientId}-${i}`}>
                  <td className="py-2 text-[#1F1B18]">{line.name}</td>
                  <td className="py-2 text-right font-mono tabular-nums text-[#6B645C]">
                    {formatQty(line.qty)} {line.unit}
                  </td>
                  <td className="py-2 text-right font-mono tabular-nums text-xs text-[#8C847B]">
                    {line.unitCostDisplay}
                  </td>
                  <td className="py-2 text-right font-mono tabular-nums text-[#1F1B18]">
                    {formatBRL(line.totalCost)}
                  </td>
                </tr>
              ))}
              {b.subrecipeLines.map((line, i) => (
                <tr key={`sub-${line.recipeId}-${i}`} className="bg-[#FAF9F7]">
                  <td className="py-2 text-[#1F1B18]">
                    {line.name}{' '}
                    <span className="text-xs text-[#8C847B]">(subreceita)</span>
                  </td>
                  <td className="py-2 text-right font-mono tabular-nums text-[#6B645C]">
                    {formatQty(line.qty)} {line.yieldUnit}
                  </td>
                  <td className="py-2 text-right font-mono tabular-nums text-xs text-[#8C847B]">
                    {formatBRL(line.costPerUnit)}/{line.yieldUnit}
                  </td>
                  <td className="py-2 text-right font-mono tabular-nums text-[#1F1B18]">
                    {formatBRL(line.totalCost)}
                  </td>
                </tr>
              ))}
              {b.wasteCost > 0 && (
                <tr>
                  <td className="py-2 text-[#6B645C]" colSpan={3}>
                    Perda / desperdício ({formatQty(recipe.wastePercent)}%)
                  </td>
                  <td className="py-2 text-right font-mono tabular-nums text-[#1F1B18]">
                    {formatBRL(b.wasteCost)}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </section>

        {/* Packaging */}
        {b.packagingLines.length > 0 && (
          <section className="space-y-3">
            <h2 className="font-display text-xl font-semibold text-[#1F1B18]">Embalagens</h2>
            <table className="w-full text-sm border-collapse">
              <thead>
                <tr className="border-b border-[#E6E2DB] text-xs font-medium text-[#6B645C]">
                  <th className="py-2 text-left">Embalagem</th>
                  <th className="py-2 text-right">Quantidade</th>
                  <th className="py-2 text-right">Custo unit.</th>
                  <th className="py-2 text-right">Subtotal</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E6E2DB]">
                {b.packagingLines.map((line, i) => (
                  <tr key={`pkg-${line.ingredientId}-${i}`}>
                    <td className="py-2 text-[#1F1B18]">{line.name}</td>
                    <td className="py-2 text-right font-mono tabular-nums text-[#6B645C]">
                      {formatQty(line.qty)} {line.unit}
                    </td>
                    <td className="py-2 text-right font-mono tabular-nums text-xs text-[#8C847B]">
                      {line.unitCostDisplay}
                    </td>
                    <td className="py-2 text-right font-mono tabular-nums text-[#1F1B18]">
                      {formatBRL(line.totalCost)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        )}

        {/* Cost Summary & Pricing */}
        <section className="grid grid-cols-1 md:grid-cols-2 gap-8 pt-4 border-t border-[#E6E2DB]">
          <div className="space-y-3">
            <h2 className="font-display text-xl font-semibold text-[#1F1B18]">
              Resumo de custos do lote
            </h2>
            <div className="space-y-2 text-sm">
              <div className="flex justify-between">
                <span className="text-[#6B645C]">Ingredientes e subreceitas</span>
                <span className="font-mono tabular-nums">
                  {formatBRL(b.ingredientsWithWasteCost)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#6B645C]">Embalagens</span>
                <span className="font-mono tabular-nums">{formatBRL(b.packagingCost)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#6B645C]">
                  Operacional ({recipe.prepTimeMinutes} min)
                </span>
                <span className="font-mono tabular-nums">{formatBRL(b.operationalCost)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#6B645C]">
                  Mão de obra ({formatBRL(b.laborRatePerHour)}/h)
                </span>
                <span className="font-mono tabular-nums">{formatBRL(b.laborCost)}</span>
              </div>
              <div className="flex justify-between pt-2 border-t border-[#E6E2DB] font-semibold text-[#1F1B18]">
                <span>Custo total do lote</span>
                <span className="font-mono tabular-nums">{formatBRL(b.totalBatchCost)}</span>
              </div>
              <div className="flex justify-between font-semibold text-[#5C2A35]">
                <span>Custo por {recipe.yieldUnit}</span>
                <span className="font-mono tabular-nums">{formatBRL(b.unitCost)}</span>
              </div>
              {(recipe.deliveryCostPerUnit > 0 || recipe.paymentFeePercent > 0) && (
                <div className="pt-2 text-xs text-[#6B645C]">
                  Adicionais por venda: entrega {formatBRL(recipe.deliveryCostPerUnit)}/un · taxa de pagamento{' '}
                  {formatQty(recipe.paymentFeePercent)}%
                </div>
              )}
            </div>
          </div>

          <div className="space-y-3">
            <h2 className="font-display text-xl font-semibold text-[#1F1B18]">
              Preços sugeridos e atuais
            </h2>
            <table className="w-full text-sm border-collapse">
              <thead>
                <tr className="border-b border-[#E6E2DB] text-xs font-medium text-[#6B645C]">
                  <th className="py-1.5 text-left">Margem</th>
                  <th className="py-1.5 text-right">Unidade</th>
                  <th className="py-1.5 text-right">Caixa 6</th>
                  <th className="py-1.5 text-right">Dúzia</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E6E2DB] font-mono tabular-nums">
                {b.suggestedTiers.map((tier) => (
                  <tr key={tier.marginPercent}>
                    <td className="py-2 font-sans text-[#1F1B18]">+{tier.marginPercent}%</td>
                    <td className="py-2 text-right font-semibold text-[#5C2A35]">
                      {formatBRL(tier.perUnit)}
                    </td>
                    <td className="py-2 text-right text-[#6B645C]">
                      {formatBRL(tier.perBox6)}
                    </td>
                    <td className="py-2 text-right text-[#6B645C]">
                      {formatBRL(tier.perDozen)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            {(b.retail || b.wholesale) && (
              <div className="pt-3 border-t border-[#E6E2DB] space-y-1.5 text-sm">
                {b.retail && (
                  <div className="flex justify-between">
                    <span className="text-[#6B645C]">Varejo atual</span>
                    <span className="font-mono tabular-nums text-[#1F1B18]">
                      {formatBRL(b.retail.price)} ({formatPercent(b.retail.netMarginOnPricePercent)} líq.)
                    </span>
                  </div>
                )}
                {b.wholesale && (
                  <div className="flex justify-between">
                    <span className="text-[#6B645C]">Atacado atual</span>
                    <span className="font-mono tabular-nums text-[#1F1B18]">
                      {formatBRL(b.wholesale.price)} ({formatPercent(b.wholesale.netMarginOnPricePercent)} líq.)
                    </span>
                  </div>
                )}
              </div>
            )}
          </div>
        </section>

        {/* Instructions & Notes */}
        {(recipe.instructions.trim() || recipe.notes.trim()) && (
          <section className="grid grid-cols-1 md:grid-cols-2 gap-8 pt-6 border-t border-[#E6E2DB]">
            {recipe.instructions.trim() && (
              <div className="space-y-2">
                <h2 className="font-display text-xl font-semibold text-[#1F1B18]">
                  Modo de preparo
                </h2>
                <p className="text-sm text-[#1F1B18] whitespace-pre-line leading-relaxed">
                  {recipe.instructions}
                </p>
              </div>
            )}

            {recipe.notes.trim() && (
              <div className="space-y-2">
                <h2 className="font-display text-xl font-semibold text-[#1F1B18]">
                  Observações
                </h2>
                <p className="text-sm text-[#6B645C] whitespace-pre-line leading-relaxed">
                  {recipe.notes}
                </p>
              </div>
            )}
          </section>
        )}
      </article>
    </div>
  );
}
