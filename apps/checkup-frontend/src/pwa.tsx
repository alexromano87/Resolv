import { useEffect, useState } from 'react';

/** Registra il service worker (solo in produzione, su HTTPS o localhost). */
export function registerServiceWorker(swUrl = `${import.meta.env.BASE_URL}sw.js`) {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  const register = () => {
    navigator.serviceWorker.register(swUrl).catch(() => {
      /* l'app funziona comunque senza service worker */
    });
  };
  if (document.readyState === 'complete') register();
  else window.addEventListener('load', register);
}

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

const DISMISS_KEY = 'pwa_install_dismissed_at';
const DISMISS_DAYS = 30;

const isStandalone = () =>
  window.matchMedia('(display-mode: standalone)').matches || (navigator as unknown as { standalone?: boolean }).standalone === true;

const isIos = () =>
  /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

const recentlyDismissed = () => {
  try {
    const t = Number(localStorage.getItem(DISMISS_KEY) || 0);
    return t > 0 && Date.now() - t < DISMISS_DAYS * 86400000;
  } catch {
    return false;
  }
};

/**
 * Invito discreto a installare il sito come app sul telefono/tablet:
 * Android/Chrome → pulsante "Installa" (prompt nativo); iPhone/iPad (Safari) →
 * istruzioni "Condividi → Aggiungi a Home". Non compare se l'app è già
 * installata/aperta come app, né per 30 giorni dopo "Non ora".
 */
export function InstallPrompt() {
  const [deferred, setDeferred] = useState<BeforeInstallPromptEvent | null>(null);
  const [iosHint, setIosHint] = useState(false);
  const [hidden, setHidden] = useState(true);

  useEffect(() => {
    if (isStandalone() || recentlyDismissed()) return;
    const touch = window.matchMedia('(pointer: coarse)').matches;
    if (!touch) return; // l'invito serve su telefono/tablet

    if (isIos()) {
      setIosHint(true);
      setHidden(false);
    }
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setDeferred(e as BeforeInstallPromptEvent);
      setHidden(false);
    };
    const onInstalled = () => setHidden(true);
    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  const dismiss = () => {
    try {
      localStorage.setItem(DISMISS_KEY, String(Date.now()));
    } catch {
      /* ignore */
    }
    setHidden(true);
  };

  const install = async () => {
    if (!deferred) return;
    await deferred.prompt();
    await deferred.userChoice.catch(() => undefined);
    setDeferred(null);
    setHidden(true);
  };

  if (hidden || (!deferred && !iosHint)) return null;

  return (
    <div
      role="dialog"
      aria-label="Installa l'app"
      className="fixed inset-x-3 z-[70] mx-auto max-w-md rounded-2xl border border-indigo-200 bg-white p-4 shadow-2xl"
      style={{ bottom: 'calc(env(safe-area-inset-bottom) + 0.75rem)' }}
    >
      <div className="flex items-start gap-3">
        <img src={`${import.meta.env.BASE_URL}pwa-192.png`} alt="" className="h-11 w-11 shrink-0 rounded-xl" />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-slate-900">Usa Resolv Checkup come app</p>
          {deferred ? (
            <p className="mt-0.5 text-xs text-slate-600">Aggiungila alla schermata Home: si apre a tutto schermo, come un'app.</p>
          ) : (
            <p className="mt-0.5 text-xs text-slate-600">
              Tocca <span className="font-semibold">Condividi</span> (il quadrato con la freccia) e poi{' '}
              <span className="font-semibold">Aggiungi alla schermata Home</span>.
            </p>
          )}
          <div className="mt-3 flex gap-2">
            {deferred && (
              <button type="button" onClick={install} className="min-h-[40px] rounded-xl bg-indigo-600 px-4 text-sm font-semibold text-white">
                Installa
              </button>
            )}
            <button type="button" onClick={dismiss} className="min-h-[40px] rounded-xl px-3 text-sm font-medium text-slate-500">
              Non ora
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
