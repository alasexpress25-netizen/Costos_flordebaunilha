import { RefreshCw, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useI18n } from '../lib/i18n';

export function PWAUpdateBanner() {
  const { t } = useI18n();
  const [waitingWorker, setWaitingWorker] = useState<ServiceWorker | null>(null);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;

    let registrationRef: ServiceWorkerRegistration | null = null;
    let reloading = false;

    const handleControllerChange = () => {
      if (reloading) return;
      reloading = true;
      window.location.reload();
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible' && registrationRef) {
        registrationRef.update().catch(() => {
          // ignore offline update check error
        });
      }
    };

    navigator.serviceWorker.addEventListener('controllerchange', handleControllerChange);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    void navigator.serviceWorker
      .register('./sw.js', { scope: './' })
      .then((registration) => {
        registrationRef = registration;

        if (registration.waiting && navigator.serviceWorker.controller) {
          setWaitingWorker(registration.waiting);
          setDismissed(false);
        }

        registration.addEventListener('updatefound', () => {
          const installing = registration.installing;
          if (!installing) return;
          installing.addEventListener('statechange', () => {
            if (installing.state === 'installed' && navigator.serviceWorker.controller) {
              setWaitingWorker(installing);
              setDismissed(false);
            }
          });
        });
      })
      .catch(() => {
        // Ignore registration errors in unsupported environments
      });

    return () => {
      navigator.serviceWorker.removeEventListener('controllerchange', handleControllerChange);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, []);

  if (!waitingWorker || dismissed) return null;

  const handleUpdate = () => {
    waitingWorker.postMessage({ type: 'SKIP_WAITING' });
  };

  return (
    <div
      role="status"
      className="no-print fixed bottom-5 left-5 z-50 flex items-center gap-3 px-4 py-3 bg-[#341C18] text-[#FAF6EF] text-sm rounded-md shadow-lg border border-[#4E2F29]"
    >
      <span className="whitespace-nowrap">{t('Nova versão disponível', 'Nueva versión disponible')}</span>
      <button
        type="button"
        onClick={handleUpdate}
        className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium bg-[#FAF6EF] text-[#341C18] hover:bg-[#EFE8DC] rounded transition-colors whitespace-nowrap cursor-pointer"
      >
        <RefreshCw className="w-3.5 h-3.5" />
        <span>{t('Atualizar', 'Actualizar')}</span>
      </button>
      <button
        type="button"
        onClick={() => setDismissed(true)}
        aria-label={t('Dispensar aviso', 'Descartar aviso')}
        className="p-0.5 text-[#D8CCC4] hover:text-white cursor-pointer"
      >
        <X className="w-4 h-4" />
      </button>
    </div>
  );
}
