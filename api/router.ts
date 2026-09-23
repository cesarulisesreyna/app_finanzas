import { handleApi } from '../server/app.js';
import { createNodeHandler } from '../server/http/node-adapter.js';

/**
 * Vercel Function única para toda la API. `vercel.json` reescribe
 * /api/<ruta> → /api/router?__path=<ruta>, conservando el contrato público
 * (/api/accounts, /api/debts/:id/payments, …) sin superar el límite de
 * funciones del plan gratuito.
 */
export default createNodeHandler(handleApi);
