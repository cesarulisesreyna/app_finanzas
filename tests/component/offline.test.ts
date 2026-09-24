// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { decideBoot } from '@/app/boot';
import { applyPending } from '@/lib/pending';
import { __resetOutboxForTests, enqueue, getPending, loadOutbox, retry, syncOutbox, type PendingTx } from '@/lib/outbox';
import { setTokenGetter } from '@/lib/api-client';
import { offlineStore } from '@/lib/offline-store';
import { clear } from 'idb-keyval';
import type { DashboardDTO } from '@shared/domain';

describe('decisión de arranque', () => {
  const base = { isLoaded: false, isSignedIn: false, browserOnline: true, clerkTimedOut: false, offlineEnabled: true, hasOfflineSession: true };

  it('con Clerk cargado respeta la sesión', () => {
    expect(decideBoot({ ...base, isLoaded: true, isSignedIn: true })).toBe('signedIn');
    expect(decideBoot({ ...base, isLoaded: true, isSignedIn: false })).toBe('signedOut');
  });

  it('sin internet y con sesión previa entra en modo sin conexión', () => {
    expect(decideBoot({ ...base, browserOnline: false })).toBe('offline');
  });

  it('con conexión débil espera a Clerk y, si no carga a tiempo, usa lo guardado', () => {
    expect(decideBoot(base)).toBe('loading');
    expect(decideBoot({ ...base, clerkTimedOut: true })).toBe('offline');
  });

  it('sin sesión previa o con el modo desactivado nunca muestra datos sin Clerk', () => {
    expect(decideBoot({ ...base, browserOnline: false, hasOfflineSession: false })).toBe('unreachable');
    expect(decideBoot({ ...base, browserOnline: false, offlineEnabled: false })).toBe('unreachable');
    expect(decideBoot({ ...base, clerkTimedOut: true, hasOfflineSession: false })).toBe('unreachable');
    expect(decideBoot({ ...base, hasOfflineSession: false })).toBe('loading');
  });
});

describe('saldos con movimientos pendientes', () => {
  const dash = {
    period: { from: '2026-09-15', to: '2026-09-29' },
    realBalanceCents: 100_000,
    reservedSavingsCents: 20_000,
    pendingCommitmentsCents: 30_000,
    availableCents: 50_000,
    periodIncomeCents: 0,
    periodExpenseCents: 0,
    pay: { daysUntilPay: 5, dailyAllowanceCents: 10_000 },
    accounts: [
      { id: 'a1', balanceCents: 100_000 },
      { id: 'a2', balanceCents: 0 },
    ],
  } as unknown as DashboardDTO;
  const tx = (over: Partial<PendingTx>): PendingTx => ({
    idempotencyKey: 'k',
    kind: 'expense',
    amountCents: 1_000,
    categoryId: 'c',
    accountId: 'a1',
    effectiveDate: '2026-09-24',
    createdAt: '',
    status: 'pending',
    ...over,
  });

  it('resta gastos, suma ingresos y recalcula disponible y gasto diario', () => {
    const r = applyPending(dash, [tx({ amountCents: 5_000 }), tx({ kind: 'income', amountCents: 2_000, accountId: 'a2' })]);
    expect(r.realBalanceCents).toBe(97_000);
    expect(r.availableCents).toBe(47_000);
    expect(r.periodExpenseCents).toBe(5_000);
    expect(r.periodIncomeCents).toBe(2_000);
    expect(r.pay.dailyAllowanceCents).toBe(9_400);
    expect(r.accounts.find((a) => a.id === 'a1')!.balanceCents).toBe(95_000);
    expect(r.accounts.find((a) => a.id === 'a2')!.balanceCents).toBe(2_000);
  });

  it('ignora los fallidos y no cambia nada si no hay pendientes', () => {
    expect(applyPending(dash, [tx({ status: 'failed' })])).toBe(dash);
    expect(applyPending(dash, [])).toBe(dash);
  });
});

describe('cola de movimientos sin conexión', () => {
  const fetchMock = vi.fn();

  beforeEach(async () => {
    __resetOutboxForTests();
    await clear(offlineStore!);
    vi.stubGlobal('fetch', fetchMock);
    fetchMock.mockReset();
    setTokenGetter(async () => 'token-de-prueba-123');
    await loadOutbox('user_a');
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    setTokenGetter(null);
  });

  const item = (key: string) => ({
    idempotencyKey: key,
    kind: 'expense' as const,
    amountCents: 2_500,
    categoryId: 'c1',
    accountId: 'a1',
    effectiveDate: '2026-09-24',
  });
  const ok = () => new Response(JSON.stringify({ transaction: {}, replayed: false }), { status: 201 });

  it('guarda en el dispositivo, no duplica por doble clic y persiste entre sesiones', async () => {
    await enqueue(item('key-aaaaaaaa'));
    await enqueue(item('key-aaaaaaaa'));
    expect(getPending()).toHaveLength(1);
    __resetOutboxForTests();
    await loadOutbox('user_a');
    expect(getPending()).toHaveLength(1);
    // Otro usuario tiene su propia cola.
    await loadOutbox('user_b');
    expect(getPending()).toHaveLength(0);
  });

  it('envía con la misma clave de idempotencia y vacía la cola', async () => {
    await enqueue(item('key-bbbbbbbb'));
    await enqueue(item('key-cccccccc'));
    fetchMock.mockImplementation(async () => ok());
    const r = await syncOutbox();
    expect(r).toEqual({ synced: 2, failed: 0 });
    expect(getPending()).toHaveLength(0);
    const body = JSON.parse(fetchMock.mock.calls[0]![1].body);
    expect(body).toMatchObject({ idempotencyKey: 'key-bbbbbbbb', kind: 'expense', amountCents: 2_500, effectiveDate: '2026-09-24' });
    expect(fetchMock.mock.calls[0]![1].headers.Authorization).toBe('Bearer token-de-prueba-123');
  });

  it('un error de red detiene la sincronización y conserva los pendientes', async () => {
    await enqueue(item('key-dddddddd'));
    await enqueue(item('key-eeeeeeee'));
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
    const r = await syncOutbox();
    expect(r).toEqual({ synced: 0, failed: 0 });
    expect(getPending().map((p) => p.status)).toEqual(['pending', 'pending']);
  });

  it('un rechazo definitivo marca solo ese movimiento como fallido y sigue con los demás', async () => {
    await enqueue(item('key-ffffffff'));
    await enqueue(item('key-gggggggg'));
    fetchMock
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: { code: 'VALIDATION_ERROR', message: 'La categoría está archivada' } }), { status: 400 }))
      .mockResolvedValueOnce(ok());
    const r = await syncOutbox();
    expect(r).toEqual({ synced: 1, failed: 1 });
    expect(getPending()).toEqual([expect.objectContaining({ idempotencyKey: 'key-ffffffff', status: 'failed', error: 'La categoría está archivada' })]);
    await retry('key-ffffffff');
    expect(getPending()[0]!.status).toBe('pending');
  });
});
