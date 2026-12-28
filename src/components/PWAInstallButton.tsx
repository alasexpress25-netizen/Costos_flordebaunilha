import { Download, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  subscribePwaInstall,
  triggerPwaInstall,
  type PwaInstallState,
} from '../lib/pwaInstall';

export function PWAInstallButton() {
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
        Aplicativo instalado neste aparelho.
      </p>
    );
  }

  if (installState.isStandalone) {
    return (
      <div className="space-y-1">
        <p className="text-xs font-medium text-[#1F1B18]">
          O aplicativo está aberto em modo tela cheia (sem barra do navegador).
        </p>
        <p className="text-xs text-[#6B645C]">
          Se você ainda não instalou, abra este endereço diretamente em uma aba normal do Chrome/Safari (com barra de endereço) e toque em{' '}
          <strong>Instalar aplicativo</strong> ou <strong>Adicionar à tela inicial</strong>.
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
        <span>Instalar aplicativo</span>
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
          <span>Como instalar no iPhone / iPad</span>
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
                  Instalar no iPhone / iPad
                </h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  aria-label="Fechar"
                  className="p-1 text-[#8C847B] hover:text-[#1F1B18] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <ol className="text-sm text-[#6B645C] space-y-2 list-decimal list-inside leading-relaxed">
                <li>Toque no botão <strong>Compartilhar</strong> na barra do Safari.</li>
                <li>Role para baixo e toque em <strong>Adicionar à Tela de Início</strong>.</li>
                <li>Confirme em <strong>Adicionar</strong>.</li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="w-full py-2 text-sm font-medium text-white bg-[#341C18] hover:bg-[#4A2923] rounded-md cursor-pointer"
              >
                Entendi
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return (
    <p className="text-xs text-[#6B645C]">
      Para instalar, abra o menu do navegador e escolha <strong>Instalar aplicativo</strong> ou{' '}
      <strong>Adicionar à tela inicial</strong>.
    </p>
  );
}
