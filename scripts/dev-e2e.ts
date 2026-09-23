/**
 * Entorno local de pruebas E2E SIN servicios externos:
 *  - MongoDB real en memoria (replica set de 1 nodo, soporta transacciones)
 *  - Vite en modo desarrollo con autenticación FALSA (solo local)
 *
 * Uso: npm run dev:e2e   → http://localhost:5174
 * No usar para datos reales: la base se borra al detener el proceso.
 */
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { MongoClient } from 'mongodb';
import { createServer } from 'vite';
import { ensureIndexes } from '../server/indexes.js';

const replSet = await MongoMemoryReplSet.create({ replSet: { count: 1, storageEngine: 'wiredTiger' } });
const uri = replSet.getUri();
const client = await MongoClient.connect(uri);
await ensureIndexes(client.db('mis_finanzas_e2e'));
await client.close();

process.env.MONGODB_URI = uri;
process.env.MONGODB_DB_NAME = 'mis_finanzas_e2e';
process.env.E2E_FAKE_AUTH = '1';
process.env.VITE_E2E_FAKE_AUTH = '1';

const server = await createServer({ server: { port: 5174, strictPort: true }, mode: 'development' });
await server.listen();
console.log('Entorno E2E listo en http://localhost:5174 (autenticación de prueba, MongoDB en memoria)');

const stop = async () => {
  await server.close();
  await replSet.stop();
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
