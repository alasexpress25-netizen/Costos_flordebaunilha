import {
  AlertTriangle,
  ArrowLeft,
  History,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  areUnitsCompatible,
  calculateIngredientPriceImpact,
  formatBRL,
  formatDateBR,
  formatPercent,
  formatQty,
  formatSignedBRL,
  getBaseUnitLabel,
  getRecipesUsingIngredient,
  toBaseUnitQty,
} from '../lib/calc';
import { generateId } from '../lib/state';
import { BatchPrices } from './BatchPrices';
import type {
  AppData,
  BatchPriceChange,
  Ingredient,
  IngredientCategory,
  RecipeImpact,
  Unit,
} from '../types';

interface IngredientsProps {
  data: AppData;
  returnToEditorLabel?: string | null;
  onReturnToEditor?: () => void;
  onSaveIngredient: (
    ingredient: Ingredient,
    isNew: boolean,
    original: Ingredient | null
  ) => Promise<{ ok: boolean; error: string | null }>;
  onDeleteIngredient: (ingredientId: string) => void;
  onSaveBatchPrices: (changes: BatchPriceChange[]) => Promise<{ ok: boolean; error: string | null }>;
}

const ALL_UNITS: { value: Unit; label: string }[] = [
  { value: 'g', label: 'g (gramas)' },
  { value: 'kg', label: 'kg (quilos)' },
  { value: 'ml', label: 'ml (mililitros)' },
  { value: 'L', label: 'L (litros)' },
  { value: 'un', label: 'un (unidades)' },
];

function createEmptyIngredient(defaultCategory: IngredientCategory = 'ingrediente'): Ingredient {
  return {
    id: generateId(defaultCategory === 'embalagem' ? 'emb' : 'ing'),
    name: '',
    category: defaultCategory,
    packageQty: 1,
    packageUnit: defaultCategory === 'embalagem' ? 'un' : 'kg',
    packagePrice: 0,
    supplier: '',
    lastPurchaseDate: new Date().toISOString().split('T')[0],
    priceHistory: [],
  };
}

function getNormalizedUnitCostLabel(ing: Ingredient): string {
  const baseQty = toBaseUnitQty(ing.packageQty, ing.packageUnit);
  if (baseQty <= 0) return '—';
  const baseUnit = getBaseUnitLabel(ing.packageUnit);
  const perBase = ing.packagePrice / baseQty;
  if (baseUnit === 'g') return `${formatBRL(perBase * 1000)}/kg`;
  if (baseUnit === 'ml') return `${formatBRL(perBase * 1000)}/L`;
  return `${formatBRL(perBase)}/un`;
}

export function Ingredients({
  data,
  returnToEditorLabel,
  onReturnToEditor,
  onSaveIngredient,
  onDeleteIngredient,
  onSaveBatchPrices,
}: IngredientsProps) {
  const [viewMode, setViewMode] = useState<'catalog' | 'batch'>('catalog');
  const [categoryFilter, setCategoryFilter] = useState<'all' | IngredientCategory>('all');
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<{ item: Ingredient; isNew: boolean; original: Ingredient | null } | null>(null);
  const [expandedHistoryId, setExpandedHistoryId] = useState<string | null>(null);
  const [lastImpact, setLastImpact] = useState<{ ingredientName: string; oldPrice: number; newPrice: number; impacts: RecipeImpact[] } | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [savingItem, setSavingItem] = useState(false);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return data.ingredients
      .filter((item) => {
        if (categoryFilter !== 'all' && item.category !== categoryFilter) return false;
        if (
          q &&
          !item.name.toLowerCase().includes(q) &&
          !item.supplier.toLowerCase().includes(q)
        ) {
          return false;
        }
        return true;
      })
      .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  }, [data.ingredients, categoryFilter, search]);

  const incompatibleWarning = useMemo(() => {
    if (!editing || editing.isNew || !editing.original) return null;
    if (areUnitsCompatible(editing.original.packageUnit, editing.item.packageUnit)) return null;
    const usedIn = getRecipesUsingIngredient(editing.original.id, data.recipes);
    if (usedIn.length === 0) return null;
    return {
      fromUnit: editing.original.packageUnit,
      toUnit: editing.item.packageUnit,
      recipes: usedIn,
    };
  }, [editing, data.recipes]);

  const openNew = (cat: IngredientCategory = 'ingrediente') => {
    setFormError(null);
    setEditing({ item: createEmptyIngredient(cat), isNew: true, original: null });
  };

  const openEdit = (ing: Ingredient) => {
    setFormError(null);
    setEditing({ item: { ...ing, priceHistory: [...ing.priceHistory] }, isNew: false, original: ing });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing || savingItem) return;
    const { item, isNew, original } = editing;

    if (!item.name.trim()) {
      setFormError('Informe o nome do item.');
      return;
    }
    if (item.packageQty <= 0) {
      setFormError('A quantidade da embalagem deve ser maior que zero.');
      return;
    }
    if (item.packagePrice < 0) {
      setFormError('O preço não pode ser negativo.');
      return;
    }

    let finalItem: Ingredient = { ...item, name: item.name.trim() };
    let pendingImpact: { ingredientName: string; oldPrice: number; newPrice: number; impacts: RecipeImpact[] } | null = null;

    // Record price history when price/qty/unit changes on an existing item
    if (!isNew && original) {
      const priceChanged =
        Math.abs(original.packagePrice - finalItem.packagePrice) >= 0.005 ||
        original.packageQty !== finalItem.packageQty ||
        original.packageUnit !== finalItem.packageUnit;

      if (priceChanged) {
        const entryDate = original.lastPurchaseDate || new Date().toISOString().split('T')[0];
        finalItem = {
          ...finalItem,
          lastPurchaseDate: new Date().toISOString().split('T')[0],
          priceHistory: [
            {
              date: entryDate,
              price: original.packagePrice,
              packageQty: original.packageQty,
              unit: original.packageUnit,
              supplier: original.supplier || undefined,
            },
            ...original.priceHistory,
          ].slice(0, 20),
        };

        const impacts = calculateIngredientPriceImpact(data, finalItem);
        pendingImpact = {
          ingredientName: finalItem.name,
          oldPrice: original.packagePrice,
          newPrice: finalItem.packagePrice,
          impacts,
        };
      }
    }

    setFormError(null);
    setSavingItem(true);
    const result = await onSaveIngredient(finalItem, isNew, original);
    setSavingItem(false);

    if (!result.ok) {
      // Keep the editing form open so user never loses typed changes
      setFormError(result.error || 'Não foi possível salvar o item.');
      return;
    }

    if (pendingImpact) {
      setLastImpact(pendingImpact);
    }
    setEditing(null);
    setFormError(null);
  };

  return (
    <div className="space-y-6">
      {/* Return banner when coming from RecipeEditor */}
      {onReturnToEditor && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3 bg-[#F6EEF0] border border-[#DFC6CC] rounded-md">
          <div className="text-sm text-[#5C2A35]">
            Seu rascunho da receita{' '}
            <strong className="font-semibold">
              {returnToEditorLabel || 'em edição'}
            </strong>{' '}
            está preservado.
          </div>
          <button
            type="button"
            onClick={onReturnToEditor}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-sm font-medium text-white bg-[#5C2A35] hover:bg-[#471F28] rounded-md transition-colors whitespace-nowrap self-start sm:self-auto cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Voltar à receita</span>
          </button>
        </div>
      )}

      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-semibold tracking-tight text-[#1F1B18]">
            Ingredientes e Embalagens
          </h1>
          <p className="mt-1 text-sm text-[#6B645C]">
            Ao atualizar um preço, o anterior é salvo no histórico e você vê o impacto imediato em cada receita.
          </p>
        </div>

        {viewMode === 'catalog' && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => openNew('embalagem')}
              className="px-3.5 py-2 text-sm font-medium text-[#1F1B18] bg-white border border-[#E6E2DB] hover:bg-[#F3F0EB] rounded-md transition-colors whitespace-nowrap cursor-pointer"
            >
              + Embalagem
            </button>
            <button
              type="button"
              onClick={() => openNew('ingrediente')}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-[#5C2A35] hover:bg-[#471F28] rounded-md transition-colors whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Novo ingrediente</span>
            </button>
          </div>
        )}
      </div>

      {/* View Mode Tabs: Cadastro | Preços em lote */}
      <div className="border-b border-[#E6E2DB]">
        <div className="flex items-center gap-6 -mb-px">
          <button
            type="button"
            onClick={() => setViewMode('catalog')}
            className={`pb-3 text-sm font-medium border-b-2 transition-colors cursor-pointer ${
              viewMode === 'catalog'
                ? 'border-[#5C2A35] text-[#5C2A35]'
                : 'border-transparent text-[#6B645C] hover:text-[#1F1B18]'
            }`}
          >
            Cadastro
          </button>
          <button
            type="button"
            onClick={() => setViewMode('batch')}
            className={`pb-3 text-sm font-medium border-b-2 transition-colors cursor-pointer ${
              viewMode === 'batch'
                ? 'border-[#5C2A35] text-[#5C2A35]'
                : 'border-transparent text-[#6B645C] hover:text-[#1F1B18]'
            }`}
          >
            Preços em lote
          </button>
        </div>
      </div>

      {data.ingredients.some((i) => i.isExample) && (
        <div className="px-4 py-3 bg-[#FBF4E7] border border-[#E6D0A7] rounded-md text-xs sm:text-sm text-[#7A5318]">
          Os fornecedores, datas e preços iniciais são{' '}
          <strong>exemplos fictícios para testar</strong>. Atualize cada item com os valores pagos nas suas compras reais.
        </div>
      )}

      {viewMode === 'batch' ? (
        <BatchPrices ingredients={data.ingredients} onSaveBatch={onSaveBatchPrices} />
      ) : (
        <>

      {/* Price Change Impact Report */}
      {lastImpact && (
        <section className="bg-white border border-[#DFC6CC] rounded-lg p-5 space-y-3">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h2 className="font-display text-lg font-semibold text-[#1F1B18]">
                Impacto da atualização de preço: {lastImpact.ingredientName}
              </h2>
              <p className="text-sm text-[#6B645C] mt-0.5">
                Embalagem atualizada de{' '}
                <span className="font-mono tabular-nums">{formatBRL(lastImpact.oldPrice)}</span>{' '}
                para{' '}
                <span className="font-mono tabular-nums font-medium text-[#1F1B18]">
                  {formatBRL(lastImpact.newPrice)}
                </span>
                . O preço anterior foi registrado no histórico.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setLastImpact(null)}
              aria-label="Fechar resumo de impacto"
              className="p-1 text-[#8C847B] hover:text-[#1F1B18] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {lastImpact.impacts.length === 0 ? (
            <p className="text-sm text-[#6B645C]">
              Nenhuma receita cadastrada foi afetada por esta alteração.
            </p>
          ) : (
            <div className="overflow-x-auto border-t border-[#E6E2DB] pt-2">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-xs text-[#6B645C]">
                    <th className="py-1.5 text-left font-medium">Receita afetada</th>
                    <th className="py-1.5 text-right font-medium">Custo anterior/un</th>
                    <th className="py-1.5 text-right font-medium">Novo custo/un</th>
                    <th className="py-1.5 text-right font-medium">Variação</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E6E2DB]">
                  {lastImpact.impacts.map((imp) => (
                    <tr key={imp.recipeId}>
                      <td className="py-2 text-[#1F1B18]">
                        {imp.recipeName}
                        {imp.isSubrecipe && (
                          <span className="ml-2 text-xs text-[#8C847B]">(subreceita)</span>
                        )}
                      </td>
                      <td className="py-2 text-right font-mono tabular-nums text-[#6B645C]">
                        {formatBRL(imp.oldUnitCost)}
                      </td>
                      <td className="py-2 text-right font-mono tabular-nums font-medium text-[#1F1B18]">
                        {formatBRL(imp.newUnitCost)}
                      </td>
                      <td
                        className={`py-2 text-right font-mono tabular-nums font-medium ${
                          imp.diffUnitCost > 0 ? 'text-[#A83232]' : 'text-[#1E6F4C]'
                        }`}
                      >
                        {formatSignedBRL(imp.diffUnitCost)} ({imp.diffPercent > 0 ? '+' : ''}
                        {formatPercent(imp.diffPercent)})
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* Inline Editor Card */}
      {editing && (
        <form
          onSubmit={handleSubmit}
          className="bg-white border border-[#5C2A35]/40 rounded-lg p-5 sm:p-6 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-semibold text-[#1F1B18]">
              {editing.isNew ? 'Cadastrar item' : `Editar: ${editing.original?.name}`}
            </h2>
            <button
              type="button"
              onClick={() => setEditing(null)}
              className="p-1.5 text-[#8C847B] hover:text-[#1F1B18] cursor-pointer"
              aria-label="Cancelar edição"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {formError && (
            <p className="text-sm text-[#A83232] bg-[#FBECEC] px-3 py-2 rounded-md">
              {formError}
            </p>
          )}

          {incompatibleWarning && (
            <div className="flex items-start gap-2.5 p-3.5 bg-[#FBF4E7] border border-[#E6D0A7] text-[#9A6B25] rounded-md text-sm">
              <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
              <div>
                <p className="font-medium">
                  Atenção: alteração de unidade incompatível ({incompatibleWarning.fromUnit} →{' '}
                  {incompatibleWarning.toUnit})
                </p>
                <p className="mt-0.5 text-xs">
                  Este item está sendo usado em:{' '}
                  <strong>{incompatibleWarning.recipes.map((r) => r.name).join(', ')}</strong>.
                  Se confirmar, revise a unidade nas receitas afetadas para não zerar o custo delas.
                </p>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-12 gap-4">
            <div className="sm:col-span-5">
              <label className="block text-xs font-medium text-[#6B645C] mb-1">Nome</label>
              <input
                type="text"
                value={editing.item.name}
                onChange={(e) =>
                  setEditing({ ...editing, item: { ...editing.item, name: e.target.value } })
                }
                placeholder="Ex.: Leite condensado integral"
                className="w-full h-10 px-3 text-sm bg-white border border-[#E6E2DB] rounded-md text-[#1F1B18]"
              />
            </div>

            <div className="sm:col-span-3">
              <label className="block text-xs font-medium text-[#6B645C] mb-1">Tipo</label>
              <select
                value={editing.item.category}
                onChange={(e) =>
                  setEditing({
                    ...editing,
                    item: { ...editing.item, category: e.target.value as IngredientCategory },
                  })
                }
                className="w-full h-10 px-3 text-sm bg-white border border-[#E6E2DB] rounded-md text-[#1F1B18]"
              >
                <option value="ingrediente">Ingrediente</option>
                <option value="embalagem">Embalagem</option>
              </select>
            </div>

            <div className="sm:col-span-4">
              <label className="block text-xs font-medium text-[#6B645C] mb-1">Fornecedor</label>
              <input
                type="text"
                value={editing.item.supplier}
                onChange={(e) =>
                  setEditing({ ...editing, item: { ...editing.item, supplier: e.target.value } })
                }
                placeholder="Ex.: Atacadão Doce Sabor"
                className="w-full h-10 px-3 text-sm bg-white border border-[#E6E2DB] rounded-md text-[#1F1B18]"
              />
            </div>

            <div className="sm:col-span-3">
              <label className="block text-xs font-medium text-[#6B645C] mb-1">
                Qtd. na embalagem
              </label>
              <input
                type="number"
                min="0.01"
                step="any"
                value={editing.item.packageQty || ''}
                onChange={(e) =>
                  setEditing({
                    ...editing,
                    item: { ...editing.item, packageQty: parseFloat(e.target.value) || 0 },
                  })
                }
                className="w-full h-10 px-3 text-sm font-mono tabular-nums bg-white border border-[#E6E2DB] rounded-md text-[#1F1B18]"
              />
            </div>

            <div className="sm:col-span-3">
              <label className="block text-xs font-medium text-[#6B645C] mb-1">Unidade</label>
              <select
                value={editing.item.packageUnit}
                onChange={(e) =>
                  setEditing({
                    ...editing,
                    item: { ...editing.item, packageUnit: e.target.value as Unit },
                  })
                }
                className="w-full h-10 px-3 text-sm bg-white border border-[#E6E2DB] rounded-md text-[#1F1B18]"
              >
                {ALL_UNITS.map((u) => (
                  <option key={u.value} value={u.value}>
                    {u.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-3">
              <label className="block text-xs font-medium text-[#6B645C] mb-1">
                Preço pago (R$)
              </label>
              <input
                type="number"
                min="0"
                step="0.01"
                value={editing.item.packagePrice === 0 ? '' : editing.item.packagePrice}
                onChange={(e) =>
                  setEditing({
                    ...editing,
                    item: { ...editing.item, packagePrice: parseFloat(e.target.value) || 0 },
                  })
                }
                placeholder="0,00"
                className="w-full h-10 px-3 text-sm font-mono tabular-nums bg-white border border-[#E6E2DB] rounded-md text-[#1F1B18]"
              />
            </div>

            <div className="sm:col-span-3">
              <label className="block text-xs font-medium text-[#6B645C] mb-1">
                Data da compra
              </label>
              <input
                type="date"
                value={editing.item.lastPurchaseDate}
                onChange={(e) =>
                  setEditing({
                    ...editing,
                    item: { ...editing.item, lastPurchaseDate: e.target.value },
                  })
                }
                className="w-full h-10 px-3 text-sm bg-white border border-[#E6E2DB] rounded-md text-[#1F1B18]"
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#E6E2DB]">
            <button
              type="button"
              onClick={() => setEditing(null)}
              className="px-4 py-2 text-sm font-medium text-[#6B645C] hover:text-[#1F1B18] cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={savingItem}
              className="px-4 py-2 text-sm font-medium text-white bg-[#5C2A35] hover:bg-[#471F28] disabled:opacity-60 rounded-md transition-colors cursor-pointer"
            >
              {savingItem
                ? 'Salvando...'
                : editing.isNew
                  ? 'Cadastrar item'
                  : 'Salvar alterações'}
            </button>
          </div>
        </form>
      )}

      {/* Filter & Search */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="inline-flex items-center p-1 bg-[#F3F0EB] rounded-md self-start">
          {(
            [
              { id: 'all', label: `Todos (${data.ingredients.length})` },
              {
                id: 'ingrediente',
                label: `Ingredientes (${data.ingredients.filter((i) => i.category === 'ingrediente').length})`,
              },
              {
                id: 'embalagem',
                label: `Embalagens (${data.ingredients.filter((i) => i.category === 'embalagem').length})`,
              },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setCategoryFilter(tab.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-sm transition-colors whitespace-nowrap cursor-pointer ${
                categoryFilter === tab.id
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
            placeholder="Buscar item ou fornecedor..."
            className="w-full h-10 pl-9 pr-3 text-sm bg-white border border-[#E6E2DB] rounded-md text-[#1F1B18] placeholder:text-[#8C847B]"
          />
        </div>
      </div>

      {/* Ingredients Table */}
      <div className="bg-white border border-[#E6E2DB] rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#E6E2DB] bg-[#FAF9F7] text-xs font-medium text-[#6B645C]">
                <th className="py-3 px-4">Item</th>
                <th className="py-3 px-3">Fornecedor</th>
                <th className="py-3 px-3 text-right">Embalagem</th>
                <th className="py-3 px-3 text-right">Preço</th>
                <th className="py-3 px-3 text-right">Custo base</th>
                <th className="py-3 px-3 text-right">Última compra</th>
                <th className="py-3 px-4 text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E6E2DB] text-sm">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 px-4 text-center text-[#6B645C]">
                    Nenhum item encontrado.
                  </td>
                </tr>
              ) : (
                filtered.map((item) => {
                  const usedCount = getRecipesUsingIngredient(item.id, data.recipes).length;
                  const showHistory = expandedHistoryId === item.id;

                  return (
                    <tr key={item.id} className="group align-top hover:bg-[#FAF9F7]/70 transition-colors">
                      <td className="py-3 px-4">
                        <div className="font-medium text-[#1F1B18]">{item.name}</div>
                        <div className="text-xs text-[#8C847B]">
                          {item.category === 'embalagem' ? 'Embalagem' : 'Ingrediente'}
                          {usedCount > 0 &&
                            ` · usado em ${usedCount} ${usedCount === 1 ? 'receita' : 'receitas'}`}
                          {item.isExample && (
                            <span className="text-[#9A6B25]"> · Exemplo fictício</span>
                          )}
                        </div>

                        {showHistory && (
                          <div className="mt-2.5 pt-2 border-t border-[#E6E2DB] text-xs space-y-1">
                            <div className="font-medium text-[#6B645C]">Histórico de preços</div>
                            {item.priceHistory.length === 0 ? (
                              <div className="text-[#8C847B]">Sem alterações anteriores registradas.</div>
                            ) : (
                              item.priceHistory.map((h, idx) => (
                                <div
                                  key={`${h.date}-${idx}`}
                                  className="flex flex-wrap items-center gap-x-2 text-[#6B645C]"
                                >
                                  <span className="font-mono">{formatDateBR(h.date)}</span>
                                  <span aria-hidden="true">·</span>
                                  <span className="font-mono font-medium text-[#1F1B18]">
                                    {formatBRL(h.price)}
                                  </span>
                                  <span aria-hidden="true">·</span>
                                  <span>
                                    {formatQty(h.packageQty)}
                                    {h.unit}
                                  </span>
                                  {h.supplier && (
                                    <>
                                      <span aria-hidden="true">·</span>
                                      <span>{h.supplier}</span>
                                    </>
                                  )}
                                </div>
                              ))
                            )}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-3 text-[#6B645C] text-xs sm:text-sm">
                        {item.supplier || '—'}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-[#6B645C] whitespace-nowrap">
                        {formatQty(item.packageQty)} {item.packageUnit}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums font-semibold text-[#1F1B18] whitespace-nowrap">
                        {formatBRL(item.packagePrice)}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-[#5C2A35] whitespace-nowrap">
                        {getNormalizedUnitCostLabel(item)}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-xs text-[#6B645C] whitespace-nowrap">
                        {formatDateBR(item.lastPurchaseDate)}
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedHistoryId(showHistory ? null : item.id)
                            }
                            title={`Histórico (${item.priceHistory.length})`}
                            aria-label={`Ver histórico de preços de ${item.name}`}
                            className={`p-1.5 rounded transition-colors cursor-pointer ${
                              showHistory
                                ? 'bg-[#F6EEF0] text-[#5C2A35]'
                                : 'text-[#6B645C] hover:text-[#1F1B18] hover:bg-[#F3F0EB]'
                            }`}
                          >
                            <History className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => openEdit(item)}
                            title="Editar / atualizar preço"
                            aria-label={`Editar ${item.name}`}
                            className="p-1.5 text-[#6B645C] hover:text-[#5C2A35] hover:bg-[#F6EEF0] rounded transition-colors cursor-pointer"
                          >
                            <Pencil className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteIngredient(item.id)}
                            title="Excluir"
                            aria-label={`Excluir ${item.name}`}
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
        </>
      )}
    </div>
  );
}
