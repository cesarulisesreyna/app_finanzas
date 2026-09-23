import { createRouter } from './http/router.js';
import { profileRoutes } from './routes/profile.js';
import { accountRoutes, categoryRoutes } from './routes/accounts.js';
import { transactionRoutes } from './routes/transactions.js';
import { debtRoutes } from './routes/debts.js';
import { recurringRoutes } from './routes/recurring.js';
import { savingsRoutes } from './routes/savings.js';
import { summaryRoutes } from './routes/summary.js';

/** Punto único de entrada de la API: Request web → Response web. */
export const handleApi = createRouter([
  ...summaryRoutes,
  ...profileRoutes,
  ...accountRoutes,
  ...categoryRoutes,
  ...transactionRoutes,
  ...debtRoutes,
  ...recurringRoutes,
  ...savingsRoutes,
]);
