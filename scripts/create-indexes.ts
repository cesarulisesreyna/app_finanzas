/**
 * Crea colecciones e índices en MongoDB Atlas de forma idempotente.
 * Uso: npm run db:indexes   (lee MONGODB_URI y MONGODB_DB_NAME de .env.local)
 */
import { loadEnvLocal } from './env.js';
import { getClient, getDb } from '../server/db.js';
import { ensureIndexes } from '../server/indexes.js';

loadEnvLocal();
const db = await getDb();
const names = await ensureIndexes(db);
// Verifica que el clúster soporte transacciones (necesarias para abonos y reservas).
const client = await getClient();
const hello = await db.admin().command({ hello: 1 });
if (!hello.setName && hello.msg !== 'isdbgrid') {
  console.warn('ADVERTENCIA: el servidor no es un replica set; las transacciones no funcionarán. Usa MongoDB Atlas.');
}
console.log(`Base: ${db.databaseName}. Índices asegurados (${names.length}):`);
for (const n of names) console.log(`  - ${n}`);
await client.close();
