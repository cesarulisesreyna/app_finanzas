import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { key, SETUP, setupUser, startTestApi, type TestApi } from './harness.js';
import { occurrencesBetween } from '../../shared/recurrence.js';
import { payScheduleToRecurrence } from '../../shared/periods.js';
import { todayInTimeZone, addDays } from '../../shared/dates.js';

let api: TestApi;

beforeAll(async () => {
  api = await startTestApi();
});

afterAll(async () => {
  await api?.stop();
});

const today = () => todayInTimeZone('America/Monterrey');

async function balanceOf(user: string, accountId: string): Promise<number> {
  const res = await api.call(user, 'GET', '/accounts?includeArchived=1');
  return res.body.items.find((a: { id: string }) => a.id === accountId).balanceCents;
}

async function dashboard(user: string) {
  const res = await api.call(user, 'GET', '/dashboard');
  expect(res.status).toBe(200);
  return res.body;
}

describe('autenticación y salud', () => {
  it('health es público y no revela infraestructura', async () => {
    const res = await api.call(null, 'GET', '/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok', service: 'mis-finanzas' });
  });

  it('las rutas privadas responden 401 sin sesión o con token inválido', async () => {
    for (const path of ['/profile', '/accounts', '/transactions', '/dashboard', '/reports', '/export/csv', '/export/json', '/debts']) {
      expect((await api.call(null, 'GET', path)).status).toBe(401);
    }
    const bad = await api.call(null, 'GET', '/accounts', undefined, { authorization: 'Bearer invalid-token-xyz' });
    expect(bad.status).toBe(401);
    expect((await api.call(null, 'POST', '/transactions', {})).status).toBe(401);
  });

  it('las respuestas de la API no se cachean', async () => {
    const res = await api.call(null, 'GET', '/health');
    expect(res.headers.get('cache-control')).toContain('no-store');
  });

  it('acepta la reescritura de Vercel (/api/router?__path=…&path=…)', async () => {
    await setupUser(api, 'rewrite1');
    const res = await api.call('rewrite1', 'GET', '/router?__path=transactions&path=transactions&limit=5');
    expect(res.status).toBe(200);
    expect(res.body.items).toEqual([]);
  });

  it('ruta desconocida → 404 y método incorrecto → 405', async () => {
    expect((await api.call('x', 'GET', '/no-existe')).status).toBe(404);
    expect((await api.call('x', 'PUT', '/accounts')).status).toBe(405);
  });
});

describe('configuración inicial', () => {
  it('perfil nulo antes de configurar; la configuración es idempotente', async () => {
    expect((await api.call('setup1', 'GET', '/profile')).body.profile).toBeNull();
    // Endpoints de negocio exigen configuración.
    expect((await api.call('setup1', 'GET', '/dashboard')).status).toBe(422);
    const { account, categories } = await setupUser(api, 'setup1');
    expect(account.balanceCents).toBe(1_000_000);
    expect(categories.filter((c) => c.type === 'expense')).toHaveLength(10);
    expect(categories.filter((c) => c.type === 'income')).toHaveLength(5);
    // El ingreso habitual es previsión: no se crean movimientos.
    const tx = await api.call('setup1', 'GET', '/transactions');
    expect(tx.body.items).toHaveLength(0);
  });

  it('rechaza ownerId u otros campos desconocidos en el cuerpo', async () => {
    const res = await api.call('setup2', 'PUT', '/profile', {
      displayName: 'x',
      ownerId: 'otro',
      timeZone: 'America/Monterrey',
      payFrequency: 'monthly',
      payDays: [1],
      payAnchorDate: '2026-09-01',
      savingsTargetPercent: 0,
      initialAccount: { name: 'a', type: 'cash', openingBalanceCents: 0 },
    });
    expect(res.status).toBe(400);
  });
});

describe('cuentas, ingresos, gastos y transferencias', () => {
  it('ingresos suman, gastos restan, transferencias conservan el total', async () => {
    const { account, expenseCat, incomeCat } = await setupUser(api, 'ledger1');
    const cash = (await api.call('ledger1', 'POST', '/accounts', { name: 'Efectivo', type: 'cash', openingBalanceCents: 50_000 })).body.account;
    expect(cash.balanceCents).toBe(50_000);

    const inc = await api.call('ledger1', 'POST', '/transactions', {
      kind: 'income', amountCents: 200_000, categoryId: incomeCat.id, accountId: account.id, idempotencyKey: key(),
    });
    expect(inc.status).toBe(201);
    const exp = await api.call('ledger1', 'POST', '/transactions', {
      kind: 'expense', amountCents: 12_345, categoryId: expenseCat.id, accountId: account.id, idempotencyKey: key(),
    });
    expect(exp.status).toBe(201);
    expect(exp.body.transaction.effectiveDate).toBe(today());
    expect(await balanceOf('ledger1', account.id)).toBe(1_000_000 + 200_000 - 12_345);

    const before = (await dashboard('ledger1')).realBalanceCents;
    const tr = await api.call('ledger1', 'POST', '/transfers', {
      fromAccountId: account.id, toAccountId: cash.id, amountCents: 30_000, idempotencyKey: key(),
    });
    expect(tr.status).toBe(201);
    expect(await balanceOf('ledger1', account.id)).toBe(1_000_000 + 200_000 - 12_345 - 30_000);
    expect(await balanceOf('ledger1', cash.id)).toBe(80_000);
    expect((await dashboard('ledger1')).realBalanceCents).toBe(before);

    const same = await api.call('ledger1', 'POST', '/transfers', {
      fromAccountId: cash.id, toAccountId: cash.id, amountCents: 1, idempotencyKey: key(),
    });
    expect(same.status).toBe(400);
  });

  it('valida importes: positivo, entero, dentro de límite', async () => {
    const { account, expenseCat } = await setupUser(api, 'ledger2');
    for (const amountCents of [0, -5, 1.5, 10_000_000_001, '100']) {
      const res = await api.call('ledger2', 'POST', '/transactions', {
        kind: 'expense', amountCents, categoryId: expenseCat.id, accountId: account.id, idempotencyKey: key(),
      });
      expect(res.status).toBe(400);
    }
  });

  it('no permite usar categoría de ingreso en un gasto', async () => {
    const { account, incomeCat } = await setupUser(api, 'ledger3');
    const res = await api.call('ledger3', 'POST', '/transactions', {
      kind: 'expense', amountCents: 100, categoryId: incomeCat.id, accountId: account.id, idempotencyKey: key(),
    });
    expect(res.status).toBe(400);
  });

  it('doble clic / reintento con la misma idempotencyKey no duplica', async () => {
    const { account, expenseCat } = await setupUser(api, 'idem1');
    const body = { kind: 'expense', amountCents: 5_000, categoryId: expenseCat.id, accountId: account.id, idempotencyKey: key() };
    const [a, b] = await Promise.all([
      api.call('idem1', 'POST', '/transactions', body),
      api.call('idem1', 'POST', '/transactions', body),
    ]);
    expect([a.status, b.status].sort()).toEqual([200, 201]);
    const c = await api.call('idem1', 'POST', '/transactions', body);
    expect(c.status).toBe(200);
    expect(c.body.replayed).toBe(true);
    const list = await api.call('idem1', 'GET', '/transactions');
    expect(list.body.items).toHaveLength(1);
    expect(await balanceOf('idem1', account.id)).toBe(1_000_000 - 5_000);
    // Reusar la clave para otra operación → 409.
    const mismatch = await api.call('idem1', 'POST', '/transactions', { ...body, amountCents: 1 });
    expect(mismatch.status).toBe(409);
  });

  it('edición de movimiento ordinario y anulación lógica', async () => {
    const { account, expenseCat } = await setupUser(api, 'edit1');
    const created = await api.call('edit1', 'POST', '/transactions', {
      kind: 'expense', amountCents: 1_000, categoryId: expenseCat.id, accountId: account.id, idempotencyKey: key(), note: 'tacos',
    });
    const id = created.body.transaction.id;
    const patched = await api.call('edit1', 'PATCH', `/transactions/${id}`, { amountCents: 2_500, note: 'tacos al pastor' });
    expect(patched.status).toBe(200);
    expect(await balanceOf('edit1', account.id)).toBe(1_000_000 - 2_500);
    const voided = await api.call('edit1', 'POST', `/transactions/${id}/void`, { reason: 'error' });
    expect(voided.body.transaction.status).toBe('voided');
    expect(await balanceOf('edit1', account.id)).toBe(1_000_000);
    // Anular dos veces es idempotente.
    expect((await api.call('edit1', 'POST', `/transactions/${id}/void`, {})).status).toBe(200);
    // El historial por defecto oculta anulados; status=all los incluye.
    expect((await api.call('edit1', 'GET', '/transactions')).body.items).toHaveLength(0);
    expect((await api.call('edit1', 'GET', '/transactions?status=all')).body.items).toHaveLength(1);
  });

  it('archivar cuenta exige saldo cero', async () => {
    await setupUser(api, 'arch1');
    const acc = (await api.call('arch1', 'POST', '/accounts', { name: 'Vieja', type: 'cash', openingBalanceCents: 100 })).body.account;
    expect((await api.call('arch1', 'PATCH', `/accounts/${acc.id}`, { archived: true })).status).toBe(422);
    const zero = (await api.call('arch1', 'POST', '/accounts', { name: 'Vacía', type: 'cash', openingBalanceCents: 0 })).body.account;
    const res = await api.call('arch1', 'PATCH', `/accounts/${zero.id}`, { archived: true });
    expect(res.status).toBe(200);
    expect(res.body.account.archivedAt).not.toBeNull();
  });
});

describe('aislamiento entre usuarios', () => {
  it('el usuario B no puede leer ni modificar recursos de A aunque conozca los IDs', async () => {
    const a = await setupUser(api, 'iso_a');
    await setupUser(api, 'iso_b');
    const tx = await api.call('iso_a', 'POST', '/transactions', {
      kind: 'expense', amountCents: 700, categoryId: a.expenseCat.id, accountId: a.account.id, idempotencyKey: key(),
    });
    const txId = tx.body.transaction.id;
    const debt = (await api.call('iso_a', 'POST', '/debts', {
      name: 'Préstamo', originalAmountCents: 10_000, openingOutstandingCents: 10_000, startDate: '2026-01-01',
    })).body.debt;
    const goal = (await api.call('iso_a', 'POST', '/savings/goals', { name: 'Viaje', targetCents: 50_000 })).body.goal;

    // Lecturas y escrituras de B sobre IDs de A → 404 (sin revelar existencia).
    expect((await api.call('iso_b', 'PATCH', `/transactions/${txId}`, { amountCents: 1 })).status).toBe(404);
    expect((await api.call('iso_b', 'POST', `/transactions/${txId}/void`, {})).status).toBe(404);
    expect((await api.call('iso_b', 'PATCH', `/accounts/${a.account.id}`, { name: 'hack' })).status).toBe(404);
    expect((await api.call('iso_b', 'GET', `/debts/${debt.id}`)).status).toBe(404);
    expect((await api.call('iso_b', 'POST', `/savings/goals/${goal.id}/reserve`, { amountCents: 1, accountId: a.account.id, idempotencyKey: key() })).status).toBe(404);
    // B intenta gastar desde la cuenta de A.
    const b = await api.call('iso_b', 'GET', '/categories');
    const bCat = b.body.items.find((c: { type: string }) => c.type === 'expense').id;
    expect((await api.call('iso_b', 'POST', '/transactions', {
      kind: 'expense', amountCents: 1, categoryId: bCat, accountId: a.account.id, idempotencyKey: key(),
    })).status).toBe(404);
    // B filtra historial por la cuenta de A: no ve nada.
    const filtered = await api.call('iso_b', 'GET', `/transactions?accountId=${a.account.id}`);
    expect(filtered.body.items).toHaveLength(0);
    // Los datos de A siguen intactos.
    expect(await balanceOf('iso_a', a.account.id)).toBe(1_000_000 - 700);
    const csvB = await api.call('iso_b', 'GET', '/export/csv');
    expect(csvB.text).not.toContain(txId);
  });
});

describe('historial: filtros y paginación', () => {
  it('pagina con cursor estable y filtra por tipo, categoría y texto', async () => {
    const { account, expenseCat, servicesCat, incomeCat } = await setupUser(api, 'hist1');
    for (let i = 0; i < 25; i += 1) {
      await api.call('hist1', 'POST', '/transactions', {
        kind: 'expense', amountCents: 100 + i, categoryId: i % 2 ? expenseCat.id : servicesCat.id, accountId: account.id,
        effectiveDate: addDays('2026-08-01', i), note: i === 7 ? 'Pago de luz CFE' : undefined, idempotencyKey: key(),
      });
    }
    await api.call('hist1', 'POST', '/transactions', {
      kind: 'income', amountCents: 999, categoryId: incomeCat.id, accountId: account.id, effectiveDate: '2026-08-10', idempotencyKey: key(),
    });
    const seen = new Set<string>();
    let cursor: string | null = null;
    let pages = 0;
    do {
      const res: { body: { items: { id: string; effectiveDate: string }[]; nextCursor: string | null } } = await api.call(
        'hist1', 'GET', `/transactions?limit=10${cursor ? `&cursor=${cursor}` : ''}`,
      );
      for (const item of res.body.items) seen.add(item.id);
      cursor = res.body.nextCursor;
      pages += 1;
    } while (cursor && pages < 10);
    expect(seen.size).toBe(26);
    expect(pages).toBe(3);

    const incomes = await api.call('hist1', 'GET', '/transactions?kind=income');
    expect(incomes.body.items).toHaveLength(1);
    const byCat = await api.call('hist1', 'GET', `/transactions?categoryId=${expenseCat.id}&limit=100`);
    expect(byCat.body.items).toHaveLength(12);
    const search = await api.call('hist1', 'GET', '/transactions?q=luz%20cfe');
    expect(search.body.items).toHaveLength(1);
    const range = await api.call('hist1', 'GET', '/transactions?from=2026-08-01&to=2026-08-05&kind=expense');
    expect(range.body.items).toHaveLength(5);
    // Inyección NoSQL / regex: se trata como texto literal.
    const inj = await api.call('hist1', 'GET', '/transactions?q=.*');
    expect(inj.body.items).toHaveLength(0);
    expect((await api.call('hist1', 'GET', '/transactions?kind=hack')).status).toBe(400);
    expect((await api.call('hist1', 'GET', '/transactions?limit=1000')).status).toBe(400);
  });
});

describe('deudas', () => {
  it('dar de alta una deuda no reduce el saldo real; el abono resta de la cuenta y de la deuda una sola vez', async () => {
    const { account } = await setupUser(api, 'debt1');
    const before = await dashboard('debt1');
    const debt = (await api.call('debt1', 'POST', '/debts', {
      name: 'Tarjeta', creditor: 'Banco', originalAmountCents: 500_000, openingOutstandingCents: 300_000, startDate: '2026-09-01',
    })).body.debt;
    expect(debt.outstandingCents).toBe(300_000);
    expect(debt.percentPaid).toBe(40);
    expect((await dashboard('debt1')).realBalanceCents).toBe(before.realBalanceCents);

    const pay = await api.call('debt1', 'POST', `/debts/${debt.id}/payments`, { amountCents: 100_000, accountId: account.id, idempotencyKey: key() });
    expect(pay.status).toBe(201);
    expect(pay.body.debt.outstandingCents).toBe(200_000);
    expect(await balanceOf('debt1', account.id)).toBe(1_000_000 - 100_000);
    const d = await dashboard('debt1');
    expect(d.periodDebtPaymentsCents).toBe(100_000);
    expect(d.periodExpenseCents).toBe(0); // no se cuenta como gasto de consumo

    const over = await api.call('debt1', 'POST', `/debts/${debt.id}/payments`, { amountCents: 200_001, accountId: account.id, idempotencyKey: key() });
    expect(over.status).toBe(422);
    const settle = await api.call('debt1', 'POST', `/debts/${debt.id}/payments`, { amountCents: 200_000, accountId: account.id, idempotencyKey: key() });
    expect(settle.body.debt.isSettled).toBe(true);
    expect(settle.body.debt.percentPaid).toBe(100);
    const again = await api.call('debt1', 'POST', `/debts/${debt.id}/payments`, { amountCents: 1, accountId: account.id, idempotencyKey: key() });
    expect(again.status).toBe(422);

    // Anular un abono reabre la deuda.
    const detail = await api.call('debt1', 'GET', `/debts/${debt.id}`);
    expect(detail.body.debt.payments).toHaveLength(2);
    await api.call('debt1', 'POST', `/transactions/${pay.body.payment.id}/void`, {});
    const reopened = (await api.call('debt1', 'GET', `/debts/${debt.id}`)).body.debt;
    expect(reopened.outstandingCents).toBe(100_000);
    expect(reopened.isSettled).toBe(false);
  });

  it('no acepta abonos a una deuda archivada', async () => {
    const { account } = await setupUser(api, 'debtarch');
    const debt = (await api.call('debtarch', 'POST', '/debts', {
      name: 'Vieja', originalAmountCents: 10_000, openingOutstandingCents: 10_000, startDate: '2026-01-01',
    })).body.debt;
    await api.call('debtarch', 'PATCH', `/debts/${debt.id}`, { archived: true });
    const res = await api.call('debtarch', 'POST', `/debts/${debt.id}/payments`, { amountCents: 100, accountId: account.id, idempotencyKey: key() });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('DEBT_ARCHIVED');
    expect(await balanceOf('debtarch', account.id)).toBe(1_000_000);
  });

  it('abonos concurrentes no dejan saldo negativo ni sobrepasan lo pendiente', async () => {
    const { account } = await setupUser(api, 'debt2');
    const debt = (await api.call('debt2', 'POST', '/debts', {
      name: 'Préstamo', originalAmountCents: 100_000, openingOutstandingCents: 100_000, startDate: '2026-09-01',
    })).body.debt;
    const attempts = await Promise.all(
      Array.from({ length: 5 }, () =>
        api.call('debt2', 'POST', `/debts/${debt.id}/payments`, { amountCents: 40_000, accountId: account.id, idempotencyKey: key() }),
      ),
    );
    const ok = attempts.filter((r) => r.status === 201).length;
    const rejected = attempts.filter((r) => r.status === 422).length;
    expect(ok).toBe(2);
    expect(rejected).toBe(3);
    const final = (await api.call('debt2', 'GET', `/debts/${debt.id}`)).body.debt;
    expect(final.outstandingCents).toBe(20_000);
    expect(final.paidCents).toBe(80_000);
  });
});

describe('compromisos recurrentes', () => {
  it('un vencimiento no reduce el saldo hasta pagarse; pagar dos veces no duplica', async () => {
    const { account, servicesCat } = await setupUser(api, 'rec1');
    const t = today();
    const rule = (await api.call('rec1', 'POST', '/recurring', {
      name: 'Internet', expectedAmountCents: 59_900, categoryId: servicesCat.id, accountId: account.id, frequency: 'monthly', startDate: t,
    })).body.rule;
    expect(rule.nextDueDate).toBe(t);
    expect(await balanceOf('rec1', account.id)).toBe(1_000_000);
    const d1 = await dashboard('rec1');
    expect(d1.upcoming[0].ruleName).toBe('Internet');

    const body = { dueDate: t, idempotencyKey: key() };
    const first = await api.call('rec1', 'POST', `/recurring/${rule.id}/pay`, body);
    expect(first.status).toBe(201);
    const retry = await api.call('rec1', 'POST', `/recurring/${rule.id}/pay`, body);
    expect(retry.status).toBe(200);
    const second = await api.call('rec1', 'POST', `/recurring/${rule.id}/pay`, { dueDate: t, idempotencyKey: key() });
    expect(second.status).toBe(409);
    // Dos pagos simultáneos con claves distintas: solo uno gana (índice único parcial).
    expect(await balanceOf('rec1', account.id)).toBe(1_000_000 - 59_900);

    const occ = await api.call('rec1', 'GET', `/recurring/occurrences?from=${t}&to=${t}`);
    expect(occ.body.items[0].status).toBe('paid');

    // Anular el pago devuelve la ocurrencia a pendiente y permite pagarla de nuevo.
    await api.call('rec1', 'POST', `/transactions/${first.body.payment.id}/void`, {});
    const occ2 = await api.call('rec1', 'GET', `/recurring/occurrences?from=${t}&to=${t}`);
    expect(occ2.body.items[0].status).toBe('pending');
    const repay = await api.call('rec1', 'POST', `/recurring/${rule.id}/pay`, { dueDate: t, amountCents: 61_000, idempotencyKey: key() });
    expect(repay.status).toBe(201);
    expect(await balanceOf('rec1', account.id)).toBe(1_000_000 - 61_000);
  });

  it('pagos simultáneos de la misma ocurrencia con claves distintas → un solo cargo', async () => {
    const { account, servicesCat } = await setupUser(api, 'rec2');
    const t = today();
    const rule = (await api.call('rec2', 'POST', '/recurring', {
      name: 'Luz', expectedAmountCents: 30_000, categoryId: servicesCat.id, accountId: account.id, frequency: 'monthly', startDate: t,
    })).body.rule;
    const results = await Promise.all(
      Array.from({ length: 4 }, () => api.call('rec2', 'POST', `/recurring/${rule.id}/pay`, { dueDate: t, idempotencyKey: key() })),
    );
    expect(results.filter((r) => r.status === 201)).toHaveLength(1);
    expect(results.filter((r) => r.status === 409)).toHaveLength(3);
    expect(await balanceOf('rec2', account.id)).toBe(1_000_000 - 30_000);
  });

  it('omitir un vencimiento no crea movimientos; una fecha inválida se rechaza', async () => {
    const { account, servicesCat } = await setupUser(api, 'rec3');
    const t = today();
    const rule = (await api.call('rec3', 'POST', '/recurring', {
      name: 'Gym', expectedAmountCents: 50_000, categoryId: servicesCat.id, accountId: account.id, frequency: 'weekly', startDate: t,
    })).body.rule;
    expect((await api.call('rec3', 'POST', `/recurring/${rule.id}/skip`, { dueDate: t })).status).toBe(200);
    const occ = await api.call('rec3', 'GET', `/recurring/occurrences?from=${t}&to=${t}`);
    expect(occ.body.items[0].status).toBe('skipped');
    expect((await api.call('rec3', 'GET', '/transactions')).body.items).toHaveLength(0);
    expect((await api.call('rec3', 'POST', `/recurring/${rule.id}/pay`, { dueDate: t, idempotencyKey: key() })).status).toBe(409);
    expect((await api.call('rec3', 'POST', `/recurring/${rule.id}/pay`, { dueDate: addDays(t, 1), idempotencyKey: key() })).status).toBe(400);
    // Desactivar la recurrencia conserva el historial.
    const archived = await api.call('rec3', 'PATCH', `/recurring/${rule.id}`, { archived: true });
    expect(archived.body.rule.archivedAt).not.toBeNull();
  });

  it('una cuota vinculada a deuda se registra como abono, no como gasto adicional', async () => {
    const { account } = await setupUser(api, 'rec4');
    const t = today();
    const debt = (await api.call('rec4', 'POST', '/debts', {
      name: 'Moto', originalAmountCents: 240_000, openingOutstandingCents: 240_000, startDate: '2026-01-01',
      expectedPaymentCents: 20_000, frequency: 'monthly', recurring: { accountId: account.id, firstDueDate: t },
    })).body.debt;
    expect(debt.nextDueDate).toBe(t);
    const rules = (await api.call('rec4', 'GET', '/recurring')).body.items;
    expect(rules).toHaveLength(1);
    const res = await api.call('rec4', 'POST', `/recurring/${rules[0].id}/pay`, { dueDate: t, idempotencyKey: key() });
    expect(res.status).toBe(201);
    expect(res.body.payment.kind).toBe('debt_payment');
    const d = await dashboard('rec4');
    expect(d.periodExpenseCents).toBe(0);
    expect(d.periodDebtPaymentsCents).toBe(20_000);
    expect(d.realBalanceCents).toBe(1_000_000 - 20_000);
    const debtAfter = (await api.call('rec4', 'GET', `/debts/${debt.id}`)).body.debt;
    expect(debtAfter.outstandingCents).toBe(220_000);
    // La cuota pagada no vuelve a reservarse en el disponible.
    expect(d.upcoming.find((o: { dueDate: string }) => o.dueDate === t)).toBeUndefined();
  });
});

describe('ahorro y disponible', () => {
  it('reservar reduce el disponible pero no el saldo real; liberar lo revierte', async () => {
    const { account } = await setupUser(api, 'sav1');
    const goal = (await api.call('sav1', 'POST', '/savings/goals', { name: 'Emergencias', targetCents: 500_000 })).body.goal;
    const d0 = await dashboard('sav1');
    const r = await api.call('sav1', 'POST', `/savings/goals/${goal.id}/reserve`, { amountCents: 200_000, accountId: account.id, idempotencyKey: key() });
    expect(r.status).toBe(201);
    expect(r.body.goal.percent).toBe(40);
    const d1 = await dashboard('sav1');
    expect(d1.realBalanceCents).toBe(d0.realBalanceCents);
    expect(d1.reservedSavingsCents).toBe(200_000);
    expect(d1.availableCents).toBe(d0.availableCents - 200_000);

    // No se puede reservar más que el saldo no reservado de la cuenta.
    const tooMuch = await api.call('sav1', 'POST', `/savings/goals/${goal.id}/reserve`, { amountCents: 800_001, accountId: account.id, idempotencyKey: key() });
    expect(tooMuch.status).toBe(422);

    const rel = await api.call('sav1', 'POST', `/savings/goals/${goal.id}/release`, { amountCents: 200_000, accountId: account.id, idempotencyKey: key() });
    expect(rel.status).toBe(201);
    const d2 = await dashboard('sav1');
    expect(d2.reservedSavingsCents).toBe(0);
    expect(d2.availableCents).toBe(d0.availableCents);
    const overRelease = await api.call('sav1', 'POST', `/savings/goals/${goal.id}/release`, { amountCents: 1, accountId: account.id, idempotencyKey: key() });
    expect(overRelease.status).toBe(422);
  });

  it('reservas concurrentes no superan el saldo disponible de la cuenta', async () => {
    const { account } = await setupUser(api, 'sav2');
    const goal = (await api.call('sav2', 'POST', '/savings/goals', { name: 'Auto', targetCents: 5_000_000 })).body.goal;
    const results = await Promise.all(
      Array.from({ length: 4 }, () =>
        api.call('sav2', 'POST', `/savings/goals/${goal.id}/reserve`, { amountCents: 400_000, accountId: account.id, idempotencyKey: key() }),
      ),
    );
    expect(results.filter((r) => r.status === 201)).toHaveLength(2);
    expect((await dashboard('sav2')).reservedSavingsCents).toBe(800_000);
  });

  it('el disponible negativo se muestra negativo y no descuenta compromisos dos veces', async () => {
    const { account, servicesCat } = await setupUser(api, 'avail1');
    const t = today();
    const d0 = await dashboard('avail1');
    // Compromiso por más que el saldo, dentro del horizonte (vence hoy).
    await api.call('avail1', 'POST', '/recurring', {
      name: 'Renta', expectedAmountCents: 1_500_000, categoryId: servicesCat.id, accountId: account.id, frequency: 'monthly', startDate: t,
    });
    await api.call('avail1', 'POST', '/recurring', {
      name: 'Agua', expectedAmountCents: 10_000, amountIsEstimate: true, categoryId: servicesCat.id, accountId: account.id, frequency: 'monthly', startDate: t,
    });
    const d1 = await dashboard('avail1');
    expect(d1.pendingCommitmentsCents).toBe(1_510_000);
    expect(d1.estimatedCommitmentsCents).toBe(10_000);
    expect(d1.availableCents).toBe(d0.realBalanceCents - 1_510_000);
    expect(d1.availableCents).toBeLessThan(0);
    // Tras pagar la renta, sale de compromisos y entra al saldo: total igual.
    const rules = (await api.call('avail1', 'GET', '/recurring')).body.items;
    const renta = rules.find((r: { name: string }) => r.name === 'Renta');
    await api.call('avail1', 'POST', `/recurring/${renta.id}/pay`, { dueDate: t, idempotencyKey: key() });
    const d2 = await dashboard('avail1');
    expect(d2.pendingCommitmentsCents).toBe(10_000);
    expect(d2.availableCents).toBe(d1.availableCents);
  });
});

describe('sueldo', () => {
  it('guarda cuánto te pagan, detecta si ya registraste el sueldo del periodo y calcula el gasto diario', async () => {
    await setupUser(api, 'pay1');
    const upd = await api.call('pay1', 'PUT', '/profile', { payAmountCents: 1_250_000 });
    expect(upd.body.profile.payAmountCents).toBe(1_250_000);

    const d0 = await dashboard('pay1');
    expect(d0.pay.amountCents).toBe(1_250_000);
    expect(d0.pay.paycheckRegistered).toBe(false);
    expect(d0.pay.salaryCategoryId).toBeTruthy();
    expect(d0.pay.daysUntilPay).toBeGreaterThanOrEqual(1);
    expect(d0.pay.dailyAllowanceCents).toBe(Math.floor(d0.availableCents / d0.pay.daysUntilPay));
    // Configurar el sueldo NO registra ningún ingreso.
    expect(d0.realBalanceCents).toBe(1_000_000);

    const account = (await api.call('pay1', 'GET', '/accounts')).body.items[0];
    await api.call('pay1', 'POST', '/transactions', {
      kind: 'income', amountCents: 1_250_000, categoryId: d0.pay.salaryCategoryId, accountId: account.id,
      effectiveDate: d0.pay.lastPayDate, idempotencyKey: key(),
    });
    const d1 = await dashboard('pay1');
    expect(d1.pay.paycheckRegistered).toBe(true);
    expect(d1.realBalanceCents).toBe(2_250_000);

    // Se puede quitar el monto (null).
    expect((await api.call('pay1', 'PUT', '/profile', { payAmountCents: null })).body.profile.payAmountCents).toBeNull();
  });
});

describe('sueldo automático', () => {
  const pay = { payFrequency: 'semimonthly' as const, payDays: [15, 30], payAnchorDate: '2026-09-15' };

  it('suma el sueldo cada día de cobro posterior al alta, una sola vez, y se pone al corriente', async () => {
    const res = await api.call('auto1', 'PUT', '/profile', { ...SETUP, payAmountCents: 1_250_000, initialAccount: { ...SETUP.initialAccount, openingBalanceCents: 40_000 } });
    expect(res.body.profile.autoSalary).toBe(true);
    // Recién registrado: el cobro de este periodo ya está en el saldo inicial, no se suma.
    expect((await dashboard('auto1')).realBalanceCents).toBe(40_000);

    // Simula que el usuario se dio de alta hace 40 días.
    const since = addDays(today(), -40);
    await api.db.collection('profiles').updateOne({ ownerId: 'auto1' }, { $set: { autoSalarySince: since } });
    const expected = occurrencesBetween(payScheduleToRecurrence(pay), addDays(since, 1), today());
    expect(expected.length).toBeGreaterThanOrEqual(2);

    // Varias lecturas simultáneas no duplican.
    await Promise.all([dashboard('auto1'), api.call('auto1', 'GET', '/accounts'), api.call('auto1', 'GET', '/transactions')]);
    const d = await dashboard('auto1');
    expect(d.realBalanceCents).toBe(40_000 + expected.length * 1_250_000);
    const list = (await api.call('auto1', 'GET', '/transactions?kind=income&limit=100')).body.items;
    expect(list).toHaveLength(expected.length);
    expect(list.every((e: { isAuto: boolean; note: string }) => e.isAuto && e.note === 'Sueldo (automático)')).toBe(true);
    expect(list.map((e: { effectiveDate: string }) => e.effectiveDate).sort()).toEqual(expected);
    expect(d.pay.paycheckRegistered).toBe(true);
    expect(d.pay.autoPaycheck?.date).toBe(expected[expected.length - 1]);

    // Si no le pagaron y anula ese ingreso, no vuelve a crearse.
    const last = list.find((e: { effectiveDate: string }) => e.effectiveDate === expected[expected.length - 1]);
    await api.call('auto1', 'POST', `/transactions/${last.id}/void`, { reason: 'No me pagaron' });
    const after = await dashboard('auto1');
    expect(after.realBalanceCents).toBe(40_000 + (expected.length - 1) * 1_250_000);
    expect((await api.call('auto1', 'GET', '/transactions?kind=income&limit=100')).body.items).toHaveLength(expected.length - 1);

    // Puede ajustarse el monto si llegó distinto.
    const first = list.find((e: { effectiveDate: string }) => e.effectiveDate === expected[0]);
    expect((await api.call('auto1', 'PATCH', `/transactions/${first.id}`, { amountCents: 1_200_000 })).status).toBe(200);
  });

  it('respeta un sueldo registrado a mano en ese periodo y se puede desactivar', async () => {
    await api.call('auto2', 'PUT', '/profile', { ...SETUP, payAmountCents: 500_000 });
    const since = addDays(today(), -20);
    await api.db.collection('profiles').updateOne({ ownerId: 'auto2' }, { $set: { autoSalarySince: since } });
    const dates = occurrencesBetween(payScheduleToRecurrence(pay), addDays(since, 1), today());
    const cats = (await api.call('auto2', 'GET', '/categories')).body.items;
    const salary = cats.find((c: { name: string; type: string }) => c.type === 'income' && c.name === 'Sueldo');
    const account = (await api.db.collection('accounts').findOne({ ownerId: 'auto2' }))!;
    // Registro manual (p. ej. me pagaron un poco distinto) el mismo día de cobro, antes de que corra el automático.
    await api.db.collection('ledger_events').insertOne({
      ownerId: 'auto2', kind: 'income', amountCents: 480_000, effectiveDate: dates[0], accountId: account._id, fromAccountId: null,
      toAccountId: null, categoryId: new (await import('mongodb')).ObjectId(salary.id), note: null, debtId: null, recurringRuleId: null,
      recurringOccurrenceKey: null, recurringDueDate: null, savingsGoalId: null, idempotencyKey: key(), status: 'active',
      voidedAt: null, voidReason: null, voidedBy: null, createdBy: 'auto2', createdAt: new Date(), updatedAt: new Date(),
    });
    const incomes = (await api.call('auto2', 'GET', '/transactions?kind=income&limit=100')).body.items;
    expect(incomes.filter((e: { effectiveDate: string }) => e.effectiveDate === dates[0])).toHaveLength(1);
    expect(incomes).toHaveLength(dates.length);

    const off = await api.call('auto2', 'PUT', '/profile', { autoSalary: false });
    expect(off.body.profile.autoSalary).toBe(false);
    // Al reactivarlo no se suman cobros pasados.
    await api.db.collection('profiles').updateOne({ ownerId: 'auto2' }, { $set: { autoSalarySince: addDays(today(), -60) } });
    await api.call('auto2', 'PUT', '/profile', { autoSalary: true });
    const again = (await api.call('auto2', 'GET', '/transactions?kind=income&limit=100')).body.items;
    expect(again).toHaveLength(dates.length);
  });
});

describe('reportes y exportación', () => {
  it('los reportes separan ingresos, consumo, abonos, transferencias y reservas', async () => {
    const { account, expenseCat, incomeCat } = await setupUser(api, 'rep1');
    const cash = (await api.call('rep1', 'POST', '/accounts', { name: 'Cartera', type: 'cash', openingBalanceCents: 0 })).body.account;
    const d = '2026-09-20';
    await api.call('rep1', 'POST', '/transactions', { kind: 'income', amountCents: 100_000, categoryId: incomeCat.id, accountId: account.id, effectiveDate: d, idempotencyKey: key() });
    await api.call('rep1', 'POST', '/transactions', { kind: 'expense', amountCents: 20_000, categoryId: expenseCat.id, accountId: account.id, effectiveDate: d, idempotencyKey: key() });
    await api.call('rep1', 'POST', '/transfers', { fromAccountId: account.id, toAccountId: cash.id, amountCents: 5_000, effectiveDate: d, idempotencyKey: key() });
    const debt = (await api.call('rep1', 'POST', '/debts', { name: 'D', originalAmountCents: 50_000, openingOutstandingCents: 50_000, startDate: d })).body.debt;
    await api.call('rep1', 'POST', `/debts/${debt.id}/payments`, { amountCents: 7_000, accountId: account.id, effectiveDate: d, idempotencyKey: key() });
    const goal = (await api.call('rep1', 'POST', '/savings/goals', { name: 'G', targetCents: 10_000 })).body.goal;
    await api.call('rep1', 'POST', `/savings/goals/${goal.id}/reserve`, { amountCents: 3_000, accountId: account.id, effectiveDate: d, idempotencyKey: key() });

    const rep = (await api.call('rep1', 'GET', '/reports?period=custom&from=2026-09-01&to=2026-09-30')).body;
    expect(rep.incomeCents).toBe(100_000);
    expect(rep.expenseCents).toBe(20_000);
    expect(rep.debtPaymentsCents).toBe(7_000);
    expect(rep.transfersCents).toBe(5_000);
    expect(rep.savingsReservedNetCents).toBe(3_000);
    expect(rep.expensesByCategory).toEqual([{ categoryId: expenseCat.id, name: 'Alimentación', color: expect.any(String), amountCents: 20_000 }]);
    expect(rep.expenseSeries).toEqual([{ bucket: d, amountCents: 20_000 }]);
    expect(rep.debts[0]).toMatchObject({ outstandingCents: 43_000, paidInPeriodCents: 7_000 });
    expect((await api.call('rep1', 'GET', '/reports?period=custom&from=2026-09-30&to=2026-09-01')).status).toBe(400);
  });

  it('CSV neutraliza fórmulas y JSON no contiene credenciales', async () => {
    const { account, expenseCat } = await setupUser(api, 'exp1');
    await api.call('exp1', 'POST', '/transactions', {
      kind: 'expense', amountCents: 123_456, categoryId: expenseCat.id, accountId: account.id, note: '=HYPERLINK("http://x")', idempotencyKey: key(),
    });
    await api.call('exp1', 'POST', '/transactions', {
      kind: 'expense', amountCents: 1, categoryId: expenseCat.id, accountId: account.id, note: '@SUM(1,2)', idempotencyKey: key(),
    });
    const csv = await api.call('exp1', 'GET', '/export/csv');
    expect(csv.status).toBe(200);
    expect(csv.headers.get('content-type')).toContain('text/csv');
    expect(csv.headers.get('content-disposition')).toContain('attachment');
    expect(csv.text.charCodeAt(0)).toBe(0xfeff);
    expect(csv.text).toContain('fecha,tipo,importe_mxn');
    expect(csv.text).toContain('1234.56');
    expect(csv.text).toContain(`"'=HYPERLINK(""http://x"")"`);
    expect(csv.text).toContain(`"'@SUM(1,2)"`);
    expect(csv.text).not.toMatch(/(^|,)=HYPERLINK/m);

    const json = await api.call('exp1', 'GET', '/export/json');
    expect(json.status).toBe(200);
    expect(json.body.formatVersion).toBe('1.0');
    expect(json.body.ledgerEvents).toHaveLength(2);
    expect(json.body.accounts).toHaveLength(1);
    expect(json.text).not.toMatch(/ownerId|password|token|secret|mongodb(\+srv)?:\/\//i);
  });
});

describe('robustez de entrada', () => {
  it('rechaza JSON inválido, tipo de contenido incorrecto y cuerpos enormes', async () => {
    await setupUser(api, 'robust1');
    const { handleApi } = await import('../../server/app.js');
    const bad = await handleApi(new Request('http://localhost/api/accounts', {
      method: 'POST', headers: { authorization: 'Bearer test-user-robust1', 'content-type': 'application/json' }, body: '{nope',
    }));
    expect(bad.status).toBe(400);
    const wrongType = await handleApi(new Request('http://localhost/api/accounts', {
      method: 'POST', headers: { authorization: 'Bearer test-user-robust1', 'content-type': 'text/plain' }, body: '{}',
    }));
    expect(wrongType.status).toBe(400);
    const big = await handleApi(new Request('http://localhost/api/accounts', {
      method: 'POST', headers: { authorization: 'Bearer test-user-robust1', 'content-type': 'application/json' }, body: JSON.stringify({ name: 'x'.repeat(40_000) }),
    }));
    expect(big.status).toBe(413);
    // Operadores MongoDB en lugar de IDs.
    const inj = await api.call('robust1', 'POST', '/transactions', {
      kind: 'expense', amountCents: 1, categoryId: { $ne: null }, accountId: { $gt: '' }, idempotencyKey: key(),
    });
    expect(inj.status).toBe(400);
    expect((await api.call('robust1', 'PATCH', '/accounts/../../x', { name: 'a' })).status).toBe(404);
  });
});
