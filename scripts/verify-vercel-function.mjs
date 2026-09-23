// Verificación local: carga la función COMPILADA por `vercel build` y le envía
// peticiones HTTP reales como lo haría Vercel tras la reescritura de vercel.json.
import http from 'node:http';
import { pathToFileURL } from 'node:url';
import path from 'node:path';

const entry = path.resolve('.vercel/output/functions/api/router.func/api/router.js');
const mod = await import(pathToFileURL(entry).href);
const handler = mod.default?.default ?? mod.default;
const server = http.createServer((req, res) => handler(req, res));
await new Promise((r) => server.listen(0, r));
const base = `http://localhost:${server.address().port}`;

const checks = [
  ['GET', '/api/router?__path=health&path=health', undefined, 200],
  ['GET', '/api/router?__path=transactions&path=transactions&limit=5', undefined, 401],
  ['POST', '/api/router?__path=transactions&path=transactions', '{"kind":"expense"}', 401],
  ['GET', '/api/router?__path=no-existe&path=no-existe', undefined, 404],
];
let ok = true;
for (const [method, url, body, expected] of checks) {
  const res = await fetch(base + url, { method, body, headers: body ? { 'content-type': 'application/json' } : {} });
  const text = await res.text();
  const pass = res.status === expected;
  ok &&= pass;
  console.log(`${pass ? 'OK ' : 'ERR'} ${method} ${url} → ${res.status} ${text.slice(0, 80)}`);
}
server.close();
process.exit(ok ? 0 : 1);
