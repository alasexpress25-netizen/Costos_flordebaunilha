import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';

export type Language = 'pt' | 'es';

export const LANGUAGE_STORAGE_KEY = 'flor-calc-lang';

export function parseStoredLanguage(raw: string | null | undefined): Language | null {
  if (raw === 'pt' || raw === 'es') return raw;
  return null;
}

export function resolveInitialLanguage(stored: string | null | undefined): Language {
  return parseStoredLanguage(stored) ?? 'pt';
}

export function pickText(lang: Language, pt: string, es: string): string {
  return lang === 'es' ? es : pt;
}

const CATEGORY_ES: Record<string, string> = {
  'Doces Finos': 'Dulces finos',
  'Bolos e Tortas': 'Pasteles y tortas',
  'Bolo no Pote': 'Pastel en frasco',
  'Cookies e Brownies': 'Galletas y brownies',
  Salgados: 'Salados',
  'Bases e Massas': 'Bases y masas',
  'Recheios e Coberturas': 'Rellenos y coberturas',
  Outros: 'Otros',
  Subreceita: 'Subreceta',
};

export function translateCategory(category: string, lang: Language): string {
  if (lang === 'pt') return category;
  return CATEGORY_ES[category] ?? category;
}

export function translateChannelLabel(label: string, lang: Language): string {
  if (lang === 'pt') return label;
  if (label === 'Varejo') return 'Minorista';
  if (label === 'Atacado') return 'Mayorista';
  return label;
}

const OP_LEVEL_MAP: Record<string, { pt: string; es: string }> = {
  leve: { pt: 'Leve', es: 'Ligera' },
  moderada: { pt: 'Moderada', es: 'Moderada' },
  intensa: { pt: 'Intensa', es: 'Intensa' },
  manual: { pt: 'Manual', es: 'Manual' },
};

export function translateOpLevel(level: string, lang: Language): string {
  return OP_LEVEL_MAP[level]?.[lang] ?? level;
}

const LABOR_LEVEL_MAP: Record<string, { pt: string; es: string }> = {
  global: { pt: 'Global', es: 'Global' },
  simples: { pt: 'Simples', es: 'Simple' },
  comum: { pt: 'Comum', es: 'Común' },
  especial: { pt: 'Especial', es: 'Especial' },
  manual: { pt: 'Manual', es: 'Manual' },
};

export function translateLaborLevel(level: string, lang: Language): string {
  return LABOR_LEVEL_MAP[level]?.[lang] ?? level;
}

const SCENARIO_LABEL_ES: Record<string, { label: string; description: string }> = {
  otimista: {
    label: 'Optimista',
    description: 'Lote fluido, sin imprevistos',
  },
  realista: {
    label: 'Realista',
    description: 'Tiempo estimado de la receta',
  },
  pessimista: {
    label: 'Pesimista',
    description: 'Imprevistos y limpieza extra',
  },
};

export function translateScenarioLabel(
  key: string,
  fallbackLabel: string,
  lang: Language
): string {
  if (lang === 'pt') return fallbackLabel;
  return SCENARIO_LABEL_ES[key]?.label ?? fallbackLabel;
}

export function translateScenarioDescription(
  key: string,
  fallbackDescription: string,
  lang: Language
): string {
  if (lang === 'pt') return fallbackDescription;
  return SCENARIO_LABEL_ES[key]?.description ?? fallbackDescription;
}

export function translateItemType(itemType: 'ingrediente' | 'embalagem', lang: Language): string {
  if (itemType === 'embalagem') return lang === 'es' ? 'Embalaje' : 'Embalagem';
  return lang === 'es' ? 'Ingrediente' : 'Ingrediente';
}

export interface I18nContextValue {
  lang: Language;
  setLang: (next: Language) => void;
  toggleLang: () => void;
  t: (pt: string, es: string) => string;
}

const I18nContext = createContext<I18nContextValue>({
  lang: 'pt',
  setLang: () => {},
  toggleLang: () => {},
  t: (pt) => pt,
});

function readStoredLanguage(): Language {
  try {
    return resolveInitialLanguage(window.localStorage.getItem(LANGUAGE_STORAGE_KEY));
  } catch {
    return 'pt';
  }
}

export function I18nProvider({
  children,
  defaultLang,
}: {
  children: ReactNode;
  defaultLang?: Language;
}) {
  const [lang, setLangState] = useState<Language>(() => defaultLang ?? readStoredLanguage());

  const setLang = useCallback((next: Language) => {
    setLangState(next);
    try {
      window.localStorage.setItem(LANGUAGE_STORAGE_KEY, next);
    } catch {
      // Ignore storage quota or private-mode errors
    }
  }, []);

  const toggleLang = useCallback(() => {
    setLang(lang === 'pt' ? 'es' : 'pt');
  }, [lang, setLang]);

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.lang = lang === 'es' ? 'es' : 'pt-BR';
      document.title =
        lang === 'es'
          ? 'Flor de Baunilha — Calculadora de Precios'
          : 'Flor de Baunilha — Calculadora de Precificação';
    }
  }, [lang]);

  const t = useCallback((pt: string, es: string) => (lang === 'es' ? es : pt), [lang]);

  const value = useMemo<I18nContextValue>(
    () => ({ lang, setLang, toggleLang, t }),
    [lang, setLang, toggleLang, t]
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  return useContext(I18nContext);
}

interface LanguageSwitcherProps {
  className?: string;
  compact?: boolean;
}

export function LanguageSwitcher({ className = '', compact = false }: LanguageSwitcherProps) {
  const { lang, setLang, t } = useI18n();
  const hasDisplayOverride = /\b(hidden|flex|inline-flex|block|inline-block|grid)\b/.test(
    className
  );

  return (
    <div
      role="group"
      aria-label={t('Idioma do aplicativo', 'Idioma de la aplicación')}
      className={`${hasDisplayOverride ? '' : 'inline-flex '}items-center p-0.5 bg-[#F3F0EB] border border-[#E6E2DB] rounded-md shrink-0 ${className}`}
    >
      <button
        type="button"
        onClick={() => setLang('pt')}
        aria-pressed={lang === 'pt'}
        aria-label="Português"
        className={`${
          compact ? 'px-2 py-1 text-[11px]' : 'px-2.5 py-1 text-xs'
        } font-medium rounded-sm transition-colors whitespace-nowrap cursor-pointer ${
          lang === 'pt'
            ? 'bg-white text-[#5C2A35] shadow-xs'
            : 'text-[#6B645C] hover:text-[#1F1B18]'
        }`}
      >
        PT
      </button>
      <button
        type="button"
        onClick={() => setLang('es')}
        aria-pressed={lang === 'es'}
        aria-label="Español"
        className={`${
          compact ? 'px-2 py-1 text-[11px]' : 'px-2.5 py-1 text-xs'
        } font-medium rounded-sm transition-colors whitespace-nowrap cursor-pointer ${
          lang === 'es'
            ? 'bg-white text-[#5C2A35] shadow-xs'
            : 'text-[#6B645C] hover:text-[#1F1B18]'
        }`}
      >
        ES
      </button>
    </div>
  );
}
