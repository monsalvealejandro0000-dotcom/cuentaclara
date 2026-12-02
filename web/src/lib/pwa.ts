import * as React from 'react';

/**
 * CuentaClara instalable (fase 18, docs/18-app-en-el-celular.md): registra el service worker (web/public/sw.js)
 * y recuerda la invitación del navegador a instalar la app para mostrarla con un botón propio.
 */
type InstallPromptEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> };

let deferred: InstallPromptEvent | null = null;
let installedNow = false;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((fn) => fn());

export type Platform = 'ios' | 'android' | 'desktop';

export function platform(): Platform {
  const ua = navigator.userAgent;
  // El iPad con iPadOS se presenta como un Mac, pero con pantalla táctil.
  if (/iPhone|iPad|iPod/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return 'ios';
  if (/Android/i.test(ua)) return 'android';
  return 'desktop';
}

/** La app está abierta desde su ícono (instalada), no en una pestaña del navegador. */
export function isStandalone() {
  return window.matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

export function initPwa() {
  window.addEventListener('beforeinstallprompt', (e) => {
    // Sin la barrita automática del navegador: la invitación sale en el Dashboard y en Configuración, en español.
    e.preventDefault();
    deferred = e as InstallPromptEvent;
    notify();
  });
  window.addEventListener('appinstalled', () => {
    deferred = null;
    installedNow = true;
    notify();
  });
  // Solo con la app compilada (npm run build): en desarrollo, Vite recarga la página a su manera.
  if (import.meta.env.PROD && 'serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('/sw.js').catch(() => {
        /* sin service worker la app funciona igual; solo no se puede instalar en algunos navegadores */
      });
    });
  }
}

export function useInstall() {
  const [, rerender] = React.useReducer((n: number) => n + 1, 0);
  React.useEffect(() => {
    listeners.add(rerender);
    return () => {
      listeners.delete(rerender);
    };
  }, []);
  return {
    /** Ya está instalada y abierta como app. */
    installed: installedNow || isStandalone(),
    /** El navegador deja instalarla con un botón (Chrome y Edge en Android y en el computador). */
    canPrompt: deferred !== null,
    platform: platform(),
    /** Abre la ventana del navegador para instalar. true si la persona aceptó. */
    async install() {
      const e = deferred;
      if (!e) return false;
      deferred = null;
      await e.prompt();
      const { outcome } = await e.userChoice;
      notify();
      return outcome === 'accepted';
    },
  };
}
