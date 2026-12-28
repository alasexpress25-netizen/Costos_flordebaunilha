import type { AppData, LaborLevelKey, SupabaseConfig } from '../types';
import {
  DATA_SCHEMA_VERSION,
  ENV_SUPABASE_CONFIG,
  STORAGE_KEYS,
} from './config';
import {
  BUNDLED_EXAMPLE_IMAGES,
  SEED_EXAMPLE_INGREDIENT_IDS,
  SEED_EXAMPLE_RECIPE_IDS,
  createSeedData,
} from './seedData';

function getScopedKey(baseKey: string, userEmail: string): string {
  return `${baseKey}::${userEmail.trim().toLowerCase()}`;
}

export function loadLocalDataForUser(userEmail: string): AppData | null {
  try {
    const scopedKey = getScopedKey(STORAGE_KEYS.APP_DATA, userEmail);
    const raw = localStorage.getItem(scopedKey);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<AppData>;
      return normalizeAppData(parsed);
    }

    // Migração única pós-login caso existam dados salvos no formato antigo sem escopo
    const legacyRaw = localStorage.getItem(STORAGE_KEYS.APP_DATA);
    if (legacyRaw) {
      const parsed = JSON.parse(legacyRaw) as Partial<AppData>;
      const normalized = normalizeAppData(parsed);
      localStorage.setItem(scopedKey, JSON.stringify(normalized));
      localStorage.removeItem(STORAGE_KEYS.APP_DATA);
      return normalized;
    }

    return null;
  } catch {
    return null;
  }
}

export function saveLocalDataForUser(userEmail: string, data: AppData): void {
  try {
    const scopedKey = getScopedKey(STORAGE_KEYS.APP_DATA, userEmail);
    localStorage.setItem(scopedKey, JSON.stringify(data));
  } catch {
    // Storage quota exceeded — caller can inform user if needed
  }
}

export function clearLegacyUnscopedCache(): void {
  try {
    localStorage.removeItem(STORAGE_KEYS.APP_DATA);
    localStorage.removeItem(STORAGE_KEYS.SERVER_UPDATED_AT);
  } catch {
    // ignore
  }
}

export function loadSupabaseConfig(): SupabaseConfig {
  return {
    supabaseUrl: ENV_SUPABASE_CONFIG.supabaseUrl,
    supabaseAnonKey: ENV_SUPABASE_CONFIG.supabaseAnonKey,
  };
}

export function saveSupabaseConfig(config: SupabaseConfig): void {
  localStorage.setItem(STORAGE_KEYS.SUPABASE_CONFIG, JSON.stringify(config));
}

export function loadLastServerUpdatedAtForUser(userEmail: string): string | null {
  try {
    return localStorage.getItem(getScopedKey(STORAGE_KEYS.SERVER_UPDATED_AT, userEmail));
  } catch {
    return null;
  }
}

export function saveLastServerUpdatedAtForUser(userEmail: string, timestamp: string | null): void {
  try {
    const key = getScopedKey(STORAGE_KEYS.SERVER_UPDATED_AT, userEmail);
    if (timestamp) {
      localStorage.setItem(key, timestamp);
    } else {
      localStorage.removeItem(key);
    }
  } catch {
    // ignore
  }
}

export function normalizeAppData(raw: Partial<AppData>): AppData {
  const seed = createSeedData();

  const ingredients = Array.isArray(raw.ingredients)
    ? raw.ingredients.map((i) => ({
        ...i,
        supplier: i.supplier ?? '',
        lastPurchaseDate: i.lastPurchaseDate ?? '',
        priceHistory: Array.isArray(i.priceHistory) ? i.priceHistory : [],
        isExample: i.isExample ?? SEED_EXAMPLE_INGREDIENT_IDS.has(i.id),
      }))
    : seed.ingredients;

  const recipes = Array.isArray(raw.recipes)
    ? raw.recipes.map((r) => {
        const rawPhoto = r.photoUrl ?? '';
        const resolvedPhoto = BUNDLED_EXAMPLE_IMAGES[rawPhoto] || rawPhoto;
        return {
          ...r,
          category: r.category ?? 'Doces',
          isSubrecipe: Boolean(r.isSubrecipe),
          isExample: r.isExample ?? SEED_EXAMPLE_RECIPE_IDS.has(r.id),
          yieldQty: r.yieldQty > 0 ? r.yieldQty : 1,
          yieldUnit: r.yieldUnit || 'un',
          prepTimeMinutes: Number.isFinite(r.prepTimeMinutes) ? r.prepTimeMinutes : 60,
          fixedActiveMinutes:
            r.fixedActiveMinutes != null && Number.isFinite(r.fixedActiveMinutes)
              ? Math.max(0, r.fixedActiveMinutes)
              : null,
          activeMinutesPerUnit:
            r.activeMinutesPerUnit != null && Number.isFinite(r.activeMinutesPerUnit)
              ? Math.max(0, r.activeMinutesPerUnit)
              : null,
          restMinutes:
            r.restMinutes != null && Number.isFinite(r.restMinutes)
              ? Math.max(0, r.restMinutes)
              : null,
          operationalLevel: r.operationalLevel ?? 'moderada',
          manualOperationalRate: Number.isFinite(r.manualOperationalRate) ? r.manualOperationalRate : 8,
          laborLevel: (
            r.laborLevel === 'simples' ||
            r.laborLevel === 'comum' ||
            r.laborLevel === 'especial' ||
            r.laborLevel === 'manual'
              ? r.laborLevel
              : 'global'
          ) as LaborLevelKey,
          manualLaborRate:
            r.manualLaborRate != null && Number.isFinite(r.manualLaborRate)
              ? Math.max(0, r.manualLaborRate)
              : null,
          wastePercent: Number.isFinite(r.wastePercent) ? r.wastePercent : 0,
          deliveryCostPerUnit: Number.isFinite(r.deliveryCostPerUnit) ? r.deliveryCostPerUnit : 0,
          paymentFeePercent: Number.isFinite(r.paymentFeePercent) ? r.paymentFeePercent : 0,
          currentRetailPrice: Number.isFinite(r.currentRetailPrice) ? r.currentRetailPrice : 0,
          currentWholesalePrice: Number.isFinite(r.currentWholesalePrice) ? r.currentWholesalePrice : 0,
          photoUrl: resolvedPhoto,
          instructions: r.instructions ?? '',
          notes: r.notes ?? '',
          ingredients: Array.isArray(r.ingredients) ? r.ingredients : [],
          subrecipes: Array.isArray(r.subrecipes) ? r.subrecipes : [],
          packaging: Array.isArray(r.packaging) ? r.packaging : [],
          updatedAt: r.updatedAt ?? new Date().toISOString(),
        };
      })
    : seed.recipes;

  const mergedBaseSettings = {
    ...seed.settings,
    ...(raw.settings || {}),
  };
  const globalHourlyRate =
    mergedBaseSettings.monthlyWorkHours > 0
      ? mergedBaseSettings.desiredMonthlyIncome / mergedBaseSettings.monthlyWorkHours
      : mergedBaseSettings.hourlyLaborRate || 25;

  const settings = {
    ...mergedBaseSettings,
    laborRates: {
      simples: Number.isFinite(raw.settings?.laborRates?.simples)
        ? Math.max(0, raw.settings!.laborRates!.simples)
        : globalHourlyRate,
      comum: Number.isFinite(raw.settings?.laborRates?.comum)
        ? Math.max(0, raw.settings!.laborRates!.comum)
        : globalHourlyRate,
      especial: Number.isFinite(raw.settings?.laborRates?.especial)
        ? Math.max(0, raw.settings!.laborRates!.especial)
        : globalHourlyRate,
    },
    operationalLevels: {
      ...seed.settings.operationalLevels,
      ...(raw.settings?.operationalLevels || {}),
    },
    defaultMargins:
      Array.isArray(raw.settings?.defaultMargins) && raw.settings.defaultMargins.length === 3
        ? (raw.settings.defaultMargins as [number, number, number])
        : seed.settings.defaultMargins,
    productionShortcuts:
      Array.isArray(raw.settings?.productionShortcuts) && raw.settings.productionShortcuts.length > 0
        ? raw.settings.productionShortcuts
            .map((n) => Number(n))
            .filter((n) => Number.isFinite(n) && n > 0)
        : undefined,
  };

  return {
    ingredients,
    recipes,
    settings,
    version: DATA_SCHEMA_VERSION,
  };
}

export function exportBackupJSON(data: AppData): void {
  const payload = {
    exportedAt: new Date().toISOString(),
    app: 'Flor de Baunilha',
    ...data,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const stamp = new Date().toISOString().split('T')[0];
  a.href = url;
  a.download = `flor-de-baunilha-backup-${stamp}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export async function parseBackupFile(file: File): Promise<AppData> {
  const text = await file.text();
  const parsed = JSON.parse(text) as Partial<AppData>;
  if (!parsed || (!Array.isArray(parsed.ingredients) && !Array.isArray(parsed.recipes))) {
    throw new Error('Arquivo JSON inválido. Selecione um backup exportado pela Flor de Baunilha.');
  }
  return normalizeAppData(parsed);
}

/**
 * Compresses an uploaded image client-side so it fits comfortably in localStorage & Supabase JSONB.
 */
export function compressImageFile(file: File, maxDimension = 900, quality = 0.78): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith('image/')) {
      reject(new Error('Selecione um arquivo de imagem válido (JPG, PNG ou WebP).'));
      return;
    }

    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Não foi possível ler a imagem selecionada.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Erro ao processar a imagem.'));
      img.onload = () => {
        let { width, height } = img;
        if (width > maxDimension || height > maxDimension) {
          if (width >= height) {
            height = Math.round((height * maxDimension) / width);
            width = maxDimension;
          } else {
            width = Math.round((width * maxDimension) / height);
            height = maxDimension;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Seu navegador não suporta redimensionamento de imagem.'));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.src = reader.result as string;
    };
    reader.readAsDataURL(file);
  });
}

export function generateId(_prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}
