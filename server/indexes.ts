import type { Db } from 'mongodb';
import { collections } from './db.js';

/**
 * Crea colecciones e índices de forma idempotente (`npm run db:indexes`).
 * No se ejecuta en cada petición.
 */
export async function ensureIndexes(db: Db): Promise<string[]> {
  const existing = new Set((await db.listCollections({}, { nameOnly: true }).toArray()).map((c) => c.name));
  for (const name of [
    'profiles',
    'accounts',
    'categories',
    'ledger_events',
    'debts',
    'recurring_rules',
    'recurring_exceptions',
    'savings_goals',
  ]) {
    // Las transacciones no pueden crear colecciones implícitamente: se crean aquí.
    if (!existing.has(name)) await db.createCollection(name);
  }

  const c = collections(db);
  const created: string[] = [];
  const add = async (p: Promise<string>) => created.push(await p);

  await add(c.profiles.createIndex({ ownerId: 1 }, { unique: true, name: 'owner_unique' }));

  await add(c.accounts.createIndex({ ownerId: 1, archivedAt: 1, name: 1 }, { name: 'owner_accounts' }));

  await add(c.categories.createIndex({ ownerId: 1, type: 1, archivedAt: 1 }, { name: 'owner_categories' }));
  await add(
    c.categories.createIndex({ ownerId: 1, type: 1, nameKey: 1 }, { unique: true, name: 'owner_category_name_unique' }),
  );

  // Historial paginado por usuario/fecha.
  await add(c.ledger.createIndex({ ownerId: 1, effectiveDate: -1, _id: -1 }, { name: 'owner_history' }));
  // Idempotencia: la misma clave de acción no puede insertar dos eventos.
  await add(
    c.ledger.createIndex(
      { ownerId: 1, idempotencyKey: 1 },
      { unique: true, name: 'owner_idempotency_unique', partialFilterExpression: { idempotencyKey: { $type: 'string' } } },
    ),
  );
  // Una ocurrencia recurrente solo puede tener UN pago activo. Al anular el
  // evento (status: 'voided') sale del índice parcial y puede volver a pagarse.
  await add(
    c.ledger.createIndex(
      { ownerId: 1, recurringOccurrenceKey: 1 },
      {
        unique: true,
        name: 'owner_occurrence_active_unique',
        partialFilterExpression: { status: 'active', recurringOccurrenceKey: { $type: 'string' } },
      },
    ),
  );
  await add(c.ledger.createIndex({ ownerId: 1, debtId: 1, status: 1 }, { name: 'owner_debt_events' }));
  await add(c.ledger.createIndex({ ownerId: 1, savingsGoalId: 1, status: 1 }, { name: 'owner_goal_events' }));
  await add(
    c.ledger.createIndex({ ownerId: 1, recurringRuleId: 1, recurringDueDate: 1 }, { name: 'owner_recurring_events' }),
  );
  await add(c.ledger.createIndex({ ownerId: 1, status: 1, kind: 1, effectiveDate: 1 }, { name: 'owner_kind_date' }));

  await add(c.debts.createIndex({ ownerId: 1, archivedAt: 1 }, { name: 'owner_debts' }));
  await add(c.recurringRules.createIndex({ ownerId: 1, archivedAt: 1 }, { name: 'owner_rules' }));
  await add(c.recurringRules.createIndex({ ownerId: 1, debtId: 1 }, { name: 'owner_rules_debt' }));
  await add(
    c.recurringExceptions.createIndex(
      { ownerId: 1, ruleId: 1, dueDate: 1 },
      { unique: true, name: 'owner_rule_due_unique' },
    ),
  );
  await add(c.savingsGoals.createIndex({ ownerId: 1, archivedAt: 1 }, { name: 'owner_goals' }));

  return created;
}
