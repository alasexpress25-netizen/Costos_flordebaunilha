import { ArrowLeft, ChefHat, Pencil, Printer } from 'lucide-react';
import { useMemo } from 'react';
import {
  calculateRecipeBreakdown,
  formatBRL,
  formatDateBR,
  formatQty,
} from '../lib/calc';
import {
  translateCategory,
  translateOpLevel,
  useI18n,
} from '../lib/i18n';
import { formatDurationMinutes } from '../lib/production';
import type { AppData, Recipe } from '../types';

interface TechnicalSheetProps {
  recipe: Recipe;
  data: AppData;
  onBack: () => void;
  onEdit: () => void;
  onProduce: (recipe: Recipe) => void;
}

export function TechnicalSheet({ recipe, data, onBack, onEdit, onProduce }: TechnicalSheetProps) {
  const { lang, t } = useI18n();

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
          <span>{t('Voltar', 'Volver')}</span>
        </button>

        <div className="flex items-center gap-2.5 flex-wrap">
          <button
            type="button"
            onClick={() => onProduce(recipe)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium text-[#1E6F4C] bg-white border border-[#BCDCC9] hover:bg-[#EDF6F1] rounded-md transition-colors cursor-pointer"
          >
            <ChefHat className="w-4 h-4" />
            <span>{t('Produzi', 'Produje')}</span>
          </button>
          <button
            type="button"
            onClick={onEdit}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-medium text-[#1F1B18] bg-white border border-[#E6E2DB] hover:bg-[#F3F0EB] rounded-md transition-colors cursor-pointer"
          >
            <Pencil className="w-4 h-4" />
            <span>{t('Editar receita', 'Editar receta')}</span>
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-[#5C2A35] hover:bg-[#471F28] rounded-md transition-colors cursor-pointer"
          >
            <Printer className="w-4 h-4" />
            <span>{t('Imprimir / Salvar PDF', 'Imprimir / Guardar PDF')}</span>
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
                {data.settings.businessName} ·{' '}
                {t('Ficha Técnica de Precificação', 'Ficha Técnica de Precios')}
              </div>
              <h1 className="mt-1 font-display text-3xl font-semibold text-[#1F1B18] tracking-tight">
                {recipe.name}
              </h1>
              <p className="mt-1.5 text-sm text-[#6B645C]">
                {recipe.isSubrecipe
                  ? t('Subreceita base', 'Subreceta base')
                  : translateCategory(recipe.category, lang)}{' '}
                · {t('Atualizada em', 'Actualizada el')} {formatDateBR(recipe.updatedAt)}
              </p>
            </div>

            <div className="mt-4 pt-4 border-t border-[#E6E2DB] grid grid-cols-2 sm:grid-cols-4 gap-4 text-sm">
              <div>
                <div className="text-xs text-[#8C847B]">{t('Rendimento', 'Rendimiento')}</div>
                <div className="font-mono font-semibold text-[#1F1B18] tabular-nums">
                  {formatQty(recipe.yieldQty)} {recipe.yieldUnit}
                </div>
              </div>
              <div>
                <div className="text-xs text-[#8C847B]">
                  {t('Tempo de preparo', 'Tiempo de preparación')}
                </div>
                <div className="font-mono font-semibold text-[#1F1B18] tabular-nums">
                  {recipe.prepTimeMinutes} min
                </div>
              </div>
              <div>
                <div className="text-xs text-[#8C847B]">{t('Operacional', 'Operativo')}</div>
                <div className="font-medium text-[#1F1B18]">
                  {translateOpLevel(recipe.operationalLevel, lang)} ({formatBRL(b.operationalRatePerHour)}/h)
                </div>
              </div>
              <div>
                <div className="text-xs text-[#8C847B]">
                  {t('Custo direto/un', 'Costo directo/un')}
                </div>
                <div className="font-mono font-semibold text-[#5C2A35] tabular-nums">
                  {formatBRL(b.directUnitCost)}
                </div>
              </div>
            </div>
            {((recipe.fixedActiveMinutes ?? 0) > 0 ||
              (recipe.activeMinutesPerUnit ?? 0) > 0 ||
              (recipe.restMinutes ?? 0) > 0) && (
              <div className="mt-3 text-xs text-[#6B645C] flex flex-wrap gap-x-3 gap-y-1">
                <span>
                  {t('Produção', 'Producción')}: {formatQty(recipe.fixedActiveMinutes ?? 0)}{' '}
                  {t('min fixos', 'min fijos')} + {formatQty(recipe.activeMinutesPerUnit ?? 0)} min/
                  {recipe.yieldUnit}
                </span>
                {(recipe.restMinutes ?? 0) > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>
                      {t('Descanso', 'Descanso')}: {formatDurationMinutes(recipe.restMinutes ?? 0)}{' '}
                      {t('(não entra no custo operacional)', '(no entra en el costo operativo)')}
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
            {t(
              'Composição de ingredientes e subreceitas',
              'Composición de ingredientes y subrecetas'
            )}
          </h2>
          <table className="w-full text-sm border-collapse">
            <thead>
              <tr className="border-b border-[#E6E2DB] text-xs font-medium text-[#6B645C]">
                <th className="py-2 text-left">{t('Item', 'Ítem')}</th>
                <th className="py-2 text-right">{t('Quantidade', 'Cantidad')}</th>
                <th className="py-2 text-right">{t('Custo ref.', 'Costo ref.')}</th>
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
                    <span className="text-xs text-[#8C847B]">
                      ({t('subreceita', 'subreceta')})
                    </span>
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
                    {t('Perda / desperdício', 'Merma / desperdicio')} (
                    {formatQty(recipe.wastePercent)}%)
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
            <h2 className="font-display text-xl font-semibold text-[#1F1B18]">
              {t('Embalagens', 'Embalajes')}
            </h2>
            <table className="w-full text-sm border-collapse">
              <thead>
                <tr className="border-b border-[#E6E2DB] text-xs font-medium text-[#6B645C]">
                  <th className="py-2 text-left">{t('Embalagem', 'Embalaje')}</th>
                  <th className="py-2 text-right">{t('Quantidade', 'Cantidad')}</th>
                  <th className="py-2 text-right">{t('Custo unit.', 'Costo unit.')}</th>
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
              {t('Resumo de custos do lote', 'Resumen de costos del lote')}
            </h2>
            <div className="space-y-2 text-sm">
              <div className="flex justify-between">
                <span className="text-[#6B645C]">
                  {t('Ingredientes e subreceitas', 'Ingredientes y subrecetas')}
                </span>
                <span className="font-mono tabular-nums">
                  {formatBRL(b.ingredientsWithWasteCost)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#6B645C]">{t('Embalagens', 'Embalajes')}</span>
                <span className="font-mono tabular-nums">{formatBRL(b.packagingCost)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#6B645C]">
                  {t('Operacional', 'Operativo')} ({recipe.prepTimeMinutes} min)
                </span>
                <span className="font-mono tabular-nums">{formatBRL(b.operationalCost)}</span>
              </div>
              <div className="flex justify-between pt-2 border-t border-[#E6E2DB] font-semibold text-[#1F1B18]">
                <span>{t('Custo direto do lote', 'Costo directo del lote')}</span>
                <span className="font-mono tabular-nums">{formatBRL(b.directBatchCost)}</span>
              </div>
              <div className="flex justify-between font-semibold text-[#5C2A35]">
                <span>
                  {t('Custo direto por', 'Costo directo por')} {recipe.yieldUnit}
                </span>
                <span className="font-mono tabular-nums">{formatBRL(b.directUnitCost)}</span>
              </div>
              {(recipe.deliveryCostPerUnit > 0 || recipe.paymentFeePercent > 0) && (
                <div className="pt-1 text-xs text-[#6B645C]">
                  {t('Adicionais por venda: entrega', 'Adicionales por venta: entrega')}{' '}
                  {formatBRL(recipe.deliveryCostPerUnit)}/un ·{' '}
                  {t('taxa de pagamento', 'comisión de pago')}{' '}
                  {formatQty(recipe.paymentFeePercent)}%
                </div>
              )}
            </div>
          </div>

          <div className="space-y-3">
            <div>
              <h2 className="font-display text-xl font-semibold text-[#1F1B18]">
                {t('Panorama por percentual', 'Panorama por porcentaje')}
              </h2>
              <p className="text-xs text-[#6B645C]">
                {t(
                  `Aplicado sobre o custo direto (${formatBRL(b.directUnitCost)}/${recipe.yieldUnit}). Percentual escolhido nesta receita: ${formatQty(b.chosenProfitPercent)}%.`,
                  `Aplicado sobre el costo directo (${formatBRL(b.directUnitCost)}/${recipe.yieldUnit}). Porcentaje elegido en esta receta: ${formatQty(b.chosenProfitPercent)}%.`
                )}
              </p>
            </div>
            <table className="w-full text-sm border-collapse">
              <thead>
                <tr className="border-b border-[#E6E2DB] text-xs font-medium text-[#6B645C]">
                  <th className="py-1.5 text-left">{t('% s/ direto', '% s/ directo')}</th>
                  <th className="py-1.5 text-right">{t('Preço/un', 'Precio/un')}</th>
                  <th className="py-1.5 text-right">{t('Lucro/un', 'Ganancia/un')}</th>
                  <th className="py-1.5 text-right">{t('Lucro lote', 'Ganancia lote')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E6E2DB] font-mono tabular-nums">
                {b.suggestedTiers.map((tier) => (
                  <tr
                    key={tier.marginPercent}
                    className={tier.isChosen ? 'bg-[#F6EEF0] font-semibold' : ''}
                  >
                    <td className="py-2 px-1 font-sans text-[#1F1B18]">
                      +{formatQty(tier.marginPercent)}%
                      {tier.isChosen && (
                        <span className="ml-1.5 text-[10px] font-semibold uppercase text-[#5C2A35]">
                          {t('escolhido', 'elegido')}
                        </span>
                      )}
                    </td>
                    <td className="py-2 text-right font-semibold text-[#5C2A35]">
                      {formatBRL(tier.perUnit)}
                    </td>
                    <td className="py-2 text-right text-[#17573B]">
                      {formatBRL(tier.profitPerUnit)}
                    </td>
                    <td className="py-2 px-1 text-right text-[#1E6F4C]">
                      {formatBRL(tier.profitBatch)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            {(b.retail || b.wholesale) && (
              <div className="pt-3 border-t border-[#E6E2DB] space-y-2 text-xs">
                {b.retail && (
                  <div className="space-y-0.5">
                    <div className="flex flex-wrap justify-between gap-2">
                      <span className="font-medium text-[#1F1B18]">
                        {t('Varejo atual', 'Minorista actual')} ({formatBRL(b.retail.price)}/{recipe.yieldUnit})
                      </span>
                      <span className="font-mono tabular-nums text-[#6B645C]">
                        {t('Lucro', 'Ganancia')}{' '}
                        <strong className={b.retail.profitAfterDirect < 0 ? 'text-[#A83232]' : 'text-[#17573B]'}>
                          {formatBRL(b.retail.profitAfterDirect)}/un
                        </strong>{' '}
                        · {t('Lote', 'Lote')}{' '}
                        <strong className={b.retail.profitAfterDirect < 0 ? 'text-[#A83232]' : 'text-[#1E6F4C]'}>
                          {formatBRL(b.retail.profitAfterDirect * recipe.yieldQty)}
                        </strong>
                      </span>
                    </div>
                    {b.retail.belowDirectCost && (
                      <div className="text-[11px] text-[#A83232]">
                        {t(
                          `Abaixo do custo direto para comprar de novo. Mín.: ${formatBRL(b.retail.minUnitPrice)}/${recipe.yieldUnit}`,
                          `Bajo el costo directo para volver a comprar. Mín.: ${formatBRL(b.retail.minUnitPrice)}/${recipe.yieldUnit}`
                        )}
                      </div>
                    )}
                  </div>
                )}
                {b.wholesale && (
                  <div className="space-y-0.5">
                    <div className="flex flex-wrap justify-between gap-2">
                      <span className="font-medium text-[#1F1B18]">
                        {t('Atacado atual', 'Mayorista actual')} ({formatBRL(b.wholesale.price)}/{recipe.yieldUnit})
                      </span>
                      <span className="font-mono tabular-nums text-[#6B645C]">
                        {t('Lucro', 'Ganancia')}{' '}
                        <strong className={b.wholesale.profitAfterDirect < 0 ? 'text-[#A83232]' : 'text-[#17573B]'}>
                          {formatBRL(b.wholesale.profitAfterDirect)}/un
                        </strong>{' '}
                        · {t('Lote', 'Lote')}{' '}
                        <strong className={b.wholesale.profitAfterDirect < 0 ? 'text-[#A83232]' : 'text-[#1E6F4C]'}>
                          {formatBRL(b.wholesale.profitAfterDirect * recipe.yieldQty)}
                        </strong>
                      </span>
                    </div>
                    {b.wholesale.belowDirectCost && (
                      <div className="text-[11px] text-[#A83232]">
                        {t(
                          `Abaixo do custo direto para comprar de novo. Mín.: ${formatBRL(b.wholesale.minUnitPrice)}/${recipe.yieldUnit}`,
                          `Bajo el costo directo para volver a comprar. Mín.: ${formatBRL(b.wholesale.minUnitPrice)}/${recipe.yieldUnit}`
                        )}
                      </div>
                    )}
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
                  {t('Modo de preparo', 'Modo de preparación')}
                </h2>
                <p className="text-sm text-[#1F1B18] whitespace-pre-line leading-relaxed">
                  {recipe.instructions}
                </p>
              </div>
            )}

            {recipe.notes.trim() && (
              <div className="space-y-2">
                <h2 className="font-display text-xl font-semibold text-[#1F1B18]">
                  {t('Observações', 'Observaciones')}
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
