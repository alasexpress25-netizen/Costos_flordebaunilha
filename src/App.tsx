import { AlertTriangle, CheckCircle2, CloudOff, RefreshCw, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Agenda } from './components/Agenda';
import { ConfigPendingScreen } from './components/ConfigPendingScreen';
import { Customers } from './components/Customers';
import { Dashboard } from './components/Dashboard';
import { Finance } from './components/Finance';
import { Header } from './components/Header';
import { Ingredients } from './components/Ingredients';
import { Labels } from './components/Labels';
import { LoginScreen } from './components/LoginScreen';
import { Orders } from './components/Orders';
import { ProductionScreen } from './components/ProductionScreen';
import { PWAUpdateBanner } from './components/PWAUpdateBanner';
import { RecipeEditor } from './components/RecipeEditor';
import { RecipesList } from './components/RecipesList';
import { SettingsView } from './components/Settings';
import { Stock } from './components/Stock';
import { TechnicalSheet } from './components/TechnicalSheet';
import { getRecipeLaborRate, getRecipesUsingIngredient, getRecipesUsingSubrecipe } from './lib/calc';
import { useI18n } from './lib/i18n';
import { buildProductionLogNote } from './lib/production';
import {
  deleteRecipePhotoFromR2,
  extractManagedR2Key,
  isManagedR2PhotoUrl,
} from './lib/r2Upload';
import { computeStockBalances } from './lib/stock';
import { createSeedData } from './lib/seedData';
import {
  generateId,
  loadLastServerUpdatedAtForUser,
  loadLocalDataForUser,
  loadSupabaseConfig,
  saveLastServerUpdatedAtForUser,
  saveLocalDataForUser,
  saveSupabaseConfig,
} from './lib/state';
import {
  getCurrentUser,
  isSupabaseConfigured,
  saveRemoteData,
  signInWithEmail,
  signOutSupabase,
} from './lib/supabaseClient';
import {
  deleteAgendaRow,
  deleteCustomerRow,
  deleteFinanceRow,
  loadModulesData,
  saveAgendaRow,
  saveCustomerRow,
  saveFinanceRow,
} from './lib/supabaseModules';
import {
  insertStockMovementsBatch,
  loadStockData,
  registerPurchaseEntry,
  upsertStockMinimum,
} from './lib/supabaseStock';
import {
  deleteIngredientRow,
  deleteRecipeRow,
  loadNormalizedData,
  replaceAllInTables,
  saveBatchPrices,
  saveSettingsRow,
  upsertIngredientRow,
  upsertRecipeRow,
} from './lib/supabaseTables';
import type {
  ActiveRoute,
  AgendaItem,
  AgendaStatus,
  AppData,
  BatchPriceChange,
  Customer,
  FinanceEntry,
  FinanceEntryType,
  Ingredient,
  OrderRecord,
  Recipe,
  Settings,
  StockDeductionLine,
  StockMovement,
  StockMovementType,
  SupabaseConfig,
  SyncStatus,
  Unit,
} from './types';

function todayIsoDate(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
    now.getDate()
  ).padStart(2, '0')}`;
}

function formatTimeHHMM(date: Date = new Date(), locale: string = 'pt-BR'): string {
  return date.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
}

function createEmptyRecipe(defaultOperationalRate: number): Recipe {
  return {
    id: generateId('rec'),
    name: '',
    category: 'Doces Finos',
    isSubrecipe: false,
    yieldQty: 12,
    yieldUnit: 'un',
    prepTimeMinutes: 60,
    operationalLevel: 'moderada',
    manualOperationalRate: defaultOperationalRate,
    laborLevel: 'global',
    manualLaborRate: null,
    wastePercent: 0,
    deliveryCostPerUnit: 0,
    paymentFeePercent: 0,
    profitPercent: 100,
    currentRetailPrice: 0,
    currentWholesalePrice: 0,
    photoUrl: '',
    instructions: '',
    notes: '',
    ingredients: [],
    subrecipes: [],
    packaging: [],
    updatedAt: new Date().toISOString(),
  };
}

interface ConfirmDialogState {
  title: string;
  description: string;
  confirmLabel: string;
  onConfirm: () => void;
}

interface ScheduleDraftState {
  order: OrderRecord;
  customerId: string | null;
  title: string;
  deliveryDate: string;
  deliveryTime: string;
  description: string;
  saving: boolean;
  error: string | null;
}

interface RevenueDraftState {
  order: OrderRecord;
  description: string;
  amount: string;
  date: string;
  category: string;
  paid: boolean;
  notes: string;
  saving: boolean;
  error: string | null;
}

export default function App() {
  const { lang, t } = useI18n();
  const locale = lang === 'es' ? 'es' : 'pt-BR';
  const tRef = useRef(t);
  tRef.current = t;
  const localeRef = useRef(locale);
  localeRef.current = locale;

  const [data, setData] = useState<AppData | null>(null);
  const [route, setRoute] = useState<ActiveRoute>('dashboard');

  // Recipe editor draft preserved across navigation to Ingredients ("Gerenciar Cadastro")
  const [editorDraft, setEditorDraft] = useState<{ recipe: Recipe; isNew: boolean } | null>(null);
  const [returnToEditor, setReturnToEditor] = useState(false);
  const sessionUploadedR2UrlsRef = useRef<string[]>([]);

  // Sheet view target
  const [sheetRecipe, setSheetRecipe] = useState<Recipe | null>(null);
  const [sheetReturnRoute, setSheetReturnRoute] = useState<ActiveRoute>('dashboard');

  // Supabase sync state (strictly from VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY)
  const [supabaseConfig, setSupabaseConfig] = useState<SupabaseConfig>(() => loadSupabaseConfig());
  const [supabaseUserEmail, setSupabaseUserEmail] = useState<string | null>(null);
  const [authChecking, setAuthChecking] = useState<boolean>(() =>
    isSupabaseConfigured(loadSupabaseConfig())
  );
  const [dataLoading, setDataLoading] = useState<boolean>(false);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>({
    state: 'local',
    message: 'Login necessário',
  });
  const [tablesReady, setTablesReady] = useState<boolean>(false);
  const [migratedNotice, setMigratedNotice] = useState<boolean>(false);
  const [writeError, setWriteError] = useState<string | null>(null);
  const serverUpdatedAtRef = useRef<string | null>(null);
  const saveTimerRef = useRef<number | null>(null);
  const settingsTimerRef = useRef<number | null>(null);
  const skipNextAutoSaveRef = useRef(true);

  // Stock module state
  const [stockMovements, setStockMovements] = useState<StockMovement[]>([]);
  const [stockMinimums, setStockMinimums] = useState<Record<string, number>>({});
  const [stockServerBalances, setStockServerBalances] = useState<Record<string, number>>({});
  const [stockTablesReady, setStockTablesReady] = useState<boolean>(false);
  const [stockLoading, setStockLoading] = useState<boolean>(false);
  const [produceRecipe, setProduceRecipe] = useState<Recipe | null>(null);
  const [produceReturnRoute, setProduceReturnRoute] = useState<ActiveRoute>('dashboard');

  // Additional modules state (Clientes, Agenda, Financeiro)
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [agendaItems, setAgendaItems] = useState<AgendaItem[]>([]);
  const [financeEntries, setFinanceEntries] = useState<FinanceEntry[]>([]);
  const [modulesTablesReady, setModulesTablesReady] = useState<boolean>(false);
  const [modulesLoading, setModulesLoading] = useState<boolean>(false);
  const [scheduleDraft, setScheduleDraft] = useState<ScheduleDraftState | null>(null);
  const [revenueDraft, setRevenueDraft] = useState<RevenueDraftState | null>(null);

  // Toast & Confirm modal
  const [toast, setToast] = useState<string | null>(null);
  const [confirmDialog, setConfirmDialog] = useState<ConfirmDialogState | null>(null);

  const showToast = useCallback((message: string) => {
    setToast(message);
    window.setTimeout(() => {
      setToast((prev) => (prev === message ? null : prev));
    }, 3200);
  }, []);

  const pullStockFromSupabase = useCallback(async (cfg: SupabaseConfig) => {
    setStockLoading(true);
    const sres = await loadStockData(cfg);
    setStockTablesReady(sres.tablesReady);
    if (!sres.error) {
      setStockMovements(sres.movements);
      setStockMinimums(sres.minimums);
      setStockServerBalances(sres.serverBalances);
    }
    setStockLoading(false);
  }, []);

  const pullModulesFromSupabase = useCallback(async (cfg: SupabaseConfig) => {
    setModulesLoading(true);
    const mres = await loadModulesData(cfg);
    setModulesTablesReady(mres.tablesReady);
    if (!mres.error) {
      setCustomers(mres.customers);
      setAgendaItems(mres.agenda);
      setFinanceEntries(mres.finance);
    }
    setModulesLoading(false);
  }, []);

  // Load account data strictly AFTER Supabase authentication succeeds
  const pullFromSupabase = useCallback(async (cfg: SupabaseConfig, email: string) => {
    setDataLoading(true);
    setWriteError(null);
    setSyncStatus({ state: 'saving', message: tRef.current('Sincronizando...', 'Sincronizando...') });
    const res = await loadNormalizedData(cfg, email);

    if (res.error) {
      const cached = loadLocalDataForUser(email);
      serverUpdatedAtRef.current = loadLastServerUpdatedAtForUser(email);
      setTablesReady(res.tablesReady);
      if (cached) {
        skipNextAutoSaveRef.current = true;
        setData(cached);
        setSyncStatus({
          state: 'offline',
          message: tRef.current(
            'Sem conexão — cache desta conta',
            'Sin conexión — caché de esta cuenta'
          ),
        });
      } else {
        setData(null);
        setSyncStatus({
          state: 'error',
          message: tRef.current(
            `Não foi possível carregar os dados: ${res.error}`,
            `No fue posible cargar los datos: ${res.error}`
          ),
        });
      }
      setDataLoading(false);
      return;
    }

    if (res.data) {
      skipNextAutoSaveRef.current = true;
      setTablesReady(res.tablesReady);
      setData(res.data);
      saveLocalDataForUser(email, res.data);
      serverUpdatedAtRef.current = res.updatedAt;
      saveLastServerUpdatedAtForUser(email, res.updatedAt);

      if (res.migrated) {
        setMigratedNotice(true);
      }

      const timeStr = formatTimeHHMM(
        res.updatedAt ? new Date(res.updatedAt) : new Date(),
        localeRef.current
      );
      setSyncStatus({
        state: 'saved',
        message: res.tablesReady
          ? tRef.current(`Salvo às ${timeStr}`, `Guardado a las ${timeStr}`)
          : tRef.current(`Modo legado · ${timeStr}`, `Modo legado · ${timeStr}`),
        timestamp: timeStr,
      });

      if (res.tablesReady) {
        void pullStockFromSupabase(cfg);
      }
      void pullModulesFromSupabase(cfg);
    }

    setDataLoading(false);
  }, [pullStockFromSupabase, pullModulesFromSupabase]);

  useEffect(() => {
    if (!isSupabaseConfigured(supabaseConfig)) {
      setSupabaseUserEmail(null);
      setData(null);
      setAuthChecking(false);
      return;
    }

    let cancelled = false;
    setAuthChecking(true);
    void (async () => {
      try {
        const user = await getCurrentUser(supabaseConfig);
        if (cancelled) return;
        if (user?.email) {
          setSupabaseUserEmail(user.email);
          await pullFromSupabase(supabaseConfig, user.email);
        } else {
          setSupabaseUserEmail(null);
          setData(null);
          serverUpdatedAtRef.current = null;
          setSyncStatus({
            state: 'local',
            message: tRef.current('Login necessário', 'Inicio de sesión necesario'),
          });
        }
      } catch {
        if (!cancelled) {
          setSupabaseUserEmail(null);
          setData(null);
          serverUpdatedAtRef.current = null;
          setSyncStatus({
            state: 'offline',
            message: tRef.current('Sem conexão com o Supabase', 'Sin conexión con Supabase'),
          });
        }
      } finally {
        if (!cancelled) {
          setAuthChecking(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [supabaseConfig, pullFromSupabase]);

  // Persist user-scoped localStorage cache post-login.
  // Only run legacy full-blob Supabase auto-save if relational tables have NOT been created yet.
  useEffect(() => {
    if (!supabaseUserEmail || !data || !isSupabaseConfigured(supabaseConfig)) {
      return;
    }

    if (skipNextAutoSaveRef.current) {
      skipNextAutoSaveRef.current = false;
      return;
    }

    saveLocalDataForUser(supabaseUserEmail, data);

    if (tablesReady) {
      return;
    }

    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    setSyncStatus({ state: 'saving', message: tRef.current('Salvando...', 'Guardando...') });

    saveTimerRef.current = window.setTimeout(() => {
      void (async () => {
        const result = await saveRemoteData(
          supabaseConfig,
          data,
          supabaseUserEmail,
          serverUpdatedAtRef.current,
          false
        );

        if (result.ok) {
          serverUpdatedAtRef.current = result.updatedAt;
          saveLastServerUpdatedAtForUser(supabaseUserEmail, result.updatedAt);
          const timeStr = formatTimeHHMM(new Date(result.updatedAt), localeRef.current);
          setSyncStatus({
            state: 'saved',
            message: tRef.current(`Salvo às ${timeStr}`, `Guardado a las ${timeStr}`),
            timestamp: timeStr,
          });
        } else if (result.conflict) {
          setSyncStatus({
            state: 'conflict',
            message: tRef.current(
              'Outra pessoa alterou os dados no servidor.',
              'Otra persona modificó los datos en el servidor.'
            ),
            serverUpdatedAt: result.serverUpdatedAt,
            serverUpdatedBy: result.serverUpdatedBy,
          });
        } else {
          setSyncStatus({
            state: 'offline',
            message: tRef.current(
              'Sem conexão — cache desta conta',
              'Sin conexión — caché de esta cuenta'
            ),
          });
        }
      })();
    }, 850);

    return () => {
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    };
  }, [data, supabaseConfig, supabaseUserEmail, tablesReady]);

  const handleForceOverwriteCloud = async () => {
    if (!supabaseUserEmail || !data) return;
    setSyncStatus({ state: 'saving', message: t('Salvando...', 'Guardando...') });
    const result = await saveRemoteData(supabaseConfig, data, supabaseUserEmail, null, true);
    if (result.ok) {
      serverUpdatedAtRef.current = result.updatedAt;
      saveLastServerUpdatedAtForUser(supabaseUserEmail, result.updatedAt);
      const timeStr = formatTimeHHMM(new Date(result.updatedAt), locale);
      setSyncStatus({
        state: 'saved',
        message: t(`Salvo às ${timeStr}`, `Guardado a las ${timeStr}`),
        timestamp: timeStr,
      });
      showToast(t('Seus dados foram salvos no servidor.', 'Tus datos se guardaron en el servidor.'));
    } else {
      setSyncStatus({
        state: 'offline',
        message: t('Sem conexão — cache desta conta', 'Sin conexión — caché de esta cuenta'),
      });
    }
  };

  // Navigation handlers
  const handleNavigate = (nextRoute: ActiveRoute) => {
    if (nextRoute !== 'ingredients') setReturnToEditor(false);
    setRoute(nextRoute);
    if (nextRoute === 'stock' && supabaseUserEmail && tablesReady) {
      void pullStockFromSupabase(supabaseConfig);
    }
    if (
      (nextRoute === 'customers' ||
        nextRoute === 'agenda' ||
        nextRoute === 'finance' ||
        nextRoute === 'orders') &&
      supabaseUserEmail
    ) {
      void pullModulesFromSupabase(supabaseConfig);
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleNewRecipe = () => {
    if (!data) return;
    sessionUploadedR2UrlsRef.current = [];
    setEditorDraft({
      recipe: createEmptyRecipe(data.settings.operationalLevels.moderada),
      isNew: true,
    });
    setReturnToEditor(false);
    setRoute('editor');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleEditRecipe = (recipeId: string) => {
    if (!data) return;
    const found = data.recipes.find((r) => r.id === recipeId);
    if (!found) return;
    sessionUploadedR2UrlsRef.current = [];
    setEditorDraft({
      recipe: {
        ...found,
        ingredients: found.ingredients.map((i) => ({ ...i })),
        subrecipes: found.subrecipes.map((s) => ({ ...s })),
        packaging: found.packaging.map((p) => ({ ...p })),
      },
      isNew: false,
    });
    setReturnToEditor(false);
    setRoute('editor');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const getHourlyRate = (settings: Settings): number =>
    settings.monthlyWorkHours > 0
      ? settings.desiredMonthlyIncome / settings.monthlyWorkHours
      : settings.hourlyLaborRate || 25;

  const markSavedNow = () => {
    const now = new Date();
    const iso = now.toISOString();
    const timeStr = formatTimeHHMM(now, locale);
    serverUpdatedAtRef.current = iso;
    if (supabaseUserEmail) saveLastServerUpdatedAtForUser(supabaseUserEmail, iso);
    setSyncStatus({
      state: 'saved',
      message: t(`Salvo às ${timeStr}`, `Guardado a las ${timeStr}`),
      timestamp: timeStr,
    });
  };

  const cleanupObsoleteR2Photos = (candidates: string[], inUseKeys: Set<string>) => {
    if (!supabaseUserEmail || candidates.length === 0) return;
    const obsoleteByKey = new Map<string, string>();
    for (const candidate of candidates) {
      if (!isManagedR2PhotoUrl(candidate)) continue;
      const key = extractManagedR2Key(candidate);
      if (!key || inUseKeys.has(key)) continue;
      if (!obsoleteByKey.has(key)) {
        obsoleteByKey.set(key, candidate);
      }
    }
    if (obsoleteByKey.size === 0) return;
    const obsoleteUrls = Array.from(obsoleteByKey.values());
    void (async () => {
      for (const oldUrl of obsoleteUrls) {
        await deleteRecipePhotoFromR2(supabaseConfig, oldUrl);
      }
    })();
  };

  const handleSaveRecipe = async (saved: Recipe) => {
    if (!data) return;
    setWriteError(null);
    const originalId = saved.id;
    let cleaned: Recipe = { ...saved, isExample: false };
    const previousPhotoUrl = data.recipes.find((r) => r.id === originalId)?.photoUrl ?? '';
    const sessionUploads = [...sessionUploadedR2UrlsRef.current];

    if (tablesReady && supabaseUserEmail) {
      setSyncStatus({ state: 'saving', message: t('Salvando receita...', 'Guardando receta...') });
      const res = await upsertRecipeRow(
        supabaseConfig,
        cleaned,
        data.ingredients,
        getRecipeLaborRate(cleaned, data.settings)
      );
      if (!res.ok) {
        const msg = t(
          `Erro ao salvar receita: ${res.error}`,
          `Error al guardar receta: ${res.error}`
        );
        setWriteError(msg);
        setSyncStatus({ state: 'error', message: t('Erro ao salvar', 'Error al guardar') });
        return; // Mantém o editor aberto e NÃO apaga nada no R2 se falhar
      }
      if (res.id && res.id !== cleaned.id) {
        cleaned = { ...cleaned, id: res.id };
      }
      markSavedNow();
    }

    // Chaves que continuam em uso (receita atual salva + qualquer outra receita)
    const inUseKeys = new Set<string>();
    const currentKey = extractManagedR2Key(cleaned.photoUrl);
    if (currentKey) inUseKeys.add(currentKey);
    for (const r of data.recipes) {
      if (r.id === originalId || r.id === cleaned.id) continue;
      const k = extractManagedR2Key(r.photoUrl);
      if (k) inUseKeys.add(k);
    }

    sessionUploadedR2UrlsRef.current = [];

    setData((prev) => {
      if (!prev) return prev;
      const exists = prev.recipes.some((r) => r.id === originalId || r.id === cleaned.id);
      return {
        ...prev,
        recipes: exists
          ? prev.recipes.map((r) =>
              r.id === originalId || r.id === cleaned.id ? cleaned : r
            )
          : [cleaned, ...prev.recipes],
      };
    });
    setEditorDraft(null);
    setReturnToEditor(false);
    setRoute('dashboard');
    showToast(t(`Receita "${cleaned.name}" salva.`, `Receta "${cleaned.name}" guardada.`));

    // Limpeza silenciosa e não bloqueante no R2 somente após confirmar que salvou
    cleanupObsoleteR2Photos([previousPhotoUrl, ...sessionUploads], inUseKeys);
  };

  const handleRecipePhotoMigrated = (recipeId: string, publicUrl: string) => {
    setData((prev) =>
      prev
        ? {
            ...prev,
            recipes: prev.recipes.map((r) =>
              r.id === recipeId ? { ...r, photoUrl: publicUrl } : r
            ),
          }
        : prev
    );
    setEditorDraft((prev) =>
      prev && prev.recipe.id === recipeId
        ? { ...prev, recipe: { ...prev.recipe, photoUrl: publicUrl } }
        : prev
    );
    if (tablesReady) {
      markSavedNow();
    }
  };

  const handleDuplicateRecipe = async (recipeId: string) => {
    if (!data) return;
    const found = data.recipes.find((r) => r.id === recipeId);
    if (!found) return;
    setWriteError(null);
    const copy: Recipe = {
      ...found,
      id: generateId('rec'),
      name: t(`${found.name} (cópia)`, `${found.name} (copia)`),
      ingredients: found.ingredients.map((i) => ({ ...i })),
      subrecipes: found.subrecipes.map((s) => ({ ...s })),
      packaging: found.packaging.map((p) => ({ ...p })),
      updatedAt: new Date().toISOString(),
    };

    let savedCopy = copy;

    if (tablesReady && supabaseUserEmail) {
      setSyncStatus({ state: 'saving', message: t('Duplicando...', 'Duplicando...') });
      const res = await upsertRecipeRow(
        supabaseConfig,
        savedCopy,
        data.ingredients,
        getRecipeLaborRate(savedCopy, data.settings)
      );
      if (!res.ok) {
        setWriteError(
          t(`Erro ao duplicar receita: ${res.error}`, `Error al duplicar receta: ${res.error}`)
        );
        setSyncStatus({ state: 'error', message: t('Erro ao salvar', 'Error al guardar') });
        return;
      }
      if (res.id && res.id !== savedCopy.id) {
        savedCopy = { ...savedCopy, id: res.id };
      }
      markSavedNow();
    }

    setData((prev) => (prev ? { ...prev, recipes: [savedCopy, ...prev.recipes] } : prev));
    showToast(
      t(`Receita duplicada: "${savedCopy.name}".`, `Receta duplicada: "${savedCopy.name}".`)
    );
  };

  const handleDeleteRecipe = (recipeId: string) => {
    if (!data) return;
    const found = data.recipes.find((r) => r.id === recipeId);
    if (!found) return;
    const parents = getRecipesUsingSubrecipe(recipeId, data.recipes);
    const extra =
      parents.length > 0
        ? t(
            ` Atenção: ela é usada como subreceita em: ${parents.map((p) => p.name).join(', ')}.`,
            ` Atención: se usa como subreceta en: ${parents.map((p) => p.name).join(', ')}.`
          )
        : '';

    setConfirmDialog({
      title: t('Excluir receita?', '¿Eliminar receta?'),
      description: t(
        `Deseja excluir "${found.name}"?${extra}`,
        `¿Deseas eliminar "${found.name}"?${extra}`
      ),
      confirmLabel: t('Excluir receita', 'Eliminar receta'),
      onConfirm: () => {
        void (async () => {
          setWriteError(null);
          if (tablesReady && supabaseUserEmail) {
            setSyncStatus({ state: 'saving', message: t('Excluindo...', 'Eliminando...') });
            const res = await deleteRecipeRow(supabaseConfig, recipeId);
            if (!res.ok) {
              setWriteError(
                t(`Erro ao excluir receita: ${res.error}`, `Error al eliminar receta: ${res.error}`)
              );
              setSyncStatus({ state: 'error', message: t('Erro ao excluir', 'Error al eliminar') });
              setConfirmDialog(null);
              return;
            }
            markSavedNow();
          }

          setData((prev) =>
            prev
              ? {
                  ...prev,
                  recipes: prev.recipes.filter((r) => r.id !== recipeId),
                }
              : prev
          );
          setConfirmDialog(null);
          showToast(t(`Receita "${found.name}" excluída.`, `Receta "${found.name}" eliminada.`));
        })();
      },
    });
  };

  const handleViewSheet = (recipeId: string) => {
    if (!data) return;
    const found = data.recipes.find((r) => r.id === recipeId);
    if (!found) return;
    setSheetReturnRoute(route);
    setSheetRecipe(found);
    setRoute('sheet');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleOpenSheetFromEditor = (draft: Recipe) => {
    setSheetReturnRoute('editor');
    setSheetRecipe(draft);
    setRoute('sheet');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleOpenProduce = (rec: Recipe) => {
    setProduceReturnRoute(route);
    setProduceRecipe(rec);
    setRoute('produce');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleManageIngredientsFromEditor = () => {
    setReturnToEditor(true);
    setRoute('ingredients');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSaveIngredient = async (
    ing: Ingredient,
    isNew: boolean,
    original: Ingredient | null
  ): Promise<{ ok: boolean; error: string | null }> => {
    setWriteError(null);
    const cleaned: Ingredient = { ...ing, isExample: false };

    if (tablesReady && supabaseUserEmail) {
      setSyncStatus({ state: 'saving', message: t('Salvando item...', 'Guardando ítem...') });
      const res = await upsertIngredientRow(
        supabaseConfig,
        cleaned,
        isNew,
        original,
        supabaseUserEmail
      );
      if (!res.ok) {
        setSyncStatus({ state: 'error', message: t('Erro ao salvar', 'Error al guardar') });
        return { ok: false, error: res.error || t('Erro ao salvar item.', 'Error al guardar ítem.') };
      }
      markSavedNow();
    }

    setData((prev) =>
      prev
        ? {
            ...prev,
            ingredients: isNew
              ? [...prev.ingredients, cleaned]
              : prev.ingredients.map((i) => (i.id === cleaned.id ? cleaned : i)),
          }
        : prev
    );
    showToast(
      isNew
        ? t(`"${cleaned.name}" cadastrado.`, `"${cleaned.name}" registrado.`)
        : t(`"${cleaned.name}" atualizado.`, `"${cleaned.name}" actualizado.`)
    );
    return { ok: true, error: null };
  };

  const handleSaveBatchPrices = async (
    changes: BatchPriceChange[]
  ): Promise<{ ok: boolean; error: string | null }> => {
    if (changes.length === 0) return { ok: true, error: null };
    setWriteError(null);

    if (tablesReady && supabaseUserEmail) {
      setSyncStatus({
        state: 'saving',
        message: t('Salvando preços em lote...', 'Guardando precios en lote...'),
      });
      const res = await saveBatchPrices(supabaseConfig, changes, supabaseUserEmail);
      if (!res.ok) {
        setSyncStatus({
          state: 'error',
          message: t('Erro ao salvar lote', 'Error al guardar lote'),
        });
        return {
          ok: false,
          error: res.error || t('Falha ao salvar alterações.', 'Error al guardar cambios.'),
        };
      }
      markSavedNow();
    }

    const updatedMap = new Map<string, Ingredient>();
    for (const { original, updated } of changes) {
      const priceChanged =
        Math.abs(original.packagePrice - updated.packagePrice) >= 0.005 ||
        original.packageQty !== updated.packageQty ||
        original.packageUnit !== updated.packageUnit;

      const nextHistory = priceChanged
        ? [
            {
              date: original.lastPurchaseDate || new Date().toISOString().split('T')[0],
              price: original.packagePrice,
              packageQty: original.packageQty,
              unit: original.packageUnit,
              supplier: original.supplier || undefined,
            },
            ...original.priceHistory,
          ].slice(0, 20)
        : original.priceHistory;

      updatedMap.set(updated.id, { ...updated, isExample: false, priceHistory: nextHistory });
    }

    setData((prev) =>
      prev
        ? {
            ...prev,
            ingredients: prev.ingredients.map((item) => updatedMap.get(item.id) ?? item),
          }
        : prev
    );

    showToast(
      `${changes.length} ${
        changes.length === 1
          ? t('item atualizado', 'ítem actualizado')
          : t('itens atualizados', 'ítems actualizados')
      }.`
    );
    return { ok: true, error: null };
  };

  const handleDeleteIngredient = (ingId: string) => {
    if (!data) return;
    const found = data.ingredients.find((i) => i.id === ingId);
    if (!found) return;
    const usedIn = getRecipesUsingIngredient(ingId, data.recipes);
    const extra =
      usedIn.length > 0
        ? t(
            ` Ele está sendo usado em: ${usedIn.map((r) => r.name).join(', ')}.`,
            ` Se está usando en: ${usedIn.map((r) => r.name).join(', ')}.`
          )
        : '';

    setConfirmDialog({
      title: t('Excluir item do cadastro?', '¿Eliminar ítem del catálogo?'),
      description: t(
        `Deseja excluir "${found.name}"?${extra}`,
        `¿Deseas eliminar "${found.name}"?${extra}`
      ),
      confirmLabel: t('Excluir item', 'Eliminar ítem'),
      onConfirm: () => {
        void (async () => {
          setWriteError(null);
          if (tablesReady && supabaseUserEmail) {
            setSyncStatus({ state: 'saving', message: t('Excluindo...', 'Eliminando...') });
            const res = await deleteIngredientRow(supabaseConfig, found);
            if (!res.ok) {
              setWriteError(
                t(
                  `Erro ao excluir "${found.name}": ${res.error}`,
                  `Error al eliminar "${found.name}": ${res.error}`
                )
              );
              setSyncStatus({ state: 'error', message: t('Erro ao excluir', 'Error al eliminar') });
              setConfirmDialog(null);
              return;
            }
            markSavedNow();
          }

          setData((prev) =>
            prev
              ? {
                  ...prev,
                  ingredients: prev.ingredients.filter((i) => i.id !== ingId),
                }
              : prev
          );
          setConfirmDialog(null);
          showToast(t(`"${found.name}" excluído.`, `"${found.name}" eliminado.`));
        })();
      },
    });
  };

  // Stock handlers
  const handleSaveStockMinimum = async (
    item: Ingredient,
    minQty: number
  ): Promise<{ ok: boolean; error: string | null }> => {
    const res = await upsertStockMinimum(supabaseConfig, item, minQty);
    if (!res.ok) return res;
    setStockMinimums((prev) => ({ ...prev, [item.id]: minQty }));
    return { ok: true, error: null };
  };

  const handleRegisterPurchase = async (params: {
    item: Ingredient;
    qty: number;
    unit: Unit;
    totalPricePaid: number | null;
    updateCatalogPrice: boolean;
    notes: string;
  }): Promise<{ ok: boolean; error: string | null }> => {
    if (!supabaseUserEmail) return { ok: false, error: t('Sessão expirada.', 'Sesión expirada.') };
    const res = await registerPurchaseEntry(supabaseConfig, {
      ...params,
      userEmail: supabaseUserEmail,
    });
    if (res.movement) {
      setStockMovements((prev) => [res.movement!, ...prev]);
      setStockServerBalances({});
    }
    if (res.updatedIngredient) {
      setData((prev) =>
        prev
          ? {
              ...prev,
              ingredients: prev.ingredients.map((i) =>
                i.id === res.updatedIngredient!.id ? res.updatedIngredient! : i
              ),
            }
          : prev
      );
    }
    if (res.error) return { ok: false, error: res.error };
    markSavedNow();
    showToast(
      res.updatedIngredient
        ? t(
            `Entrada registrada e preço de "${params.item.name}" atualizado.`,
            `Entrada registrada y precio de "${params.item.name}" actualizado.`
          )
        : t(
            `Entrada registrada para "${params.item.name}".`,
            `Entrada registrada para "${params.item.name}".`
          )
    );
    return { ok: true, error: null };
  };

  const handleRegisterAdjustment = async (params: {
    item: Ingredient;
    movementType: Extract<StockMovementType, 'ajuste' | 'perda'>;
    direction: 'in' | 'out';
    qty: number;
    unit: Unit;
    notes: string;
  }): Promise<{ ok: boolean; error: string | null }> => {
    if (!supabaseUserEmail) return { ok: false, error: t('Sessão expirada.', 'Sesión expirada.') };
    const signedQty = params.direction === 'in' ? Math.abs(params.qty) : -Math.abs(params.qty);
    const res = await insertStockMovementsBatch(supabaseConfig, [
      {
        itemType: params.item.category,
        itemId: params.item.id,
        movementType: params.movementType,
        quantity: signedQty,
        unit: params.unit,
        notes: params.notes,
        createdBy: supabaseUserEmail,
      },
    ]);
    if (res.error) return { ok: false, error: res.error };
    setStockMovements((prev) => [...res.movements, ...prev]);
    setStockServerBalances({});
    markSavedNow();
    showToast(
      params.movementType === 'perda'
        ? t('Perda registrada.', 'Pérdida registrada.')
        : t('Ajuste registrado.', 'Ajuste registrado.')
    );
    return { ok: true, error: null };
  };

  const handleConfirmProduction = async (params: {
    recipe: Recipe;
    desiredQty: number;
    factor: number;
    activeMinutes: number;
    restMinutes: number;
    estimatedTotalCost: number;
    estimatedTotalSale?: number;
    estimatedNetProfit?: number;
    estimatedTotalGainWithLabor?: number;
    hasSalePrice?: boolean;
    lines: StockDeductionLine[];
    notes: string;
  }): Promise<{ ok: boolean; error: string | null }> => {
    if (!supabaseUserEmail) return { ok: false, error: t('Sessão expirada.', 'Sesión expirada.') };
    const qtyLabel = params.desiredQty.toLocaleString(locale, { maximumFractionDigits: 2 });
    const fullNote = buildProductionLogNote({
      recipeName: params.recipe.name,
      desiredQty: params.desiredQty,
      yieldUnit: params.recipe.yieldUnit,
      factor: params.factor,
      activeMinutes: params.activeMinutes,
      restMinutes: params.restMinutes,
      totalCost: params.estimatedTotalCost,
      totalSale: params.estimatedTotalSale,
      netProfit: params.estimatedNetProfit,
      totalGainWithLabor: params.estimatedTotalGainWithLabor,
      hasSalePrice: params.hasSalePrice,
      userNotes: params.notes,
    });

    const res = await insertStockMovementsBatch(
      supabaseConfig,
      params.lines.map((line) => ({
        itemType: line.itemType,
        itemId: line.itemId,
        movementType: 'saida_producao' as const,
        quantity: -Math.abs(line.deductionQty),
        unit: line.catalogUnit,
        unitCost: line.unitCost,
        recipeId: params.recipe.id,
        notes: fullNote,
        createdBy: supabaseUserEmail,
      }))
    );

    if (res.error) return { ok: false, error: res.error };
    setStockMovements((prev) => [...res.movements, ...prev]);
    setStockServerBalances({});
    markSavedNow();
    showToast(
      t(
        `Produção registrada: ${qtyLabel} ${params.recipe.yieldUnit} de "${params.recipe.name}".`,
        `Producción registrada: ${qtyLabel} ${params.recipe.yieldUnit} de "${params.recipe.name}".`
      )
    );
    return { ok: true, error: null };
  };

  /* ---------- Clientes, Agenda e Financeiro handlers ---------- */
  const handleSaveCustomer = async (input: {
    id?: string;
    name: string;
    phone: string;
    address: string;
    notes: string;
  }): Promise<{ ok: boolean; error: string | null }> => {
    const res = await saveCustomerRow(supabaseConfig, input);
    if (!res.customer) {
      return {
        ok: false,
        error: res.error || t('Erro ao salvar cliente.', 'Error al guardar cliente.'),
      };
    }
    setCustomers((prev) => {
      const exists = prev.some((c) => c.id === res.customer!.id);
      return exists
        ? prev.map((c) => (c.id === res.customer!.id ? res.customer! : c))
        : [...prev, res.customer!].sort((a, b) => a.name.localeCompare(b.name, locale));
    });
    markSavedNow();
    showToast(
      input.id
        ? t('Cliente atualizado.', 'Cliente actualizado.')
        : t(`Cliente "${res.customer.name}" cadastrado.`, `Cliente "${res.customer.name}" registrado.`)
    );
    return { ok: true, error: null };
  };

  const handleDeleteCustomer = (customer: Customer) => {
    setConfirmDialog({
      title: t('Excluir cliente?', '¿Eliminar cliente?'),
      description: t(
        `Deseja excluir "${customer.name}"? Os pedidos já registrados não serão apagados.`,
        `¿Deseas eliminar a "${customer.name}"? Los pedidos ya registrados no se borrarán.`
      ),
      confirmLabel: t('Excluir cliente', 'Eliminar cliente'),
      onConfirm: () => {
        void (async () => {
          const res = await deleteCustomerRow(supabaseConfig, customer.id);
          if (!res.ok) {
            setWriteError(
              t(`Erro ao excluir cliente: ${res.error}`, `Error al eliminar cliente: ${res.error}`)
            );
            setConfirmDialog(null);
            return;
          }
          setCustomers((prev) => prev.filter((c) => c.id !== customer.id));
          setConfirmDialog(null);
          markSavedNow();
          showToast(t(`Cliente "${customer.name}" excluído.`, `Cliente "${customer.name}" eliminado.`));
        })();
      },
    });
  };

  const handleSaveAgendaItem = async (input: {
    id?: string;
    customerId: string | null;
    orderId: string | null;
    title: string;
    deliveryDate: string;
    deliveryTime: string;
    description: string;
    status: AgendaStatus;
  }): Promise<{ ok: boolean; error: string | null }> => {
    const res = await saveAgendaRow(supabaseConfig, input);
    if (!res.item) {
      return {
        ok: false,
        error: res.error || t('Erro ao salvar encomenda.', 'Error al guardar encargo.'),
      };
    }
    setAgendaItems((prev) => {
      const exists = prev.some((a) => a.id === res.item!.id);
      const next = exists
        ? prev.map((a) => (a.id === res.item!.id ? res.item! : a))
        : [...prev, res.item!];
      return next.sort((a, b) =>
        a.deliveryDate === b.deliveryDate
          ? (a.deliveryTime || '99:99').localeCompare(b.deliveryTime || '99:99')
          : a.deliveryDate.localeCompare(b.deliveryDate)
      );
    });
    markSavedNow();
    showToast(
      input.id
        ? t('Encomenda atualizada.', 'Encargo actualizado.')
        : t('Encomenda agendada.', 'Encargo agendado.')
    );
    return { ok: true, error: null };
  };

  const handleDeleteAgendaItem = (item: AgendaItem) => {
    setConfirmDialog({
      title: t('Excluir encomenda?', '¿Eliminar encargo?'),
      description: t(
        `Deseja remover "${item.title}" da agenda?`,
        `¿Deseas quitar "${item.title}" de la agenda?`
      ),
      confirmLabel: t('Excluir', 'Eliminar'),
      onConfirm: () => {
        void (async () => {
          const res = await deleteAgendaRow(supabaseConfig, item.id);
          if (!res.ok) {
            setWriteError(
              t(`Erro ao excluir encomenda: ${res.error}`, `Error al eliminar encargo: ${res.error}`)
            );
            setConfirmDialog(null);
            return;
          }
          setAgendaItems((prev) => prev.filter((a) => a.id !== item.id));
          setConfirmDialog(null);
          markSavedNow();
          showToast(t('Encomenda removida da agenda.', 'Encargo quitado de la agenda.'));
        })();
      },
    });
  };

  const handleSaveFinanceEntry = async (input: {
    id?: string;
    type: FinanceEntryType;
    category: string;
    description: string;
    amount: number;
    date: string;
    paid: boolean;
    orderId: string | null;
    notes: string;
  }): Promise<{ ok: boolean; error: string | null }> => {
    const res = await saveFinanceRow(supabaseConfig, input);
    if (!res.entry) {
      return {
        ok: false,
        error: res.error || t('Erro ao salvar lançamento.', 'Error al guardar movimiento.'),
      };
    }
    setFinanceEntries((prev) => {
      const exists = prev.some((f) => f.id === res.entry!.id);
      const next = exists
        ? prev.map((f) => (f.id === res.entry!.id ? res.entry! : f))
        : [res.entry!, ...prev];
      return next.sort((a, b) => b.date.localeCompare(a.date));
    });
    markSavedNow();
    showToast(
      input.id
        ? t('Lançamento atualizado.', 'Movimiento actualizado.')
        : t('Lançamento registrado.', 'Movimiento registrado.')
    );
    return { ok: true, error: null };
  };

  const handleDeleteFinanceEntry = (entry: FinanceEntry) => {
    setConfirmDialog({
      title: t('Excluir lançamento?', '¿Eliminar movimiento?'),
      description: t(
        `Deseja excluir "${entry.description}" do financeiro?`,
        `¿Deseas eliminar "${entry.description}" de finanzas?`
      ),
      confirmLabel: t('Excluir', 'Eliminar'),
      onConfirm: () => {
        void (async () => {
          const res = await deleteFinanceRow(supabaseConfig, entry.id);
          if (!res.ok) {
            setWriteError(
              t(`Erro ao excluir lançamento: ${res.error}`, `Error al eliminar movimiento: ${res.error}`)
            );
            setConfirmDialog(null);
            return;
          }
          setFinanceEntries((prev) => prev.filter((f) => f.id !== entry.id));
          setConfirmDialog(null);
          markSavedNow();
          showToast(t('Lançamento excluído.', 'Movimiento eliminado.'));
        })();
      },
    });
  };

  const handleOpenScheduleFromOrder = (order: OrderRecord, matchedCustomer: Customer | null) => {
    if (!modulesTablesReady) {
      showToast(
        t(
          'Execute supabase/modulos.sql no Supabase para usar a Agenda.',
          'Ejecuta supabase/modulos.sql en Supabase para usar la Agenda.'
        )
      );
      return;
    }
    const itemsSummary = order.items.map((it) => `${it.qty}× ${it.name}`).join(', ');
    const displayName = matchedCustomer?.name || order.customerName || t('Cliente', 'Cliente');
    setScheduleDraft({
      order,
      customerId: matchedCustomer?.id ?? null,
      title: t(
        `Pedido #${String(order.id)} — ${displayName}`,
        `Pedido #${String(order.id)} — ${displayName}`
      ),
      deliveryDate: todayIsoDate(),
      deliveryTime: '',
      description: [
        itemsSummary ? t(`Itens: ${itemsSummary}`, `Ítems: ${itemsSummary}`) : '',
        order.customerPhone ? t(`Telefone: ${order.customerPhone}`, `Teléfono: ${order.customerPhone}`) : '',
        matchedCustomer?.address ? t(`Endereço: ${matchedCustomer.address}`, `Dirección: ${matchedCustomer.address}`) : '',
        order.paymentMethod ? t(`Pagamento: ${order.paymentMethod}`, `Pago: ${order.paymentMethod}`) : '',
        order.channel ? `Canal: ${order.channel}` : '',
      ]
        .filter(Boolean)
        .join('\n'),
      saving: false,
      error: null,
    });
  };

  const handleConfirmScheduleOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!scheduleDraft || scheduleDraft.saving) return;
    if (!scheduleDraft.title.trim() || !scheduleDraft.deliveryDate) {
      setScheduleDraft((prev) =>
        prev
          ? {
              ...prev,
              error: t(
                'Informe título e data de entrega.',
                'Indica el título y la fecha de entrega.'
              ),
            }
          : null
      );
      return;
    }
    setScheduleDraft((prev) => (prev ? { ...prev, saving: true, error: null } : null));
    const res = await handleSaveAgendaItem({
      customerId: scheduleDraft.customerId,
      orderId: String(scheduleDraft.order.id),
      title: scheduleDraft.title,
      deliveryDate: scheduleDraft.deliveryDate,
      deliveryTime: scheduleDraft.deliveryTime,
      description: scheduleDraft.description,
      status: 'pendente',
    });
    if (!res.ok) {
      setScheduleDraft((prev) => (prev ? { ...prev, saving: false, error: res.error } : null));
      return;
    }
    setScheduleDraft(null);
  };

  const handleOpenRevenueFromOrder = (order: OrderRecord, matchedCustomer: Customer | null) => {
    if (!modulesTablesReady) {
      showToast(
        t(
          'Execute supabase/modulos.sql no Supabase para usar o Financeiro.',
          'Ejecuta supabase/modulos.sql en Supabase para usar Finanzas.'
        )
      );
      return;
    }
    const displayName = matchedCustomer?.name || order.customerName || t('Cliente', 'Cliente');
    const orderDate = order.createdAt ? order.createdAt.slice(0, 10) : todayIsoDate();
    setRevenueDraft({
      order,
      description: `Pedido #${String(order.id)} — ${displayName}`,
      amount: order.total.toFixed(2),
      date: /^\d{4}-\d{2}-\d{2}$/.test(orderDate) ? orderDate : todayIsoDate(),
      category: 'Vendas / Encomendas',
      paid: true,
      notes: [
        order.paymentMethod ? t(`Pagamento: ${order.paymentMethod}`, `Pago: ${order.paymentMethod}`) : '',
        order.channel ? `Canal: ${order.channel}` : '',
      ]
        .filter(Boolean)
        .join(' · '),
      saving: false,
      error: null,
    });
  };

  const handleConfirmLaunchRevenue = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!revenueDraft || revenueDraft.saving) return;
    const parsedAmount = Number(revenueDraft.amount.trim().replace(',', '.'));
    if (!revenueDraft.description.trim()) {
      setRevenueDraft((prev) =>
        prev ? { ...prev, error: t('Informe a descrição.', 'Indica la descripción.') } : null
      );
      return;
    }
    if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setRevenueDraft((prev) =>
        prev
          ? {
              ...prev,
              error: t('Informe um valor maior que zero.', 'Indica un monto mayor que cero.'),
            }
          : null
      );
      return;
    }
    setRevenueDraft((prev) => (prev ? { ...prev, saving: true, error: null } : null));
    const res = await handleSaveFinanceEntry({
      type: 'receita',
      category: revenueDraft.category,
      description: revenueDraft.description,
      amount: parsedAmount,
      date: revenueDraft.date,
      paid: revenueDraft.paid,
      orderId: String(revenueDraft.order.id),
      notes: revenueDraft.notes,
    });
    if (!res.ok) {
      setRevenueDraft((prev) => (prev ? { ...prev, saving: false, error: res.error } : null));
      return;
    }
    setRevenueDraft(null);
  };

  const handleUpdateSettings = (next: Settings) => {
    setData((prev) => (prev ? { ...prev, settings: next } : prev));
    if (!tablesReady || !supabaseUserEmail) return;

    if (settingsTimerRef.current) window.clearTimeout(settingsTimerRef.current);
    setSyncStatus({
      state: 'saving',
      message: t('Salvando configurações...', 'Guardando configuración...'),
    });
    settingsTimerRef.current = window.setTimeout(() => {
      void (async () => {
        const res = await saveSettingsRow(supabaseConfig, next);
        if (!res.ok) {
          setWriteError(
            t(
              `Erro ao salvar configurações: ${res.error}`,
              `Error al guardar configuración: ${res.error}`
            )
          );
          setSyncStatus({ state: 'error', message: t('Erro ao salvar', 'Error al guardar') });
          return;
        }
        setWriteError(null);
        markSavedNow();
      })();
    }, 600);
  };

  const handleImportData = (imported: AppData) => {
    void (async () => {
      setWriteError(null);
      if (tablesReady && supabaseUserEmail) {
        setSyncStatus({
          state: 'saving',
          message: t('Importando backup...', 'Importando respaldo...'),
        });
        const res = await replaceAllInTables(supabaseConfig, imported, supabaseUserEmail);
        if (res.error) {
          setWriteError(
            t(
              `Erro ao importar backup: ${res.error}`,
              `Error al importar respaldo: ${res.error}`
            )
          );
          setSyncStatus({ state: 'error', message: t('Erro ao importar', 'Error al importar') });
          return;
        }
        setData(res.data);
        markSavedNow();
        showToast(t('Backup importado com sucesso.', 'Respaldo importado con éxito.'));
        return;
      }
      setData(imported);
      showToast(t('Backup importado com sucesso.', 'Respaldo importado con éxito.'));
    })();
  };

  const handleResetData = () => {
    void (async () => {
      setWriteError(null);
      const seed = createSeedData();
      if (tablesReady && supabaseUserEmail) {
        setSyncStatus({
          state: 'saving',
          message: t('Restaurando exemplos...', 'Restaurando ejemplos...'),
        });
        const res = await replaceAllInTables(supabaseConfig, seed, supabaseUserEmail);
        if (res.error) {
          setWriteError(
            t(
              `Erro ao restaurar dados de exemplo: ${res.error}`,
              `Error al restaurar datos de ejemplo: ${res.error}`
            )
          );
          setSyncStatus({ state: 'error', message: t('Erro ao restaurar', 'Error al restaurar') });
          return;
        }
        setData(res.data);
        markSavedNow();
      } else {
        setData(seed);
      }
      setEditorDraft(null);
      setRoute('dashboard');
      showToast(t('Dados de exemplo restaurados.', 'Datos de ejemplo restaurados.'));
    })();
  };

  const handleSaveSupabaseConfig = (cfg: SupabaseConfig) => {
    saveSupabaseConfig(cfg);
    setSupabaseConfig(cfg);
  };

  const handleSupabaseSignIn = async (email: string, password: string): Promise<string | null> => {
    const res = await signInWithEmail(supabaseConfig, email, password);
    if (res.error) return res.error;
    if (res.user?.email) {
      setSupabaseUserEmail(res.user.email);
      await pullFromSupabase(supabaseConfig, res.user.email);
      showToast(t('Acesso liberado.', 'Acceso concedido.'));
    }
    return null;
  };

  const handleSupabaseSignOut = async () => {
    if (saveTimerRef.current) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    if (settingsTimerRef.current) {
      window.clearTimeout(settingsTimerRef.current);
      settingsTimerRef.current = null;
    }
    await signOutSupabase(supabaseConfig);
    setSupabaseUserEmail(null);
    setData(null);
    setTablesReady(false);
    setMigratedNotice(false);
    setWriteError(null);
    setStockMovements([]);
    setStockMinimums({});
    setStockServerBalances({});
    setStockTablesReady(false);
    setProduceRecipe(null);
    setCustomers([]);
    setAgendaItems([]);
    setFinanceEntries([]);
    setModulesTablesReady(false);
    setScheduleDraft(null);
    setRevenueDraft(null);
    sessionUploadedR2UrlsRef.current = [];
    setEditorDraft(null);
    setSheetRecipe(null);
    setReturnToEditor(false);
    setConfirmDialog(null);
    serverUpdatedAtRef.current = null;
    skipNextAutoSaveRef.current = true;
    setRoute('dashboard');
    setSyncStatus({
      state: 'local',
      message: t('Login necessário', 'Inicio de sesión necesario'),
    });
    showToast(t('Sessão encerrada.', 'Sesión cerrada.'));
  };

  const translateSyncStatusMessage = (msg: string): string => {
    if (msg === 'Login necessário' || msg === 'Inicio de sesión necesario') {
      return t('Login necessário', 'Inicio de sesión necesario');
    }
    if (msg === 'Sem conexão com o Supabase' || msg === 'Sin conexión con Supabase') {
      return t('Sem conexão com o Supabase', 'Sin conexión con Supabase');
    }
    if (msg === 'Sem conexão — cache desta conta' || msg === 'Sin conexión — caché de esta cuenta') {
      return t('Sem conexão — cache desta conta', 'Sin conexión — caché de esta cuenta');
    }
    if (
      msg === 'Outra pessoa alterou os dados no servidor.' ||
      msg === 'Otra persona modificó los datos en el servidor.'
    ) {
      return t(
        'Outra pessoa alterou os dados no servidor.',
        'Otra persona modificó los datos en el servidor.'
      );
    }
    if (msg === 'Salvando...' || msg === 'Guardando...') return t('Salvando...', 'Guardando...');
    if (msg === 'Salvando receita...' || msg === 'Guardando receta...') {
      return t('Salvando receita...', 'Guardando receta...');
    }
    if (msg === 'Salvando configurações...' || msg === 'Guardando configuración...') {
      return t('Salvando configurações...', 'Guardando configuración...');
    }
    if (msg === 'Erro ao salvar' || msg === 'Error al guardar') {
      return t('Erro ao salvar', 'Error al guardar');
    }
    if (msg === 'Erro ao excluir' || msg === 'Error al eliminar') {
      return t('Erro ao excluir', 'Error al eliminar');
    }
    if (syncStatus.state === 'saved' && syncStatus.timestamp) {
      return msg.startsWith('Modo legado')
        ? t(`Modo legado · ${syncStatus.timestamp}`, `Modo legado · ${syncStatus.timestamp}`)
        : t(`Salvo às ${syncStatus.timestamp}`, `Guardado a las ${syncStatus.timestamp}`);
    }
    return msg;
  };
  const displaySyncStatus: SyncStatus = {
    ...syncStatus,
    message: translateSyncStatusMessage(syncStatus.message),
  };

  // 1. Sem variáveis VITE_SUPABASE_URL/VITE_SUPABASE_ANON_KEY: bloqueia completamente
  if (!isSupabaseConfigured(supabaseConfig)) {
    return (
      <>
        <ConfigPendingScreen />
        <PWAUpdateBanner />
      </>
    );
  }

  // 2. Verificando sessão ativa antes de exibir qualquer tela
  if (authChecking) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#FAF9F7] text-[#6B645C] text-sm">
        <div className="flex items-center gap-2">
          <RefreshCw className="w-4 h-4 animate-spin text-[#5C2A35]" />
          <span>{t('Verificando acesso...', 'Verificando acceso...')}</span>
        </div>
        <PWAUpdateBanner />
      </div>
    );
  }

  // 3. Sem usuário autenticado: apenas a tela de login (zero dados carregados ou visíveis)
  if (!supabaseUserEmail) {
    return (
      <>
        <LoginScreen onSignIn={handleSupabaseSignIn} />
        <PWAUpdateBanner />
      </>
    );
  }

  // 4. Usuário autenticado, aguardando carregamento dos dados da conta
  if (!data) {
    return (
      <div className="min-h-screen flex items-center justify-center px-4 bg-[#FAF9F7] text-[#6B645C] text-sm">
        <div className="w-full max-w-md bg-white border border-[#E6E2DB] rounded-lg p-7 text-center space-y-4">
          {dataLoading ? (
            <div className="flex items-center justify-center gap-2">
              <RefreshCw className="w-4 h-4 animate-spin text-[#5C2A35]" />
              <span>{t('Carregando dados da sua conta...', 'Cargando datos de tu cuenta...')}</span>
            </div>
          ) : (
            <>
              <AlertTriangle className="w-6 h-6 text-[#9A6B25] mx-auto" />
              <p className="text-sm text-[#1F1B18]">{displaySyncStatus.message}</p>
              <div className="flex items-center justify-center gap-3 pt-1">
                <button
                  type="button"
                  onClick={() => void pullFromSupabase(supabaseConfig, supabaseUserEmail)}
                  className="px-4 py-2 text-sm font-medium text-white bg-[#5C2A35] hover:bg-[#471F28] rounded-md cursor-pointer"
                >
                  {t('Tentar novamente', 'Intentar de nuevo')}
                </button>
                <button
                  type="button"
                  onClick={() => void handleSupabaseSignOut()}
                  className="px-4 py-2 text-sm font-medium text-[#6B645C] hover:text-[#1F1B18] cursor-pointer"
                >
                  {t('Sair', 'Salir')}
                </button>
              </div>
            </>
          )}
        </div>
        <PWAUpdateBanner />
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-[#FAF9F7] text-[#1F1B18]">
      <Header
        activeRoute={route}
        onNavigate={handleNavigate}
        onNewRecipe={handleNewRecipe}
        showOrders={Boolean(supabaseUserEmail)}
      />

      {/* Quiet Sync Status Subheader (no pills, no pulsing dots) */}
      <div className="no-print border-b border-[#E6E2DB]/70 bg-[#FAF9F7]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-2 flex flex-wrap items-center justify-between gap-2 text-xs text-[#6B645C]">
          <div className="flex items-center gap-2">
            {syncStatus.state === 'offline' ? (
              <CloudOff className="w-3.5 h-3.5 text-[#9A6B25]" />
            ) : syncStatus.state === 'conflict' ? (
              <AlertTriangle className="w-3.5 h-3.5 text-[#A83232]" />
            ) : syncStatus.state === 'saving' ? (
              <RefreshCw className="w-3.5 h-3.5 animate-spin text-[#5C2A35]" />
            ) : null}
            <span>{displaySyncStatus.message}</span>
            {supabaseUserEmail && (
              <>
                <span aria-hidden="true">·</span>
                <span>{supabaseUserEmail}</span>
                <span aria-hidden="true">·</span>
                <button
                  type="button"
                  onClick={() => void handleSupabaseSignOut()}
                  className="text-[#5C2A35] hover:underline underline-offset-2 cursor-pointer"
                >
                  {t('Sair', 'Salir')}
                </button>
              </>
            )}
          </div>

          {syncStatus.state === 'conflict' && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  supabaseUserEmail &&
                  void pullFromSupabase(supabaseConfig, supabaseUserEmail)
                }
                className="font-medium text-[#5C2A35] underline underline-offset-2 cursor-pointer"
              >
                {t('Recarregar do servidor', 'Recargar del servidor')}
              </button>
              <span aria-hidden="true">·</span>
              <button
                type="button"
                onClick={() => void handleForceOverwriteCloud()}
                className="text-[#6B645C] hover:text-[#1F1B18] underline underline-offset-2 cursor-pointer"
              >
                {t('Sobrescrever com meus dados', 'Sobrescribir con mis datos')}
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Discrete one-time migration notice */}
      {migratedNotice && (
        <div className="no-print max-w-7xl w-full mx-auto px-4 sm:px-6 pt-4">
          <div
            role="status"
            className="flex items-center justify-between gap-3 px-4 py-2.5 bg-[#EDF6F1] border border-[#BCDCC9] text-[#1E6F4C] text-xs sm:text-sm rounded-md"
          >
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{t('Dados migrados para tabelas', 'Datos migrados a tablas')}</span>
            </div>
            <button
              type="button"
              onClick={() => setMigratedNotice(false)}
              className="p-1 text-[#1E6F4C]/80 hover:text-[#1E6F4C] cursor-pointer"
              aria-label={t('Fechar aviso', 'Cerrar aviso')}
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Reminder if SQL tables haven't been created yet */}
      {!tablesReady && (
        <div className="no-print max-w-7xl w-full mx-auto px-4 sm:px-6 pt-4">
          <div className="px-4 py-2.5 bg-[#FBF4E7] border border-[#E6D0A7] text-[#7A5318] text-xs sm:text-sm rounded-md">
            {t(
              'As novas tabelas relacionais ainda não foram criadas no Supabase. Execute ',
              'Las nuevas tablas relacionales aún no se crearon en Supabase. Ejecuta '
            )}
            <code className="font-mono text-xs">supabase/tabelas.sql</code>
            {t(
              ' para ativar a edição em tabelas e o salvamento por linha.',
              ' para activar la edición en tablas y el guardado por fila.'
            )}
          </div>
        </div>
      )}

      {/* Write error banner (preserves user draft on failure) */}
      {writeError && (
        <div className="no-print max-w-7xl w-full mx-auto px-4 sm:px-6 pt-4">
          <div
            role="alert"
            className="flex items-start justify-between gap-3 px-4 py-3 bg-[#FBECEC] border border-[#E5BABA] text-[#A83232] text-sm rounded-md"
          >
            <div className="flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
              <span>
                {writeError}{' '}
                {t('Suas alterações continuam na tela.', 'Tus cambios siguen en pantalla.')}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setWriteError(null)}
              className="p-0.5 text-[#A83232]/80 hover:text-[#A83232] cursor-pointer"
              aria-label={t('Fechar erro', 'Cerrar error')}
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-8">
        {route === 'dashboard' && (
          <Dashboard
            data={data}
            onEditRecipe={handleEditRecipe}
            onViewSheet={handleViewSheet}
            onProduceRecipe={handleOpenProduce}
            onDuplicateRecipe={handleDuplicateRecipe}
            onDeleteRecipe={handleDeleteRecipe}
            onNewRecipe={handleNewRecipe}
            onGoToIngredients={() => handleNavigate('ingredients')}
          />
        )}

        {route === 'recipes' && (
          <RecipesList
            data={data}
            onEditRecipe={handleEditRecipe}
            onViewSheet={handleViewSheet}
            onProduceRecipe={handleOpenProduce}
            onDuplicateRecipe={handleDuplicateRecipe}
            onDeleteRecipe={handleDeleteRecipe}
            onNewRecipe={handleNewRecipe}
          />
        )}

        {route === 'editor' && editorDraft && (
          <RecipeEditor
            draft={editorDraft.recipe}
            isNew={editorDraft.isNew}
            data={data}
            supabaseConfig={supabaseConfig}
            onChangeDraft={(updater) =>
              setEditorDraft((prev) => (prev ? { ...prev, recipe: updater(prev.recipe) } : null))
            }
            onSave={handleSaveRecipe}
            onCancel={() => {
              const sessionUploads = [...sessionUploadedR2UrlsRef.current];
              sessionUploadedR2UrlsRef.current = [];
              if (sessionUploads.length > 0 && data) {
                const inUseKeys = new Set<string>();
                for (const r of data.recipes) {
                  const k = extractManagedR2Key(r.photoUrl);
                  if (k) inUseKeys.add(k);
                }
                cleanupObsoleteR2Photos(sessionUploads, inUseKeys);
              }
              setEditorDraft(null);
              setReturnToEditor(false);
              setRoute('dashboard');
            }}
            onManageIngredients={handleManageIngredientsFromEditor}
            onOpenSheet={handleOpenSheetFromEditor}
            onProduce={handleOpenProduce}
            onR2PhotoUploaded={(url) => {
              sessionUploadedR2UrlsRef.current.push(url);
            }}
            onNotify={showToast}
          />
        )}

        {route === 'ingredients' && (
          <Ingredients
            data={data}
            returnToEditorLabel={editorDraft?.recipe.name || null}
            onReturnToEditor={
              returnToEditor && editorDraft ? () => setRoute('editor') : undefined
            }
            onSaveIngredient={handleSaveIngredient}
            onDeleteIngredient={handleDeleteIngredient}
            onSaveBatchPrices={handleSaveBatchPrices}
          />
        )}

        {route === 'stock' && supabaseUserEmail && (
          <Stock
            data={data}
            movements={stockMovements}
            minimums={stockMinimums}
            serverBalances={stockServerBalances}
            tablesReady={stockTablesReady}
            loading={stockLoading}
            onRefresh={() => pullStockFromSupabase(supabaseConfig)}
            onSaveMinimum={handleSaveStockMinimum}
            onRegisterPurchase={handleRegisterPurchase}
            onRegisterAdjustment={handleRegisterAdjustment}
          />
        )}

        {route === 'sheet' && sheetRecipe && (
          <TechnicalSheet
            recipe={sheetRecipe}
            data={data}
            onBack={() => setRoute(sheetReturnRoute)}
            onEdit={() => {
              if (sheetReturnRoute === 'editor' && editorDraft) {
                setRoute('editor');
              } else {
                handleEditRecipe(sheetRecipe.id);
              }
            }}
            onProduce={handleOpenProduce}
          />
        )}

        {route === 'produce' && produceRecipe && (
          <ProductionScreen
            recipe={
              data.recipes.find((r) => r.id === produceRecipe.id) && produceReturnRoute !== 'editor'
                ? data.recipes.find((r) => r.id === produceRecipe.id)!
                : produceRecipe
            }
            data={data}
            balances={computeStockBalances(data.ingredients, stockMovements, stockServerBalances)}
            movements={stockMovements}
            tablesReady={stockTablesReady}
            onBack={() => {
              setRoute(produceReturnRoute);
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            onEditRecipe={() => {
              if (produceReturnRoute === 'editor' && editorDraft) {
                setRoute('editor');
              } else {
                handleEditRecipe(produceRecipe.id);
              }
            }}
            onSaveShortcuts={(nextShortcuts) => {
              handleUpdateSettings({
                ...data.settings,
                productionShortcuts: nextShortcuts,
              });
              showToast(t('Atalhos de produção atualizados.', 'Atajos de producción actualizados.'));
            }}
            onConfirmProduction={handleConfirmProduction}
          />
        )}

        {route === 'orders' && supabaseUserEmail && (
          <Orders
            supabaseConfig={supabaseConfig}
            customers={customers}
            onNotify={showToast}
            onScheduleOrder={handleOpenScheduleFromOrder}
            onLaunchRevenue={handleOpenRevenueFromOrder}
          />
        )}

        {route === 'customers' && supabaseUserEmail && (
          <Customers
            supabaseConfig={supabaseConfig}
            customers={customers}
            tablesReady={modulesTablesReady}
            loading={modulesLoading}
            onRefresh={() => pullModulesFromSupabase(supabaseConfig)}
            onSaveCustomer={handleSaveCustomer}
            onDeleteCustomer={handleDeleteCustomer}
          />
        )}

        {route === 'agenda' && supabaseUserEmail && (
          <Agenda
            items={agendaItems}
            customers={customers}
            tablesReady={modulesTablesReady}
            loading={modulesLoading}
            onRefresh={() => pullModulesFromSupabase(supabaseConfig)}
            onSaveItem={handleSaveAgendaItem}
            onDeleteItem={handleDeleteAgendaItem}
          />
        )}

        {route === 'finance' && supabaseUserEmail && (
          <Finance
            entries={financeEntries}
            tablesReady={modulesTablesReady}
            loading={modulesLoading}
            onRefresh={() => pullModulesFromSupabase(supabaseConfig)}
            onSaveEntry={handleSaveFinanceEntry}
            onDeleteEntry={handleDeleteFinanceEntry}
          />
        )}

        {route === 'labels' && (
          <Labels recipes={data.recipes} businessName={data.settings.businessName} />
        )}

        {route === 'settings' && (
          <SettingsView
            data={data}
            supabaseConfig={supabaseConfig}
            supabaseUserEmail={supabaseUserEmail}
            syncStatus={displaySyncStatus}
            tablesReady={tablesReady}
            onUpdateSettings={handleUpdateSettings}
            onImportData={handleImportData}
            onResetData={handleResetData}
            onSaveSupabaseConfig={handleSaveSupabaseConfig}
            onSupabaseSignIn={handleSupabaseSignIn}
            onSupabaseSignOut={handleSupabaseSignOut}
            onSupabasePull={async () => {
              if (supabaseUserEmail) {
                await pullFromSupabase(supabaseConfig, supabaseUserEmail);
                showToast(
                  t(
                    'Dados atualizados a partir do servidor.',
                    'Datos actualizados desde el servidor.'
                  )
                );
              }
            }}
            onRecipePhotoMigrated={handleRecipePhotoMigrated}
          />
        )}
      </main>

      {/* Quiet Footer */}
      <footer className="no-print border-t border-[#E6E2DB] bg-[#FAF9F7] mt-8">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-5 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-[#8C847B]">
          <span>
            {data.settings.businessName} ·{' '}
            {t('Calculadora de Precificação', 'Calculadora de Precios')}
          </span>
          <span>
            {data.recipes.length} {t('receitas', 'recetas')} · {data.ingredients.length}{' '}
            {t('itens cadastrados', 'ítems registrados')}
          </span>
        </div>
      </footer>

      {/* Toast Notification */}
      {toast && (
        <div
          role="status"
          className="no-print fixed bottom-5 right-5 z-50 flex items-center gap-2 px-4 py-3 bg-[#1F1B18] text-white text-sm rounded-md shadow-lg"
        >
          <CheckCircle2 className="w-4 h-4 text-[#8FD4B4] shrink-0" />
          <span>{toast}</span>
        </div>
      )}

      {/* Confirm Dialog (replaces window.confirm) */}
      {confirmDialog && (
        <div
          className="no-print fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#1F1B18]/40 backdrop-blur-[1px]"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md bg-white border border-[#E6E2DB] rounded-lg p-6 shadow-xl space-y-4">
            <div className="flex items-start justify-between gap-3">
              <h2 className="font-display text-xl font-semibold text-[#1F1B18]">
                {confirmDialog.title}
              </h2>
              <button
                type="button"
                onClick={() => setConfirmDialog(null)}
                className="p-1 text-[#8C847B] hover:text-[#1F1B18] cursor-pointer"
                aria-label={t('Fechar', 'Cerrar')}
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-sm text-[#6B645C] leading-relaxed">
              {confirmDialog.description}
            </p>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmDialog(null)}
                className="px-4 py-2 text-sm font-medium text-[#6B645C] hover:text-[#1F1B18] cursor-pointer"
              >
                {t('Cancelar', 'Cancelar')}
              </button>
              <button
                type="button"
                onClick={confirmDialog.onConfirm}
                className="px-4 py-2 text-sm font-medium text-white bg-[#A83232] hover:bg-[#8E2828] rounded-md transition-colors cursor-pointer"
              >
                {confirmDialog.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Production screen is rendered above as route === 'produce' */}
      {/* Pre-filled confirmation modal: Schedule encomenda from order */}
      {scheduleDraft && (
        <div
          className="no-print fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#1F1B18]/40 backdrop-blur-[1px]"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={(e) => void handleConfirmScheduleOrder(e)}
            className="w-full max-w-lg bg-white border border-[#E6E2DB] rounded-lg p-6 shadow-xl space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="font-display text-xl font-semibold text-[#1F1B18]">
                  {t('Agendar encomenda', 'Agendar encargo')}
                </h2>
                <p className="text-xs text-[#6B645C] mt-0.5">
                  {t(
                    'Confirme os dados antes de criar o registro na agenda.',
                    'Confirma los datos antes de crear el registro en la agenda.'
                  )}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setScheduleDraft(null)}
                className="p-1 text-[#8C847B] hover:text-[#1F1B18] cursor-pointer"
                aria-label={t('Fechar', 'Cerrar')}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {scheduleDraft.error && (
              <p className="text-sm text-[#A83232] bg-[#FBECEC] px-3 py-2 rounded-md">
                {scheduleDraft.error}
              </p>
            )}

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-[#6B645C] mb-1">
                  {t('Título *', 'Título *')}
                </label>
                <input
                  type="text"
                  value={scheduleDraft.title}
                  onChange={(e) =>
                    setScheduleDraft((prev) => (prev ? { ...prev, title: e.target.value } : null))
                  }
                  className="w-full h-10 px-3 text-sm bg-white border border-[#E6E2DB] rounded-md text-[#1F1B18]"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#6B645C] mb-1">
                    {t('Data de entrega *', 'Fecha de entrega *')}
                  </label>
                  <input
                    type="date"
                    value={scheduleDraft.deliveryDate}
                    onChange={(e) =>
                      setScheduleDraft((prev) =>
                        prev ? { ...prev, deliveryDate: e.target.value } : null
                      )
                    }
                    className="w-full h-10 px-3 text-sm bg-white border border-[#E6E2DB] rounded-md text-[#1F1B18]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#6B645C] mb-1">
                    {t('Hora (opcional)', 'Hora (opcional)')}
                  </label>
                  <input
                    type="time"
                    value={scheduleDraft.deliveryTime}
                    onChange={(e) =>
                      setScheduleDraft((prev) =>
                        prev ? { ...prev, deliveryTime: e.target.value } : null
                      )
                    }
                    className="w-full h-10 px-3 text-sm bg-white border border-[#E6E2DB] rounded-md text-[#1F1B18]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#6B645C] mb-1">
                  {t('Descrição', 'Descripción')}
                </label>
                <textarea
                  rows={3}
                  value={scheduleDraft.description}
                  onChange={(e) =>
                    setScheduleDraft((prev) =>
                      prev ? { ...prev, description: e.target.value } : null
                    )
                  }
                  className="w-full px-3 py-2 text-sm bg-white border border-[#E6E2DB] rounded-md text-[#1F1B18]"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#E6E2DB]">
              <button
                type="button"
                onClick={() => setScheduleDraft(null)}
                className="px-4 py-2 text-sm font-medium text-[#6B645C] hover:text-[#1F1B18] cursor-pointer"
              >
                {t('Cancelar', 'Cancelar')}
              </button>
              <button
                type="submit"
                disabled={scheduleDraft.saving}
                className="px-4 py-2 text-sm font-medium text-white bg-[#5C2A35] hover:bg-[#471F28] disabled:opacity-60 rounded-md cursor-pointer"
              >
                {scheduleDraft.saving
                  ? t('Agendando...', 'Agendando...')
                  : t('Confirmar agendamento', 'Confirmar agenda')}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Pre-filled confirmation modal: Launch revenue from delivered order */}
      {revenueDraft && (
        <div
          className="no-print fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#1F1B18]/40 backdrop-blur-[1px]"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={(e) => void handleConfirmLaunchRevenue(e)}
            className="w-full max-w-lg bg-white border border-[#E6E2DB] rounded-lg p-6 shadow-xl space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="font-display text-xl font-semibold text-[#1F1B18]">
                  {t('Lançar receita no Financeiro', 'Registrar ingreso en Finanzas')}
                </h2>
                <p className="text-xs text-[#6B645C] mt-0.5">
                  {t(
                    'Nada é lançado automaticamente. Revise os dados e confirme abaixo.',
                    'Nada se registra automáticamente. Revisa los datos y confirma abajo.'
                  )}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setRevenueDraft(null)}
                className="p-1 text-[#8C847B] hover:text-[#1F1B18] cursor-pointer"
                aria-label={t('Fechar', 'Cerrar')}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {revenueDraft.error && (
              <p className="text-sm text-[#A83232] bg-[#FBECEC] px-3 py-2 rounded-md">
                {revenueDraft.error}
              </p>
            )}

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-[#6B645C] mb-1">
                  {t('Descrição *', 'Descripción *')}
                </label>
                <input
                  type="text"
                  value={revenueDraft.description}
                  onChange={(e) =>
                    setRevenueDraft((prev) =>
                      prev ? { ...prev, description: e.target.value } : null
                    )
                  }
                  className="w-full h-10 px-3 text-sm bg-white border border-[#E6E2DB] rounded-md text-[#1F1B18]"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-[#6B645C] mb-1">
                    {t('Valor (R$) *', 'Monto (R$) *')}
                  </label>
                  <input
                    type="number"
                    min="0.01"
                    step="0.01"
                    value={revenueDraft.amount}
                    onChange={(e) =>
                      setRevenueDraft((prev) => (prev ? { ...prev, amount: e.target.value } : null))
                    }
                    className="w-full h-10 px-3 text-sm font-mono tabular-nums bg-white border border-[#E6E2DB] rounded-md text-[#1F1B18]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#6B645C] mb-1">
                    {t('Data *', 'Fecha *')}
                  </label>
                  <input
                    type="date"
                    value={revenueDraft.date}
                    onChange={(e) =>
                      setRevenueDraft((prev) => (prev ? { ...prev, date: e.target.value } : null))
                    }
                    className="w-full h-10 px-3 text-sm bg-white border border-[#E6E2DB] rounded-md text-[#1F1B18]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#6B645C] mb-1">
                  {t('Categoria', 'Categoría')}
                </label>
                <input
                  type="text"
                  value={revenueDraft.category}
                  onChange={(e) =>
                    setRevenueDraft((prev) => (prev ? { ...prev, category: e.target.value } : null))
                  }
                  className="w-full h-10 px-3 text-sm bg-white border border-[#E6E2DB] rounded-md text-[#1F1B18]"
                />
              </div>

              <label className="inline-flex items-center gap-2 text-sm text-[#1F1B18] cursor-pointer">
                <input
                  type="checkbox"
                  checked={revenueDraft.paid}
                  onChange={(e) =>
                    setRevenueDraft((prev) => (prev ? { ...prev, paid: e.target.checked } : null))
                  }
                  className="w-4 h-4 rounded accent-[#5C2A35]"
                />
                <span>{t('Já recebido', 'Ya cobrado')}</span>
              </label>

              <div>
                <label className="block text-xs font-medium text-[#6B645C] mb-1">
                  {t('Observações', 'Observaciones')}
                </label>
                <input
                  type="text"
                  value={revenueDraft.notes}
                  onChange={(e) =>
                    setRevenueDraft((prev) => (prev ? { ...prev, notes: e.target.value } : null))
                  }
                  className="w-full h-10 px-3 text-sm bg-white border border-[#E6E2DB] rounded-md text-[#1F1B18]"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#E6E2DB]">
              <button
                type="button"
                onClick={() => setRevenueDraft(null)}
                className="px-4 py-2 text-sm font-medium text-[#6B645C] hover:text-[#1F1B18] cursor-pointer"
              >
                {t('Cancelar', 'Cancelar')}
              </button>
              <button
                type="submit"
                disabled={revenueDraft.saving}
                className="px-4 py-2 text-sm font-medium text-white bg-[#1E6F4C] hover:bg-[#17593C] disabled:opacity-60 rounded-md cursor-pointer"
              >
                {revenueDraft.saving
                  ? t('Lançando...', 'Registrando...')
                  : t('Confirmar lançamento', 'Confirmar registro')}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* PWA Update Banner */}
      <PWAUpdateBanner />
    </div>
  );
}
