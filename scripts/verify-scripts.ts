/** Verificación local: ejecuta db:indexes y db:seed-demo contra un MongoDB en memoria. */
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { execSync } from 'node:child_process';

const rs = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' } });
const env = { ...process.env, MONGODB_URI: rs.getUri(), MONGODB_DB_NAME: 'verify_scripts' };
try {
  execSync('npx tsx scripts/create-indexes.ts', { stdio: 'inherit', env });
  execSync('npx tsx scripts/seed-demo.ts user_demo123', { stdio: 'inherit', env });
  execSync('npx tsx scripts/seed-demo.ts user_demo123', { stdio: 'inherit', env }); // idempotente
} finally {
  await rs.stop();
}
