import {
  AlertTriangle,
  CheckCircle2,
  Cloud,
  Download,
  ImageUp,
  LogOut,
  RefreshCw,
  RotateCcw,
  Upload,
} from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { formatBRL } from '../lib/calc';
import { DEFAULT_PRODUCTION_SHORTCUTS, parseShortcutsInput } from '../lib/production';
import { HAS_ENV_SUPABASE_CONFIG } from '../lib/config';
import {
  dataUrlToBlob,
  isDataImageUrl,
  updateRecipePhotoUrlInTable,
  uploadRecipePhotoToR2,
} from '../lib/r2Upload';
import { exportBackupJSON, parseBackupFile } from '../lib/state';
import { isSupabaseConfigured } from '../lib/supabaseClient';
import { PWAInstallButton } from './PWAInstallButton';
import type { AppData, Settings, SupabaseConfig, SyncStatus } from '../types';

interface SettingsViewProps {
  data: AppData;
  supabaseConfig: SupabaseConfig;
  supabaseUserEmail: string | null;
  syncStatus: SyncStatus;
  tablesReady: boolean;
  onUpdateSettings: (next: Settings) => void;
  onImportData: (next: AppData) => void;
  onResetData: () => void;
  onSaveSupabaseConfig: (cfg: SupabaseConfig) => void;
  onSupabaseSignIn: (email: string, password: string) => Promise<string | null>;
  onSupabaseSignOut: () => Promise<void>;
  onSupabasePull: () => Promise<void>;
  onRecipePhotoMigrated: (recipeId: string, publicUrl: string) => void;
}

export function SettingsView({
  data,
  supabaseConfig,
  supabaseUserEmail,
  syncStatus,
  tablesReady,
  onUpdateSettings,
  onImportData,
  onResetData,
  onSaveSupabaseConfig,
  onSupabaseSignIn,
  onSupabaseSignOut,
  onSupabasePull,
  onRecipePhotoMigrated,
}: SettingsViewProps) {
  const s = data.settings;
  const fileRef = useRef<HTMLInputElement>(null);

  const [backupMessage, setBackupMessage] = useState<{ type: 'ok' | 'error'; text: string } | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);

  // Supabase local form state
  const [urlInput, setUrlInput] = useState(supabaseConfig.supabaseUrl);
  const [keyInput, setKeyInput] = useState(supabaseConfig.supabaseAnonKey);
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [configSavedMsg, setConfigSavedMsg] = useState<string | null>(null);
  const [shortcutsText, setShortcutsText] = useState<string>(() =>
    (data.settings.productionShortcuts && data.settings.productionShortcuts.length > 0
      ? data.settings.productionShortcuts
      : DEFAULT_PRODUCTION_SHORTCUTS
    ).join(', ')
  );
  const [shortcutsFeedback, setShortcutsFeedback] = useState<string | null>(null);

  // R2 photo migration state
  const [migratingPhotos, setMigratingPhotos] = useState(false);
  const [migrationProgress, setMigrationProgress] = useState<{
    done: number;
    total: number;
    migrated: number;
    currentName: string;
    notConfigured: boolean;
    errors: Array<{ name: string; error: string }>;
  } | null>(null);

  const pendingBase64Recipes = useMemo(
    () => data.recipes.filter((r) => isDataImageUrl(r.photoUrl)),
    [data.recipes]
  );

  const computedHourlyRate =
    s.monthlyWorkHours > 0 ? s.desiredMonthlyIncome / s.monthlyWorkHours : 0;

  const updateSettings = (patch: Partial<Settings>) => {
    const next: Settings = { ...s, ...patch };
    next.hourlyLaborRate =
      next.monthlyWorkHours > 0 ? next.desiredMonthlyIncome / next.monthlyWorkHours : 0;
    onUpdateSettings(next);
  };

  const handleImportFile = async (file: File | undefined) => {
    if (!file) return;
    setBackupMessage(null);
    try {
      const parsed = await parseBackupFile(file);
      onImportData(parsed);
      setBackupMessage({
        type: 'ok',
        text: `Backup importado com sucesso (${parsed.recipes.length} receitas e ${parsed.ingredients.length} itens).`,
      });
    } catch (err) {
      setBackupMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Erro ao importar backup.',
      });
    }
  };

  const handleSaveConfig = () => {
    onSaveSupabaseConfig({
      supabaseUrl: urlInput.trim(),
      supabaseAnonKey: keyInput.trim(),
    });
    setConfigSavedMsg('Configuração salva neste aparelho.');
    setTimeout(() => setConfigSavedMsg(null), 3000);
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthLoading(true);
    try {
      const err = await onSupabaseSignIn(loginEmail.trim(), loginPassword);
      if (err) {
        setAuthError(err);
      } else {
        setLoginPassword('');
      }
    } finally {
      setAuthLoading(false);
    }
  };

  const handleMigratePhotosToR2 = async () => {
    if (migratingPhotos || pendingBase64Recipes.length === 0) return;
    const queue = [...pendingBase64Recipes];
    setMigratingPhotos(true);
    const errors: Array<{ name: string; error: string }> = [];
    let migrated = 0;
    let notConfigured = false;

    setMigrationProgress({
      done: 0,
      total: queue.length,
      migrated: 0,
      currentName: queue[0]?.name || '',
      notConfigured: false,
      errors: [],
    });

    for (let i = 0; i < queue.length; i += 1) {
      const recipe = queue[i];
      setMigrationProgress({
        done: i,
        total: queue.length,
        migrated,
        currentName: recipe.name,
        notConfigured: false,
        errors: [...errors],
      });

      try {
        const blob = dataUrlToBlob(recipe.photoUrl);
        const uploadRes = await uploadRecipePhotoToR2(supabaseConfig, recipe.id, blob);

        if (uploadRes.notConfigured) {
          notConfigured = true;
          errors.push({
            name: recipe.name,
            error:
              uploadRes.error ||
              'R2 não configurado. Nenhuma foto base64 foi alterada.',
          });
          break;
        }

        if (!uploadRes.ok || !uploadRes.publicUrl) {
          errors.push({
            name: recipe.name,
            error: uploadRes.error || 'Falha ao enviar para o R2. Foto original mantida.',
          });
          continue;
        }

        // Só troca o base64 pela URL pública depois de confirmar a gravação no banco
        if (tablesReady) {
          const dbRes = await updateRecipePhotoUrlInTable(
            supabaseConfig,
            recipe.id,
            uploadRes.publicUrl
          );
          if (!dbRes.ok) {
            errors.push({
              name: recipe.name,
              error: `Foto enviada ao R2, mas falhou ao atualizar receita no Supabase (${dbRes.error}). Base64 mantido.`,
            });
            continue;
          }
        }

        onRecipePhotoMigrated(recipe.id, uploadRes.publicUrl);
        migrated += 1;
      } catch (err) {
        errors.push({
          name: recipe.name,
          error: err instanceof Error ? err.message : 'Erro inesperado ao migrar foto.',
        });
      }
    }

    setMigrationProgress({
      done: notConfigured ? migrated : queue.length,
      total: queue.length,
      migrated,
      currentName: '',
      notConfigured,
      errors,
    });
    setMigratingPhotos(false);
  };

  const configured = isSupabaseConfigured(supabaseConfig);

  return (
    <div className="space-y-8 max-w-4xl">
      <div>
        <h1 className="font-display text-3xl font-semibold tracking-tight text-[#1F1B18]">
          Configurações
        </h1>
        <p className="mt-1 text-sm text-[#6B645C]">
          Ajuste sua hora de trabalho, níveis operacionais, margens padrão, backup JSON e sincronização opcional na nuvem.
        </p>
      </div>

      {/* Mão de obra */}
      <section className="bg-white border border-[#E6E2DB] rounded-lg p-5 sm:p-6 space-y-5">
        <div>
          <h2 className="font-display text-xl font-semibold text-[#1F1B18]">
            Calculadora de hora de trabalho
          </h2>
          <p className="text-sm text-[#6B645C] mt-0.5">
            Defina quanto deseja ganhar por mês e quantas horas trabalha. Todas as receitas atualizam automaticamente.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 items-end">
          <div>
            <label className="block text-xs font-medium text-[#6B645C] mb-1">
              Renda mensal desejada (R$)
            </label>
            <input
              type="number"
              min="0"
              step="100"
              value={s.desiredMonthlyIncome || ''}
              onChange={(e) =>
                updateSettings({ desiredMonthlyIncome: parseFloat(e.target.value) || 0 })
              }
              className="w-full h-10 px-3 text-sm font-mono tabular-nums bg-white border border-[#E6E2DB] rounded-md text-[#1F1B18]"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[#6B645C] mb-1">
              Horas trabalhadas por mês
            </label>
            <input
              type="number"
              min="1"
              step="5"
              value={s.monthlyWorkHours || ''}
              onChange={(e) =>
                updateSettings({ monthlyWorkHours: parseFloat(e.target.value) || 1 })
              }
              className="w-full h-10 px-3 text-sm font-mono tabular-nums bg-white border border-[#E6E2DB] rounded-md text-[#1F1B18]"
            />
          </div>

          <div className="p-3 bg-[#F6EEF0] rounded-md border border-[#DFC6CC]">
            <div className="text-xs text-[#5C2A35]">Valor da sua hora (global)</div>
            <div className="font-mono text-xl font-semibold text-[#5C2A35] tabular-nums">
              {formatBRL(computedHourlyRate)}/h
            </div>
          </div>
        </div>

        <div className="pt-4 border-t border-[#E6E2DB] space-y-3">
          <div>
            <h3 className="text-sm font-semibold text-[#1F1B18]">
              Tarifas de mão de obra por tipo de receita (R$/h)
            </h3>
            <p className="text-xs text-[#6B645C] mt-0.5">
              Receitas antigas continuam usando o valor global acima até você escolher uma opção individual na receita.
            </p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-[#6B645C] mb-1">
                Mão de obra simples (R$/h)
              </label>
              <input
                type="number"
                min="0"
                step="0.5"
                value={s.laborRates?.simples ?? computedHourlyRate}
                onChange={(e) =>
                  updateSettings({
                    laborRates: {
                      simples: parseFloat(e.target.value) || 0,
                      comum: s.laborRates?.comum ?? computedHourlyRate,
                      especial: s.laborRates?.especial ?? computedHourlyRate,
                    },
                  })
                }
                className="w-full h-10 px-3 text-sm font-mono tabular-nums bg-white border border-[#E6E2DB] rounded-md text-[#1F1B18]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#6B645C] mb-1">
                Mão de obra comum (R$/h)
              </label>
              <input
                type="number"
                min="0"
                step="0.5"
                value={s.laborRates?.comum ?? computedHourlyRate}
                onChange={(e) =>
                  updateSettings({
                    laborRates: {
                      simples: s.laborRates?.simples ?? computedHourlyRate,
                      comum: parseFloat(e.target.value) || 0,
                      especial: s.laborRates?.especial ?? computedHourlyRate,
                    },
                  })
                }
                className="w-full h-10 px-3 text-sm font-mono tabular-nums bg-white border border-[#E6E2DB] rounded-md text-[#1F1B18]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#6B645C] mb-1">
                Mão de obra especial (R$/h)
              </label>
              <input
                type="number"
                min="0"
                step="0.5"
                value={s.laborRates?.especial ?? computedHourlyRate}
                onChange={(e) =>
                  updateSettings({
                    laborRates: {
                      simples: s.laborRates?.simples ?? computedHourlyRate,
                      comum: s.laborRates?.comum ?? computedHourlyRate,
                      especial: parseFloat(e.target.value) || 0,
                    },
                  })
                }
                className="w-full h-10 px-3 text-sm font-mono tabular-nums bg-white border border-[#E6E2DB] rounded-md text-[#1F1B18]"
              />
            </div>
          </div>
        </div>

        <div className="max-w-sm">
          <label className="block text-xs font-medium text-[#6B645C] mb-1">
            Nome da confeitaria (exibido na Ficha técnica)
          </label>
          <input
            type="text"
            value={s.businessName}
            onChange={(e) => updateSettings({ businessName: e.target.value })}
            className="w-full h-10 px-3 text-sm bg-white border border-[#E6E2DB] rounded-md text-[#1F1B18]"
          />
        </div>
      </section>

      {/* Níveis operacionais */}
      <section className="bg-white border border-[#E6E2DB] rounded-lg p-5 sm:p-6 space-y-4">
        <div>
          <h2 className="font-display text-xl font-semibold text-[#1F1B18]">
            Níveis de custo operacional (R$/hora)
          </h2>
          <p className="text-sm text-[#6B645C] mt-0.5">
            Estime gás, energia, água e desgaste de equipamentos para cada intensidade de produção.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-medium text-[#6B645C] mb-1">
              Leve — montagem, sem forno/fogão
            </label>
            <input
              type="number"
              min="0"
              step="0.5"
              value={s.operationalLevels.leve}
              onChange={(e) =>
                updateSettings({
                  operationalLevels: {
                    ...s.operationalLevels,
                    leve: parseFloat(e.target.value) || 0,
                  },
                })
              }
              className="w-full h-10 px-3 text-sm font-mono tabular-nums bg-white border border-[#E6E2DB] rounded-md text-[#1F1B18]"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[#6B645C] mb-1">
              Moderada — fogão, batedeira, doces
            </label>
            <input
              type="number"
              min="0"
              step="0.5"
              value={s.operationalLevels.moderada}
              onChange={(e) =>
                updateSettings({
                  operationalLevels: {
                    ...s.operationalLevels,
                    moderada: parseFloat(e.target.value) || 0,
                  },
                })
              }
              className="w-full h-10 px-3 text-sm font-mono tabular-nums bg-white border border-[#E6E2DB] rounded-md text-[#1F1B18]"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[#6B645C] mb-1">
              Intensa — forno contínuo e resfriamento
            </label>
            <input
              type="number"
              min="0"
              step="0.5"
              value={s.operationalLevels.intensa}
              onChange={(e) =>
                updateSettings({
                  operationalLevels: {
                    ...s.operationalLevels,
                    intensa: parseFloat(e.target.value) || 0,
                  },
                })
              }
              className="w-full h-10 px-3 text-sm font-mono tabular-nums bg-white border border-[#E6E2DB] rounded-md text-[#1F1B18]"
            />
          </div>
        </div>
      </section>

      {/* Margens sugeridas */}
      <section className="bg-white border border-[#E6E2DB] rounded-lg p-5 sm:p-6 space-y-4">
        <div>
          <h2 className="font-display text-xl font-semibold text-[#1F1B18]">
            Margens sugeridas (% sobre o custo)
          </h2>
          <p className="text-sm text-[#6B645C] mt-0.5">
            Padrão inicial: 50% (atacado/entrada), 70% (recomendado) e 100% (varejo premium).
          </p>
        </div>

        <div className="grid grid-cols-3 gap-4 max-w-md">
          {[0, 1, 2].map((idx) => (
            <div key={idx}>
              <label className="block text-xs font-medium text-[#6B645C] mb-1">
                Faixa {idx + 1} (%)
              </label>
              <input
                type="number"
                min="1"
                step="5"
                value={s.defaultMargins[idx]}
                onChange={(e) => {
                  const nextMargins: [number, number, number] = [...s.defaultMargins] as [
                    number,
                    number,
                    number,
                  ];
                  nextMargins[idx] = Math.max(1, parseFloat(e.target.value) || 0);
                  updateSettings({ defaultMargins: nextMargins });
                }}
                className="w-full h-10 px-3 text-sm font-mono tabular-nums bg-white border border-[#E6E2DB] rounded-md text-[#1F1B18]"
              />
            </div>
          ))}
        </div>
      </section>

      {/* Atalhos de produção */}
      <section className="bg-white border border-[#E6E2DB] rounded-lg p-5 sm:p-6 space-y-4">
        <div>
          <h2 className="font-display text-xl font-semibold text-[#1F1B18]">
            Atalhos de produção (tela Produzi)
          </h2>
          <p className="text-sm text-[#6B645C] mt-0.5">
            Quantidades rápidas exibidas ao abrir a tela de produção (separadas por vírgula). Também podem ser editadas diretamente na tela Produzi.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-end gap-3 max-w-lg">
          <div className="flex-1">
            <label
              htmlFor="settings-production-shortcuts"
              className="block text-xs font-medium text-[#6B645C] mb-1"
            >
              Quantidades de atalho
            </label>
            <input
              id="settings-production-shortcuts"
              type="text"
              value={shortcutsText}
              onChange={(e) => {
                setShortcutsFeedback(null);
                setShortcutsText(e.target.value);
              }}
              placeholder="12, 24, 48, 96"
              className="w-full h-10 px-3 text-sm font-mono tabular-nums bg-white border border-[#E6E2DB] rounded-md text-[#1F1B18]"
            />
          </div>
          <button
            type="button"
            onClick={() => {
              const parsed = parseShortcutsInput(shortcutsText);
              if (parsed.length === 0) {
                setShortcutsFeedback('Informe ao menos um número maior que zero.');
                return;
              }
              setShortcutsText(parsed.join(', '));
              updateSettings({ productionShortcuts: parsed });
              setShortcutsFeedback('Atalhos salvos.');
              setTimeout(() => setShortcutsFeedback(null), 2500);
            }}
            className="h-10 px-4 text-sm font-medium text-[#1F1B18] bg-[#F3F0EB] hover:bg-[#E6E2DB] rounded-md transition-colors cursor-pointer whitespace-nowrap"
          >
            Salvar atalhos
          </button>
        </div>
        {shortcutsFeedback && (
          <p
            className={`text-xs ${
              shortcutsFeedback.includes('salvos') ? 'text-[#1E6F4C]' : 'text-[#A83232]'
            }`}
          >
            {shortcutsFeedback}
          </p>
        )}
      </section>

      {/* Backup JSON */}
      <section className="bg-white border border-[#E6E2DB] rounded-lg p-5 sm:p-6 space-y-4">
        <div>
          <h2 className="font-display text-xl font-semibold text-[#1F1B18]">
            Backup local (JSON)
          </h2>
          <p className="text-sm text-[#6B645C] mt-0.5">
            Exporte uma cópia completa dos seus ingredientes, receitas e configurações ou restaure um arquivo salvo anteriormente.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => exportBackupJSON(data)}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-[#5C2A35] hover:bg-[#471F28] rounded-md transition-colors cursor-pointer"
          >
            <Download className="w-4 h-4" />
            <span>Exportar backup JSON</span>
          </button>

          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-[#1F1B18] bg-white border border-[#E6E2DB] hover:bg-[#F3F0EB] rounded-md transition-colors cursor-pointer"
          >
            <Upload className="w-4 h-4" />
            <span>Importar backup JSON</span>
          </button>

          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            className="hidden"
            onChange={(e) => {
              void handleImportFile(e.target.files?.[0]);
              e.target.value = '';
            }}
          />

          {!confirmReset ? (
            <button
              type="button"
              onClick={() => setConfirmReset(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-sm text-[#6B645C] hover:text-[#A83232] transition-colors cursor-pointer ml-auto"
            >
              <RotateCcw className="w-4 h-4" />
              <span>Restaurar exemplos</span>
            </button>
          ) : (
            <div className="flex items-center gap-2 ml-auto">
              <span className="text-xs text-[#A83232]">Substituir dados atuais?</span>
              <button
                type="button"
                onClick={() => {
                  onResetData();
                  setConfirmReset(false);
                }}
                className="px-3 py-1.5 text-xs font-medium text-white bg-[#A83232] rounded-md cursor-pointer"
              >
                Confirmar
              </button>
              <button
                type="button"
                onClick={() => setConfirmReset(false)}
                className="px-2 py-1.5 text-xs text-[#6B645C] cursor-pointer"
              >
                Cancelar
              </button>
            </div>
          )}
        </div>

        {backupMessage && (
          <p
            className={`text-sm px-3 py-2 rounded-md ${
              backupMessage.type === 'ok'
                ? 'bg-[#EAF4EF] text-[#1E6F4C]'
                : 'bg-[#FBECEC] text-[#A83232]'
            }`}
          >
            {backupMessage.text}
          </p>
        )}
      </section>

      {/* Supabase Sync */}
      <section className="bg-white border border-[#E6E2DB] rounded-lg p-5 sm:p-6 space-y-5">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="font-display text-xl font-semibold text-[#1F1B18] flex items-center gap-2">
              <Cloud className="w-5 h-5 text-[#5C2A35]" />
              <span>Sincronização na nuvem (Supabase)</span>
            </h2>
            <p className="text-sm text-[#6B645C] mt-0.5">
              Acesso protegido por login. Os dados ficam salvos na tabela{' '}
              <span className="font-mono text-xs">flor_calculadora</span> do Supabase com cache local vinculado apenas à conta conectada.
            </p>
          </div>
          <span className="text-xs text-[#6B645C] whitespace-nowrap">{syncStatus.message}</span>
        </div>

        {HAS_ENV_SUPABASE_CONFIG && (
          <p className="text-xs text-[#1E6F4C] bg-[#EAF4EF] border border-[#C3DFD0] px-3 py-2 rounded-md">
            URL e chave publicável do Supabase já estão embutidas neste build (via{' '}
            <span className="font-mono">VITE_SUPABASE_URL</span> e{' '}
            <span className="font-mono">VITE_SUPABASE_ANON_KEY</span>).
          </p>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-[#6B645C] mb-1">
              URL do projeto Supabase
            </label>
            <input
              type="url"
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
              placeholder="https://xxxx.supabase.co"
              className="w-full h-10 px-3 text-sm font-mono bg-white border border-[#E6E2DB] rounded-md text-[#1F1B18]"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-[#6B645C] mb-1">
              Chave publicável (anon key)
            </label>
            <input
              type="password"
              value={keyInput}
              onChange={(e) => setKeyInput(e.target.value)}
              placeholder="eyJhbGciOi..."
              className="w-full h-10 px-3 text-sm font-mono bg-white border border-[#E6E2DB] rounded-md text-[#1F1B18]"
            />
          </div>
        </div>

        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={handleSaveConfig}
            className="px-4 py-2 text-sm font-medium text-[#1F1B18] bg-[#F3F0EB] hover:bg-[#E6E2DB] rounded-md transition-colors cursor-pointer"
          >
            Salvar conexão
          </button>
          {configSavedMsg && (
            <span className="text-xs text-[#1E6F4C]">{configSavedMsg}</span>
          )}
        </div>

        {configured && (
          <div className="pt-4 border-t border-[#E6E2DB]">
            {supabaseUserEmail ? (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="text-sm text-[#1F1B18]">
                  Conectado como <strong>{supabaseUserEmail}</strong>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void onSupabasePull()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium text-[#1F1B18] bg-white border border-[#E6E2DB] hover:bg-[#F3F0EB] rounded-md cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Recarregar do servidor</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void onSupabaseSignOut()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-sm font-medium text-[#A83232] bg-white border border-[#E6E2DB] hover:bg-[#FBECEC] rounded-md cursor-pointer"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>Sair</span>
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleLogin} className="space-y-3 max-w-md">
                <div className="text-sm font-medium text-[#1F1B18]">
                  Entrar com sua conta autorizada
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <input
                    type="email"
                    required
                    value={loginEmail}
                    onChange={(e) => setLoginEmail(e.target.value)}
                    placeholder="email@exemplo.com"
                    className="h-10 px-3 text-sm bg-white border border-[#E6E2DB] rounded-md"
                  />
                  <input
                    type="password"
                    required
                    value={loginPassword}
                    onChange={(e) => setLoginPassword(e.target.value)}
                    placeholder="Senha"
                    className="h-10 px-3 text-sm bg-white border border-[#E6E2DB] rounded-md"
                  />
                </div>
                {authError && <p className="text-xs text-[#A83232]">{authError}</p>}
                <button
                  type="submit"
                  disabled={authLoading}
                  className="px-4 py-2 text-sm font-medium text-white bg-[#5C2A35] hover:bg-[#471F28] disabled:opacity-60 rounded-md cursor-pointer"
                >
                  {authLoading ? 'Entrando...' : 'Entrar'}
                </button>
              </form>
            )}
          </div>
        )}

        <details className="pt-2 text-xs text-[#6B645C]">
          <summary className="cursor-pointer font-medium hover:text-[#1F1B18]">
            Ver estrutura esperada da tabela no Supabase
          </summary>
          <pre className="mt-2 p-3 bg-[#FAF9F7] border border-[#E6E2DB] rounded-md font-mono text-[11px] overflow-x-auto text-[#1F1B18]">
{`tabela: flor_calculadora
colunas:
  - id (int, primary key, linha única id = 1)
  - data (jsonb — ingredientes, receitas e configurações)
  - updated_at (timestamptz)
  - updated_by (text — email de quem salvou)`}
          </pre>
        </details>
      </section>

      {/* Cloudflare R2 — Armazenamento de fotos */}
      <section className="bg-white border border-[#E6E2DB] rounded-lg p-5 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
          <div>
            <h2 className="font-display text-xl font-semibold text-[#1F1B18] flex items-center gap-2">
              <ImageUp className="w-5 h-5 text-[#5C2A35]" />
              <span>Fotos das receitas (Cloudflare R2)</span>
            </h2>
            <p className="text-sm text-[#6B645C] mt-0.5">
              Novas fotos enviadas são gravadas no R2 via URL assinada gerada na Edge Function{' '}
              <span className="font-mono text-xs">assinar-upload-foto</span>, salvando apenas a URL pública em{' '}
              <span className="font-mono text-xs">receitas.foto_url</span>. As fotos de exemplo do repositório continuam como estão.
            </p>
          </div>
          <button
            type="button"
            disabled={migratingPhotos || pendingBase64Recipes.length === 0 || !supabaseUserEmail}
            onClick={() => void handleMigratePhotosToR2()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#1F1B18] bg-[#F3F0EB] hover:bg-[#E6E2DB] disabled:opacity-50 border border-[#E6E2DB] rounded-md transition-colors whitespace-nowrap self-start cursor-pointer"
          >
            {migratingPhotos ? (
              <RefreshCw className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <ImageUp className="w-3.5 h-3.5" />
            )}
            <span>
              {migratingPhotos ? 'Migrando...' : 'Migrar fotos para o R2'}
            </span>
          </button>
        </div>

        <p className="text-xs text-[#6B645C]">
          {pendingBase64Recipes.length === 0
            ? 'Nenhuma receita possui foto em base64 pendente de migração.'
            : `${pendingBase64Recipes.length} ${
                pendingBase64Recipes.length === 1
                  ? 'receita com foto em base64 pronta'
                  : 'receitas com foto em base64 prontas'
              } para migrar. Nenhuma foto é apagada antes da confirmação de envio.`}
        </p>

        {migrationProgress && (
          <div className="space-y-2.5 pt-2 border-t border-[#E6E2DB]">
            {migratingPhotos && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs text-[#6B645C]">
                  <span>
                    Enviando: <strong className="text-[#1F1B18]">{migrationProgress.currentName}</strong>
                  </span>
                  <span className="font-mono tabular-nums">
                    {migrationProgress.done}/{migrationProgress.total}
                  </span>
                </div>
                <div className="h-1.5 w-full bg-[#F3F0EB] rounded-full overflow-hidden">
                  <div
                    className="h-full bg-[#5C2A35] transition-all"
                    style={{
                      width: `${Math.round(
                        (migrationProgress.done / Math.max(1, migrationProgress.total)) * 100
                      )}%`,
                    }}
                  />
                </div>
              </div>
            )}

            {!migratingPhotos && migrationProgress.migrated > 0 && (
              <div className="flex items-center gap-2 text-xs text-[#1E6F4C] bg-[#EAF4EF] border border-[#C3DFD0] px-3 py-2 rounded-md">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>
                  {migrationProgress.migrated}{' '}
                  {migrationProgress.migrated === 1
                    ? 'foto migrada para o R2 com sucesso.'
                    : 'fotos migradas para o R2 com sucesso.'}
                </span>
              </div>
            )}

            {migrationProgress.errors.length > 0 && (
              <div className="space-y-1.5 text-xs bg-[#FDF6F6] border border-[#E5BABA] text-[#A83232] px-3 py-2.5 rounded-md">
                <div className="flex items-center gap-1.5 font-medium">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>
                    {migrationProgress.notConfigured
                      ? 'R2 não configurado — nenhuma foto foi perdida ou alterada:'
                      : `${migrationProgress.errors.length} ${
                          migrationProgress.errors.length === 1 ? 'falha' : 'falhas'
                        } (as fotos originais em base64 foram mantidas):`}
                  </span>
                </div>
                <ul className="list-disc pl-5 space-y-0.5">
                  {migrationProgress.errors.map((err, idx) => (
                    <li key={`${err.name}-${idx}`}>
                      <strong>{err.name}:</strong> {err.error}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Aplicativo instalável (PWA) */}
      <section className="bg-white border border-[#E6E2DB] rounded-lg p-5 sm:p-6 space-y-3">
        <div>
          <h2 className="font-display text-xl font-semibold text-[#1F1B18]">
            Instalar no celular ou computador
          </h2>
          <p className="text-sm text-[#6B645C] mt-0.5">
            Adicione a calculadora à tela inicial para abrir em tela cheia como aplicativo. O login continua obrigatório ao abrir sem sessão ativa.
          </p>
        </div>
        <PWAInstallButton />
      </section>
    </div>
  );
}
