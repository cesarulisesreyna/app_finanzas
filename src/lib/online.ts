import { useSyncExternalStore } from 'react';

/**
 * Estado de conexión de la app. Además de `navigator.onLine`, la app puede
 * entrar en modo sin conexión "forzado" cuando no logra contactar al servicio
 * de sesión (conexión débil que el navegador reporta como disponible).
 */
let forcedOffline = false;
const listeners = new Set<() => void>();

function subscribe(cb: () => void) {
  listeners.add(cb);
  window.addEventListener('online', cb);
  window.addEventListener('offline', cb);
  return () => {
    listeners.delete(cb);
    window.removeEventListener('online', cb);
    window.removeEventListener('offline', cb);
  };
}

export function setForcedOffline(value: boolean) {
  if (forcedOffline === value) return;
  forcedOffline = value;
  // Se notifica fuera del render en curso.
  queueMicrotask(() => listeners.forEach((l) => l()));
}

export function isAppOffline(): boolean {
  return forcedOffline || (typeof navigator !== 'undefined' && navigator.onLine === false);
}

/** true si la app puede hablar con el servidor. */
export function useOnline(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => !isAppOffline(),
    () => true,
  );
}

/** true si el navegador reporta conexión (sin importar el modo forzado). */
export function useBrowserOnline(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => navigator.onLine,
    () => true,
  );
}
