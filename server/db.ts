import { MongoClient, type ClientSession, type Db, type Collection } from 'mongodb';
import { optionalEnv, requireEnv } from './env.js';
import type {
  AccountDoc,
  CategoryDoc,
  DebtDoc,
  LedgerEventDoc,
  ProfileDoc,
  RecurringExceptionDoc,
  RecurringRuleDoc,
  SavingsGoalDoc,
} from './models.js';

/**
 * Cliente MongoDB cacheado a nivel de módulo: se reutiliza entre invocaciones
 * de la misma instancia de función (no se abre una conexión por consulta).
 */
let clientPromise: Promise<MongoClient> | null = null;
let overrideDb: { client: MongoClient; db: Db } | null = null;

function createClient(): Promise<MongoClient> {
  const uri = requireEnv('MONGODB_URI');
  const client = new MongoClient(uri, {
    maxPoolSize: 10,
    minPoolSize: 0,
    maxIdleTimeMS: 60_000,
    serverSelectionTimeoutMS: 8_000,
    appName: 'mis-finanzas',
    retryWrites: true,
  });
  return client.connect().catch((err: unknown) => {
    clientPromise = null; // permitir reintento en la siguiente petición
    throw err;
  });
}

export async function getClient(): Promise<MongoClient> {
  if (overrideDb) return overrideDb.client;
  clientPromise ??= createClient();
  return clientPromise;
}

export async function getDb(): Promise<Db> {
  if (overrideDb) return overrideDb.db;
  const client = await getClient();
  return client.db(optionalEnv('MONGODB_DB_NAME') ?? 'mis_finanzas');
}

/** Solo para pruebas: inyecta un cliente/base (p. ej. mongodb-memory-server). */
export function setDbForTests(value: { client: MongoClient; db: Db } | null): void {
  overrideDb = value;
}

export interface Collections {
  profiles: Collection<ProfileDoc>;
  accounts: Collection<AccountDoc>;
  categories: Collection<CategoryDoc>;
  ledger: Collection<LedgerEventDoc>;
  debts: Collection<DebtDoc>;
  recurringRules: Collection<RecurringRuleDoc>;
  recurringExceptions: Collection<RecurringExceptionDoc>;
  savingsGoals: Collection<SavingsGoalDoc>;
}

export function collections(db: Db): Collections {
  return {
    profiles: db.collection<ProfileDoc>('profiles'),
    accounts: db.collection<AccountDoc>('accounts'),
    categories: db.collection<CategoryDoc>('categories'),
    ledger: db.collection<LedgerEventDoc>('ledger_events'),
    debts: db.collection<DebtDoc>('debts'),
    recurringRules: db.collection<RecurringRuleDoc>('recurring_rules'),
    recurringExceptions: db.collection<RecurringExceptionDoc>('recurring_exceptions'),
    savingsGoals: db.collection<SavingsGoalDoc>('savings_goals'),
  };
}

/**
 * Ejecuta `fn` dentro de una transacción MongoDB (requiere replica set: Atlas
 * lo es en todos sus niveles). `withTransaction` reintenta automáticamente
 * los errores transitorios, incluidos los conflictos de escritura.
 */
export async function withTransaction<T>(fn: (session: ClientSession) => Promise<T>): Promise<T> {
  const client = await getClient();
  const session = client.startSession();
  try {
    let result: T | undefined;
    await session.withTransaction(
      async (s) => {
        result = await fn(s);
      },
      { readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' }, readPreference: 'primary' },
    );
    return result as T;
  } finally {
    await session.endSession();
  }
}

export function isDuplicateKeyError(err: unknown): err is { code: number; keyPattern?: Record<string, unknown>; message: string } {
  return typeof err === 'object' && err !== null && (err as { code?: unknown }).code === 11000;
}
