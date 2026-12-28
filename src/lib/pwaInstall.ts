export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

export interface PwaInstallState {
  deferredPrompt: BeforeInstallPromptEvent | null;
  installedViaEvent: boolean;
  isStandalone: boolean;
}

type Listener = (state: PwaInstallState) => void;

const listeners = new Set<Listener>();
let initialized = false;
let deferredPrompt: BeforeInstallPromptEvent | null = null;
let installedViaEvent = false;

export function detectStandaloneDisplay(): boolean {
  if (typeof window === 'undefined') return false;
  const iosStandalone =
    (window.navigator as unknown as { standalone?: boolean }).standalone === true;
  if (iosStandalone) return true;

  if (typeof window.matchMedia !== 'function') return false;
  const matchesStandalone = window.matchMedia('(display-mode: standalone)').matches;
  const matchesBrowser = window.matchMedia('(display-mode: browser)').matches;
  return matchesStandalone && !matchesBrowser;
}

function getSnapshot(): PwaInstallState {
  return {
    deferredPrompt,
    installedViaEvent,
    isStandalone: detectStandaloneDisplay(),
  };
}

function emit() {
  const snapshot = getSnapshot();
  listeners.forEach((listener) => listener(snapshot));
}

export function initPwaInstallCapture(): void {
  if (initialized || typeof window === 'undefined') return;
  initialized = true;

  window.addEventListener('beforeinstallprompt', (e: Event) => {
    e.preventDefault();
    deferredPrompt = e as BeforeInstallPromptEvent;
    emit();
  });

  window.addEventListener('appinstalled', () => {
    installedViaEvent = true;
    deferredPrompt = null;
    emit();
  });

  if (typeof window.matchMedia === 'function') {
    const standaloneMq = window.matchMedia('(display-mode: standalone)');
    const browserMq = window.matchMedia('(display-mode: browser)');
    const onChange = () => emit();
    if (typeof standaloneMq.addEventListener === 'function') {
      standaloneMq.addEventListener('change', onChange);
      browserMq.addEventListener('change', onChange);
    }
  }
}

export function subscribePwaInstall(listener: Listener): () => void {
  initPwaInstallCapture();
  listeners.add(listener);
  listener(getSnapshot());
  return () => {
    listeners.delete(listener);
  };
}

export async function triggerPwaInstall(): Promise<'accepted' | 'dismissed' | 'unavailable'> {
  if (!deferredPrompt) return 'unavailable';
  const promptEvent = deferredPrompt;
  await promptEvent.prompt();
  const choice = await promptEvent.userChoice;
  if (choice.outcome === 'accepted') {
    installedViaEvent = true;
    deferredPrompt = null;
    emit();
  }
  return choice.outcome;
}
