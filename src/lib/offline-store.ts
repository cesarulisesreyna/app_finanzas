import { createStore, del, get, set, delMany, keys } from 'idb-keyval';
import type { PersistedClient, Persister } from '@tanstack/query-persist-client-core';
import { safeStorage } from './utils';

/**
 * Almacenamiento local del celular (IndexedDB) para el modo sin conexión.
 * - Caché de consultas por usuario (lo último que se vio).
 * - Cola de movimientos capturados sin conexión (por usuario).
 * Todo se guarda con el userId en la clave y se borra al cerrar sesión o al
 * desactivar el modo sin conexión en Ajustes.
 */

const store = typeof indexedDB !== 'undefined' ? createStore('mis-finanzas', 'offline') : null;

/** Versión del formato guardado: si cambia, se descarta la caché anterior. */
export const CACHE_BUSTER = 'v1';
/** Antigüedad máxima de los datos guardados. */
export const CACHE_MAX_AGE_MS = 1000 * 60 * 60 * 24 * 14;

const cacheKey = (userId: string) => `cache:${userId}`;
export const outboxKey = (userId: string) => `outbox:${userId}`;

// ─── Preferencia por dispositivo ────────────────────────────────────────────

const ENABLED_KEY = 'mf:offline-enabled';
const SESSION_KEY = 'mf:offline-session';

export function isOfflineEnabled(): boolean {
  return safeStorage.get(ENABLED_KEY) !== 'off';
}

export function setOfflineEnabled(on: boolean) {
  safeStorage.set(ENABLED_KEY, on ? 'on' : 'off');
}

/** Última sesión válida en este dispositivo (solo id y nombre; nunca tokens). */
export interface OfflineSession {
  userId: string;
  displayName: string;
  savedAt: string;
}

export function getOfflineSession(): OfflineSession | null {
  try {
    const raw = safeStorage.get(SESSION_KEY);
    if (!raw) return null;
    const s = JSON.parse(raw) as OfflineSession;
    return typeof s?.userId === 'string' ? s : null;
  } catch {
    return null;
  }
}

export function saveOfflineSession(userId: string, displayName: string) {
  safeStorage.set(SESSION_KEY, JSON.stringify({ userId, displayName, savedAt: new Date().toISOString() }));
}

export function clearOfflineSession() {
  safeStorage.remove(SESSION_KEY);
}

// ─── Caché de consultas (TanStack Query) ────────────────────────────────────

// Escrituras pendientes que se fuerzan al cerrar o minimizar la app.
const flushers = new Set<() => void>();
// Durante el cierre de sesión no se escribe nada (evita re-guardar datos ya borrados).
let suspended = false;

export function suspendPersistence() {
  suspended = true;
}

export function resumePersistence() {
  suspended = false;
}
if (typeof window !== 'undefined') {
  const flushAll = () => flushers.forEach((f) => f());
  window.addEventListener('pagehide', flushAll);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flushAll();
  });
}

export function createUserPersister(userId: string): Persister {
  // Se agrupan escrituras seguidas para no escribir en disco en cada cambio.
  let timer: ReturnType<typeof setTimeout> | null = null;
  let latest: PersistedClient | null = null;
  const write = () => {
    if (timer) clearTimeout(timer);
    timer = null;
    const client = latest;
    latest = null;
    if (client && store && isOfflineEnabled() && !suspended) void set(cacheKey(userId), client, store).catch(() => undefined);
  };
  flushers.add(write);
  return {
    persistClient: (client: PersistedClient) => {
      if (!store || !isOfflineEnabled() || suspended) return;
      latest = client;
      if (!timer) timer = setTimeout(write, 800);
    },
    restoreClient: async () => {
      if (!store || !isOfflineEnabled()) return undefined;
      return (await get<PersistedClient>(cacheKey(userId), store)) ?? undefined;
    },
    removeClient: async () => {
      if (store) await del(cacheKey(userId), store);
    },
  };
}

/** Borra caché (y opcionalmente la cola) del usuario. */
export async function clearUserData(userId: string, opts: { includeOutbox: boolean }) {
  if (!store) return;
  const toDelete = [cacheKey(userId)];
  if (opts.includeOutbox) toDelete.push(outboxKey(userId));
  await delMany(toDelete, store);
}

/** Borra todas las cachés guardadas (p. ej. al desactivar el modo sin conexión). */
export async function clearAllCaches() {
  if (!store) return;
  const all = (await keys(store)).filter((k) => String(k).startsWith('cache:'));
  await delMany(all, store);
}

/** Pide al navegador que no borre los datos guardados por falta de espacio. */
export async function requestPersistentStorage() {
  try {
    if (navigator.storage?.persist && !(await navigator.storage.persisted())) await navigator.storage.persist();
  } catch {
    /* no soportado */
  }
}

export { store as offlineStore };
