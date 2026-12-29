import { Download, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useI18n } from '../lib/i18n';
import {
  subscribePwaInstall,
  triggerPwaInstall,
  type PwaInstallState,
} from '../lib/pwaInstall';

export function PWAInstallButton() {
  const { t } = useI18n();
  const [installState, setInstallState] = useState<PwaInstallState>({
    deferredPrompt: null,
    installedViaEvent: false,
    isStandalone: false,
  });
  const [isIOS, setIsIOS] = useState(false);
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  useEffect(() => {
    const ua = window.navigator.userAgent.toLowerCase();
    setIsIOS(/iphone|ipad|ipod/.test(ua));
    return subscribePwaInstall(setInstallState);
  }, []);

  if (installState.installedViaEvent) {
    return (
      <p className="text-xs text-[#6B645C]">
        {t('Aplicativo instalado neste aparelho.', 'Aplicación instalada en este dispositivo.')}
      </p>
    );
  }

  if (installState.isStandalone) {
    return (
      <div className="space-y-1">
        <p className="text-xs font-medium text-[#1F1B18]">
          {t(
            'O aplicativo está aberto em modo tela cheia (sem barra do navegador).',
            'La aplicación está abierta en pantalla completa (sin barra del navegador).'
          )}
        </p>
        <p className="text-xs text-[#6B645C]">
          {t(
            'Se você ainda não instalou, abra este endereço diretamente em uma aba normal do Chrome/Safari (com barra de endereço) e toque em ',
            'Si aún no la instalaste, abre esta dirección en una pestaña normal de Chrome/Safari (con barra de dirección) y toca '
          )}
          <strong>{t('Instalar aplicativo', 'Instalar aplicación')}</strong>{' '}
          {t('ou', 'o')}{' '}
          <strong>{t('Adicionar à tela inicial', 'Añadir a la pantalla de inicio')}</strong>.
        </p>
      </div>
    );
  }

  if (installState.deferredPrompt) {
    return (
      <button
        type="button"
        onClick={() => {
          void triggerPwaInstall();
        }}
        className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-[#341C18] hover:bg-[#4A2923] rounded-md transition-colors cursor-pointer"
      >
        <Download className="w-4 h-4" />
        <span>{t('Instalar aplicativo', 'Instalar aplicación')}</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-[#1F1B18] bg-white border border-[#E6E2DB] hover:bg-[#F3F0EB] rounded-md transition-colors cursor-pointer"
        >
          <Download className="w-4 h-4" />
          <span>{t('Como instalar no iPhone / iPad', 'Cómo instalar en iPhone / iPad')}</span>
        </button>

        {showIOSGuide && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#1F1B18]/40 backdrop-blur-[1px]"
            role="dialog"
            aria-modal="true"
          >
            <div className="w-full max-w-sm bg-white border border-[#E6E2DB] rounded-lg p-6 shadow-xl space-y-4">
              <div className="flex items-start justify-between gap-3">
                <h3 className="font-display text-lg font-semibold text-[#1F1B18]">
                  {t('Instalar no iPhone / iPad', 'Instalar en iPhone / iPad')}
                </h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  aria-label={t('Fechar', 'Cerrar')}
                  className="p-1 text-[#8C847B] hover:text-[#1F1B18] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <ol className="text-sm text-[#6B645C] space-y-2 list-decimal list-inside leading-relaxed">
                <li>
                  {t('Toque no botão ', 'Toca el botón ')}
                  <strong>{t('Compartilhar', 'Compartir')}</strong>
                  {t(' na barra do Safari.', ' en la barra de Safari.')}
                </li>
                <li>
                  {t('Role para baixo e toque em ', 'Desplázate hacia abajo y toca ')}
                  <strong>{t('Adicionar à Tela de Início', 'Añadir a pantalla de inicio')}</strong>.
                </li>
                <li>
                  {t('Confirme em ', 'Confirma en ')}
                  <strong>{t('Adicionar', 'Añadir')}</strong>.
                </li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="w-full py-2 text-sm font-medium text-white bg-[#341C18] hover:bg-[#4A2923] rounded-md cursor-pointer"
              >
                {t('Entendi', 'Entendido')}
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return (
    <p className="text-xs text-[#6B645C]">
      {t(
        'Para instalar, abra o menu do navegador e escolha ',
        'Para instalar, abre el menú del navegador y elige '
      )}
      <strong>{t('Instalar aplicativo', 'Instalar aplicación')}</strong>{' '}
      {t('ou', 'o')}{' '}
      <strong>{t('Adicionar à tela inicial', 'Añadir a la pantalla de inicio')}</strong>.
    </p>
  );
}
