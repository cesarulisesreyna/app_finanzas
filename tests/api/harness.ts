import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { MongoClient, type Db } from 'mongodb';
import { setDbForTests } from '../../server/db.js';
import { setTokenVerifierForTests } from '../../server/auth.js';
import { ensureIndexes } from '../../server/indexes.js';
import { handleApi } from '../../server/app.js';

/**
 * Arnés de pruebas de API: MongoDB real en memoria (replica set de 1 nodo,
 * para soportar transacciones) y un verificador de tokens de prueba que
 * sustituye a Clerk: "test-user-<userId>" → ownerId "<userId>".
 */
export interface TestApi {
  call<T = any>(user: string | null, method: string, path: string, body?: unknown, headers?: Record<string, string>): Promise<{ status: number; body: T; headers: Headers; text: string }>;
  stop(): Promise<void>;
  client: MongoClient;
  db: Db;
}

export async function startTestApi(): Promise<TestApi> {
  const replSet = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' } });
  const client = await MongoClient.connect(replSet.getUri());
  const db = client.db(`test_${Math.random().toString(36).slice(2, 8)}`);
  setDbForTests({ client, db });
  await ensureIndexes(db);
  setTokenVerifierForTests(async (token) => (token.startsWith('test-user-') ? token.slice(10) : null));

  return {
    client,
    db,
    async call(user, method, path, body, headers = {}) {
      const h: Record<string, string> = { ...headers };
      if (user) h.authorization = `Bearer test-user-${user}`;
      if (body !== undefined) h['content-type'] = 'application/json';
      const res = await handleApi(
        new Request(`http://localhost:5173/api${path}`, {
          method,
          headers: h,
          body: body !== undefined ? JSON.stringify(body) : undefined,
        }),
      );
      const text = new TextDecoder('utf-8', { ignoreBOM: true }).decode(await res.arrayBuffer());
      let parsed: any = null;
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = null;
      }
      return { status: res.status, body: parsed, headers: res.headers, text };
    },
    async stop() {
      setDbForTests(null);
      setTokenVerifierForTests(null);
      await client.close();
      await replSet.stop();
    },
  };
}

let seq = 0;
export const key = () => `k${Date.now().toString(36)}${(seq++).toString(36)}xxxxxx`;

export const SETUP = {
  displayName: 'Usuario Prueba',
  timeZone: 'America/Monterrey',
  payFrequency: 'semimonthly',
  payDays: [15, 30],
  payAnchorDate: '2026-09-15',
  savingsTargetPercent: 10,
  initialAccount: { name: 'Nómina', type: 'payroll', openingBalanceCents: 1_000_000 },
};

/** Crea perfil y devuelve cuenta principal y categorías. */
export async function setupUser(api: TestApi, user: string) {
  const res = await api.call(user, 'PUT', '/profile', SETUP);
  if (res.status !== 201) throw new Error(`setup falló: ${res.status} ${res.text}`);
  const accounts = (await api.call(user, 'GET', '/accounts')).body.items;
  const categories = (await api.call(user, 'GET', '/categories')).body.items as { id: string; type: string; name: string }[];
  const expenseCat = categories.find((c) => c.type === 'expense' && c.name === 'Alimentación')!;
  const incomeCat = categories.find((c) => c.type === 'income' && c.name === 'Sueldo')!;
  const servicesCat = categories.find((c) => c.type === 'expense' && c.name === 'Servicios')!;
  return { account: accounts[0] as { id: string; balanceCents: number }, expenseCat, incomeCat, servicesCat, categories };
}
