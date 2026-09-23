import type { Collections } from '../db.js';
import { isDuplicateKeyError } from '../db.js';
import type { ProfileDoc } from '../models.js';
import { buildEvent } from './ledger.js';
import { addDays, compareYMD } from '../../shared/dates.js';
import { nextOccurrenceOnOrAfter, occurrencesBetween } from '../../shared/recurrence.js';
import { payScheduleToRecurrence } from '../../shared/periods.js';

/** Máximo de cobros que se ponen al corriente de una vez (≈ 1 año semanal). */
const MAX_CATCH_UP = 60;

export const AUTO_SALARY_KEY_PREFIX = 'autosalary-';

/**
 * Sueldo automático: cada día de cobro posterior a `autoSalarySince` crea
 * UN ingreso «Sueldo» en la cuenta predeterminada, con fecha del cobro.
 *
 * - Idempotente: la clave `autosalary-<fecha>` es única por usuario (índice
 *   único), así que peticiones simultáneas nunca duplican el ingreso.
 * - Si el usuario anula ese ingreso (no le pagaron), la clave sigue ocupada
 *   por el evento anulado y NO se vuelve a crear.
 * - Si el usuario ya registró manualmente un sueldo en ese periodo, se respeta.
 * - Se ejecuta de forma perezosa al consultar datos (no requiere cron).
 */
export async function syncAutoSalary(c: Collections, ownerId: string, profile: ProfileDoc, today: string): Promise<number> {
  if (!profile.autoSalary || !profile.payAmountCents || !profile.autoSalarySince) return 0;
  const schedule = payScheduleToRecurrence(profile);
  const from = addDays(profile.autoSalarySince, 1); // estrictamente después de la fecha de alta
  if (compareYMD(from, today) > 0) return 0;
  const dates = occurrencesBetween(schedule, from, today).slice(-MAX_CATCH_UP);
  if (dates.length === 0) return 0;

  const keys = dates.map((d) => `${AUTO_SALARY_KEY_PREFIX}${d}`);
  const existing = await c.ledger.find({ ownerId, idempotencyKey: { $in: keys } }, { projection: { idempotencyKey: 1 } }).toArray();
  const done = new Set(existing.map((e) => e.idempotencyKey));
  const pending = dates.filter((d) => !done.has(`${AUTO_SALARY_KEY_PREFIX}${d}`));
  if (pending.length === 0) return 0;

  const [category, account] = await Promise.all([
    c.categories.findOne({ ownerId, type: 'income', nameKey: 'sueldo' }),
    c.accounts.findOne({ ownerId, isDefault: true, archivedAt: null }),
  ]);
  if (!category || !account) return 0;

  let created = 0;
  for (const date of pending) {
    // ¿Ya registró el usuario un sueldo manual en este periodo de cobro?
    const periodEnd = addDays(nextOccurrenceOnOrAfter(schedule, addDays(date, 1)) ?? addDays(date, 31), -1);
    const manual = await c.ledger.findOne({
      ownerId,
      status: 'active',
      kind: 'income',
      categoryId: category._id,
      effectiveDate: { $gte: date, $lte: periodEnd },
      idempotencyKey: { $not: /^autosalary-/ },
    });
    if (manual) continue;
    const doc = buildEvent(ownerId, {
      kind: 'income',
      amountCents: profile.payAmountCents,
      effectiveDate: date,
      accountId: account._id,
      categoryId: category._id,
      note: 'Sueldo (automático)',
      idempotencyKey: `${AUTO_SALARY_KEY_PREFIX}${date}`,
    });
    try {
      await c.ledger.insertOne(doc);
      created += 1;
    } catch (err) {
      if (!isDuplicateKeyError(err)) throw err; // otra petición lo creó al mismo tiempo
    }
  }
  return created;
}
