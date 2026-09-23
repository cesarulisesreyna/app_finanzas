/**
 * Carga datos FICTICIOS de demostración para un usuario existente.
 * Uso: npm run db:seed-demo -- <ownerId de Clerk, p. ej. user_2abc...>
 * Pasa por la misma API (validaciones, idempotencia) que usa la app.
 * Es idempotente: las claves de idempotencia son fijas por usuario.
 */
import { loadEnvLocal } from './env.js';
import { setTokenVerifierForTests } from '../server/auth.js';
import { handleApi } from '../server/app.js';
import { getClient } from '../server/db.js';
import { addDays, todayInTimeZone } from '../shared/dates.js';

loadEnvLocal();
const ownerId = process.argv[2];
if (!ownerId || !/^user_[A-Za-z0-9]+$/.test(ownerId)) {
  console.error('Indica el ID de usuario de Clerk: npm run db:seed-demo -- user_XXXX');
  process.exit(1);
}
// Uso local por consola: el script actúa en nombre de ese usuario.
setTokenVerifierForTests(async () => ownerId);

async function call<T = any>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await handleApi(
    new Request(`http://localhost/api${path}`, {
      method,
      headers: { authorization: 'Bearer local-seed-script', 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
  );
  const data = (await res.json()) as T;
  if (!res.ok) throw new Error(`${method} ${path} → ${res.status} ${JSON.stringify(data)}`);
  return data;
}

const today = todayInTimeZone();
const k = (s: string) => `demo-${ownerId.slice(-12)}-${s}`.replace(/[^A-Za-z0-9_-]/g, '');

const { profile } = await call<{ profile: unknown }>('GET', '/profile');
if (!profile) {
  await call('PUT', '/profile', {
    displayName: 'Demo',
    timeZone: 'America/Monterrey',
    payFrequency: 'semimonthly',
    payDays: [15, 30],
    payAnchorDate: '2026-01-15',
    savingsTargetPercent: 10,
    initialAccount: { name: 'Nómina (demo)', type: 'payroll', openingBalanceCents: 1_250_000 },
  });
}
const accounts = (await call<{ items: { id: string; name: string }[] }>('GET', '/accounts')).items;
let cash = accounts.find((a) => a.name === 'Efectivo (demo)');
cash ??= (await call<{ account: { id: string } }>('POST', '/accounts', { name: 'Efectivo (demo)', type: 'cash', openingBalanceCents: 80_000 })).account as never;
const main = accounts[0]!;
const cats = (await call<{ items: { id: string; name: string; type: string }[] }>('GET', '/categories')).items;
const cat = (type: string, name: string) => cats.find((c) => c.type === type && c.name === name)!.id;

const expenses: [string, number, number][] = [
  ['Alimentación', 18_550, 0],
  ['Transporte', 4_500, -1],
  ['Gasolina', 60_000, -3],
  ['Entretenimiento', 23_900, -5],
  ['Compras', 45_990, -8],
];
for (const [name, cents, offset] of expenses) {
  await call('POST', '/transactions', {
    kind: 'expense', amountCents: cents, categoryId: cat('expense', name), accountId: main.id,
    effectiveDate: addDays(today, offset), idempotencyKey: k(`exp-${name}`),
  });
}
await call('POST', '/transfers', { fromAccountId: main.id, toAccountId: cash!.id, amountCents: 50_000, idempotencyKey: k('transfer') });

const rules = (await call<{ items: { name: string }[] }>('GET', '/recurring')).items;
if (!rules.some((r) => r.name === 'Internet (demo)')) {
  await call('POST', '/recurring', {
    name: 'Internet (demo)', expectedAmountCents: 59_900, categoryId: cat('expense', 'Servicios'),
    accountId: main.id, frequency: 'monthly', startDate: addDays(today, 5),
  });
}
const debts = (await call<{ items: { name: string }[] }>('GET', '/debts')).items;
if (!debts.some((d) => d.name === 'Tarjeta (demo)')) {
  await call('POST', '/debts', {
    name: 'Tarjeta (demo)', creditor: 'Banco Ficticio', originalAmountCents: 1_200_000, openingOutstandingCents: 800_000,
    startDate: addDays(today, -60), expectedPaymentCents: 100_000, frequency: 'monthly',
    recurring: { accountId: main.id, firstDueDate: addDays(today, 10) },
  });
}
const goals = (await call<{ items: { id: string; name: string }[] }>('GET', '/savings/goals')).items;
let goal = goals.find((g) => g.name === 'Fondo de emergencia (demo)');
goal ??= (await call<{ goal: { id: string; name: string } }>('POST', '/savings/goals', { name: 'Fondo de emergencia (demo)', targetCents: 3_000_000 })).goal;
await call('POST', `/savings/goals/${goal.id}/reserve`, { amountCents: 150_000, accountId: main.id, idempotencyKey: k('reserve') });

console.log('Datos de demostración cargados para', ownerId);
await (await getClient()).close();
