/**
 * Verifica contra el MongoDB configurado en .env.local (p. ej. Atlas) los
 * flujos críticos: transacciones, idempotencia y concurrencia. Usa un
 * usuario temporal y al final BORRA todos sus documentos.
 * Uso: npm run verify:atlas
 */
import { loadEnvLocal } from './env.js';
import { setTokenVerifierForTests } from '../server/auth.js';
import { handleApi } from '../server/app.js';
import { collections, getClient, getDb } from '../server/db.js';
import { todayInTimeZone } from '../shared/dates.js';

loadEnvLocal();
const owner = `verif_${Date.now()}`;
setTokenVerifierForTests(async () => owner);

async function call(method: string, path: string, body?: unknown): Promise<{ status: number; data: any }> {
  const res = await handleApi(
    new Request(`http://localhost/api${path}`, {
      method,
      headers: { authorization: 'Bearer verify-atlas-script', 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
  );
  return { status: res.status, data: await res.json() };
}

let failures = 0;
const check = (name: string, ok: boolean, detail = '') => {
  if (!ok) failures += 1;
  console.log(`${ok ? 'OK ' : 'ERR'} ${name}${detail ? ` (${detail})` : ''}`);
};
let seq = 0;
const key = () => `verif${Date.now()}${seq++}xxxx`;

try {
  const t0 = Date.now();
  const setup = await call('PUT', '/profile', {
    displayName: 'Verificación', timeZone: 'America/Monterrey', payFrequency: 'semimonthly', payDays: [15, 30],
    payAnchorDate: '2026-09-15', savingsTargetPercent: 10,
    initialAccount: { name: 'Principal', type: 'payroll', openingBalanceCents: 1_000_000 },
  });
  check('configuración inicial (transacción)', setup.status === 201, `${Date.now() - t0} ms`);

  const account = (await call('GET', '/accounts')).data.items[0];
  const cats = (await call('GET', '/categories')).data.items;
  const food = cats.find((c: any) => c.type === 'expense');
  const services = cats.find((c: any) => c.name === 'Servicios');

  const body = { kind: 'expense', amountCents: 25_050, categoryId: food.id, accountId: account.id, idempotencyKey: key() };
  const t1 = Date.now();
  const [a, b] = await Promise.all([call('POST', '/transactions', body), call('POST', '/transactions', body)]);
  check('gasto con doble envío → un solo registro', [a.status, b.status].sort().join() === '200,201', `${Date.now() - t1} ms`);

  const balance = async () => (await call('GET', '/accounts')).data.items[0].balanceCents;
  check('saldo derivado', (await balance()) === 1_000_000 - 25_050);

  const debt = (await call('POST', '/debts', { name: 'Préstamo', originalAmountCents: 100_000, openingOutstandingCents: 100_000, startDate: '2026-01-01' })).data.debt;
  const pays = await Promise.all(
    Array.from({ length: 5 }, () => call('POST', `/debts/${debt.id}/payments`, { amountCents: 40_000, accountId: account.id, idempotencyKey: key() })),
  );
  const okPays = pays.filter((p) => p.status === 201).length;
  const outstanding = (await call('GET', `/debts/${debt.id}`)).data.debt.outstandingCents;
  check('5 abonos concurrentes de 40% → solo 2 aceptados', okPays === 2 && outstanding === 20_000, `aceptados=${okPays}, pendiente=${outstanding}`);

  const today = todayInTimeZone('America/Monterrey');
  const rule = (await call('POST', '/recurring', {
    name: 'Internet', expectedAmountCents: 59_900, categoryId: services.id, accountId: account.id, frequency: 'monthly', startDate: today,
  })).data.rule;
  const occ = await Promise.all(
    Array.from({ length: 3 }, () => call('POST', `/recurring/${rule.id}/pay`, { dueDate: today, idempotencyKey: key() })),
  );
  check('pagar 3 veces la misma ocurrencia → un cargo', occ.filter((o) => o.status === 201).length === 1);

  const goal = (await call('POST', '/savings/goals', { name: 'Meta', targetCents: 5_000_000 })).data.goal;
  const before = (await call('GET', '/dashboard')).data;
  const res = await call('POST', `/savings/goals/${goal.id}/reserve`, { amountCents: 100_000, accountId: account.id, idempotencyKey: key() });
  const after = (await call('GET', '/dashboard')).data;
  check(
    'reserva: baja el disponible, no el saldo real',
    res.status === 201 && after.realBalanceCents === before.realBalanceCents && after.availableCents === before.availableCents - 100_000,
  );

  const t2 = Date.now();
  await call('GET', '/dashboard');
  check('latencia del dashboard', true, `${Date.now() - t2} ms`);
} finally {
  const c = collections(await getDb());
  const results = await Promise.all([
    c.profiles.deleteMany({ ownerId: owner }),
    c.accounts.deleteMany({ ownerId: owner }),
    c.categories.deleteMany({ ownerId: owner }),
    c.ledger.deleteMany({ ownerId: owner }),
    c.debts.deleteMany({ ownerId: owner }),
    c.recurringRules.deleteMany({ ownerId: owner }),
    c.recurringExceptions.deleteMany({ ownerId: owner }),
    c.savingsGoals.deleteMany({ ownerId: owner }),
  ]);
  console.log(`Limpieza: ${results.reduce((s, r) => s + r.deletedCount, 0)} documentos temporales borrados.`);
  await (await getClient()).close();
}
process.exit(failures ? 1 : 0);
