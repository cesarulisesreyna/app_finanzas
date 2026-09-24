/**
 * Decide cómo arrancar la app según el estado del servicio de sesión (Clerk)
 * y lo guardado en el dispositivo.
 *
 * - signedIn: Clerk cargó y hay sesión → modo normal.
 * - signedOut: Clerk cargó y no hay sesión → pantalla de acceso.
 * - offline: Clerk no carga (sin internet o conexión débil) pero este
 *   dispositivo tuvo una sesión y tiene el modo sin conexión activo →
 *   se muestran los datos guardados, solo lectura + captura en cola.
 * - unreachable: sin conexión y sin datos de una sesión previa → aviso.
 * - loading: esperando a Clerk.
 */
export type BootMode = 'loading' | 'signedIn' | 'signedOut' | 'offline' | 'unreachable';

/** Tiempo máximo esperando a Clerk con conexión antes de usar el modo sin conexión. */
export const CLERK_TIMEOUT_MS = 6_000;

export function decideBoot(s: {
  isLoaded: boolean;
  isSignedIn: boolean;
  browserOnline: boolean;
  clerkTimedOut: boolean;
  offlineEnabled: boolean;
  hasOfflineSession: boolean;
}): BootMode {
  if (s.isLoaded) return s.isSignedIn ? 'signedIn' : 'signedOut';
  const canUseOffline = s.offlineEnabled && s.hasOfflineSession;
  if (!s.browserOnline || s.clerkTimedOut) return canUseOffline ? 'offline' : 'unreachable';
  return 'loading';
}
