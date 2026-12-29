import { Settings2 } from 'lucide-react';
import { LanguageSwitcher, useI18n } from '../lib/i18n';

export function ConfigPendingScreen() {
  const { t } = useI18n();

  return (
    <div className="min-h-screen flex items-center justify-center px-4 py-12 bg-[#FAF9F7] text-[#1F1B18] relative">
      <div className="absolute top-4 right-4">
        <LanguageSwitcher />
      </div>

      <div className="w-full max-w-md bg-white border border-[#E6E2DB] rounded-lg p-7 sm:p-8 space-y-5 text-center">
        <Settings2 className="w-8 h-8 text-[#5C2A35] mx-auto" />

        <div className="space-y-2">
          <div className="font-display text-3xl font-semibold tracking-tight text-[#1F1B18]">
            Flor de Baunilha
          </div>
          <h1 className="text-base font-semibold text-[#5C2A35]">
            {t('Configuração pendente', 'Configuración pendiente')}
          </h1>
          <p className="text-sm text-[#6B645C] leading-relaxed">
            {t(
              'O acesso a este aplicativo exige autenticação no Supabase. Configure as variáveis de ambiente antes de abrir o painel:',
              'El acceso a esta aplicación requiere autenticación en Supabase. Configura las variables de entorno antes de abrir el panel:'
            )}
          </p>
        </div>

        <div className="text-left bg-[#FAF9F7] border border-[#E6E2DB] rounded-md p-4 font-mono text-xs text-[#1F1B18] space-y-1">
          <div>VITE_SUPABASE_URL</div>
          <div>VITE_SUPABASE_ANON_KEY</div>
        </div>

        <p className="text-xs text-[#8C847B] leading-relaxed">
          {t(
            'Nenhum dado, receita ou exemplo é exibido sem conexão e login autorizado. Use apenas a chave publicável (anon), nunca ',
            'No se muestra ningún dato, receta o ejemplo sin conexión e inicio de sesión autorizado. Usa solo la clave pública (anon), nunca '
          )}
          <span className="font-mono">service_role</span>.
        </p>
      </div>
    </div>
  );
}
