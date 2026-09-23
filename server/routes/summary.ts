import type { Route } from '../http/router.js';
import { fileResponse } from '../http/router.js';
import { badRequest } from '../http/errors.js';
import { buildDashboard } from '../services/dashboard.js';
import { buildReport } from '../services/reports.js';
import { buildCsvExport, buildJsonBackup } from '../services/export.js';
import { parseTransactionsQuery } from '../validation/transactions-query.js';
import { ownerContext, periodFromQuery } from './helpers.js';
import { isValidYMD } from '../../shared/dates.js';

export const summaryRoutes: Route[] = [
  {
    method: 'GET',
    pattern: '/health',
    auth: false,
    // Estado no sensible: no se divulga infraestructura ni se toca la base de datos.
    async handler() {
      return { data: { status: 'ok', service: 'mis-finanzas' } };
    },
  },
  {
    method: 'GET',
    pattern: '/dashboard',
    auth: true,
    async handler({ ownerId, query }) {
      const { c, profile, today } = await ownerContext(ownerId);
      const period = periodFromQuery(query, profile, today);
      const horizon = query.get('horizonTo') ?? undefined;
      if (horizon !== undefined && (!isValidYMD(horizon) || horizon < today)) throw badRequest('Horizonte inválido');
      return { data: await buildDashboard(c, ownerId, profile, today, period, horizon) };
    },
  },
  {
    method: 'GET',
    pattern: '/reports',
    auth: true,
    async handler({ ownerId, query }) {
      const { c, profile, today } = await ownerContext(ownerId);
      const period = periodFromQuery(query, profile, today);
      return { data: await buildReport(c, ownerId, period, today) };
    },
  },
  {
    method: 'GET',
    pattern: '/export/csv',
    auth: true,
    async handler({ ownerId, query }) {
      const q = parseTransactionsQuery(query);
      const { c, today } = await ownerContext(ownerId);
      const csv = await buildCsvExport(c, ownerId, q);
      return fileResponse(csv, 'text/csv; charset=utf-8', `movimientos-${today}.csv`);
    },
  },
  {
    method: 'GET',
    pattern: '/export/json',
    auth: true,
    async handler({ ownerId }) {
      const { c, today } = await ownerContext(ownerId);
      const backup = await buildJsonBackup(c, ownerId);
      return fileResponse(JSON.stringify(backup, null, 2), 'application/json; charset=utf-8', `respaldo-mis-finanzas-${today}.json`);
    },
  },
];
