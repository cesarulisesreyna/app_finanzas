import { useSyncExternalStore } from 'react';
import { get, set } from 'idb-keyval';
import { api, ApiError } from './api-client';
import { offlineStore, outboxKey } from './offline-store';

/**
 * Cola de ingresos/gastos capturados sin conexión. Cada uno conserva su
 * `idempotencyKey`: al sincronizar, si el servidor ya lo había recibido
 * (p. ej. la conexión se cortó a mitad de la respuesta) devuelve el mismo
 * movimiento y no se duplica.
 *
 * Solo se encolan ingresos y gastos ordinarios: no dependen de otros saldos
 * ni de validaciones concurrentes (a diferencia de abonos o reservas).
 */
export interface PendingTx {
  idempotencyKey: string;
  kind: 'income' | 'expense';
  amountCents: number;
  categoryId: string;
  accountId: string;
  effectiveDate: string;
  note?: string;
  createdAt: string;
  status: 'pending' | 'failed';
  error?: string;
}

let userId: string | null = null;
let items: PendingTx[] = [];
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

async function persist() {
  if (offlineStore && userId) await set(outboxKey(userId), items, offlineStore);
}

/** Carga la cola del usuario que inició sesión (cada usuario tiene la suya). */
export async function loadOutbox(forUser: string | null): Promise<void> {
  userId = forUser;
  items = forUser && offlineStore ? ((await get<PendingTx[]>(outboxKey(forUser), offlineStore)) ?? []) : [];
  emit();
}

export function getPending(): PendingTx[] {
  return items;
}

export function useOutbox(): PendingTx[] {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => items,
    () => items,
  );
}

export async function enqueue(tx: Omit<PendingTx, 'status' | 'createdAt'>): Promise<void> {
  if (!userId) throw new Error('Sin usuario para la cola');
  if (items.some((i) => i.idempotencyKey === tx.idempotencyKey)) return; // doble clic
  items = [...items, { ...tx, status: 'pending', createdAt: new Date().toISOString() }];
  emit();
  await persist();
}

export async function discard(idempotencyKey: string): Promise<void> {
  items = items.filter((i) => i.idempotencyKey !== idempotencyKey);
  emit();
  await persist();
}

export async function retry(idempotencyKey: string): Promise<void> {
  items = items.map((i) => (i.idempotencyKey === idempotencyKey ? { ...i, status: 'pending', error: undefined } : i));
  emit();
  await persist();
}

let running: Promise<{ synced: number; failed: number }> | null = null;

/**
 * Envía los pendientes en orden. Errores de red o del servidor (5xx, 401)
 * detienen la sincronización y se reintenta después; un rechazo definitivo
 * (400/404/409/422) marca el movimiento como fallido para que el usuario lo
 * revise, sin bloquear a los demás.
 */
export function syncOutbox(): Promise<{ synced: number; failed: number }> {
  running ??= (async () => {
    let synced = 0;
    let failed = 0;
    try {
      for (const item of [...items]) {
        if (item.status !== 'pending') continue;
        try {
          await api.post('/transactions', {
            kind: item.kind,
            amountCents: item.amountCents,
            categoryId: item.categoryId,
            accountId: item.accountId,
            effectiveDate: item.effectiveDate,
            note: item.note || undefined,
            idempotencyKey: item.idempotencyKey,
          });
          items = items.filter((i) => i.idempotencyKey !== item.idempotencyKey);
          synced += 1;
        } catch (err) {
          const definitive = err instanceof ApiError && err.status >= 400 && err.status < 500 && ![401, 408, 429].includes(err.status);
          if (!definitive) break;
          items = items.map((i) => (i.idempotencyKey === item.idempotencyKey ? { ...i, status: 'failed', error: err.message } : i));
          failed += 1;
        }
        emit();
        await persist();
      }
    } finally {
      running = null;
    }
    return { synced, failed };
  })();
  return running;
}

/** Solo para pruebas. */
export function __resetOutboxForTests() {
  userId = null;
  items = [];
  running = null;
}
