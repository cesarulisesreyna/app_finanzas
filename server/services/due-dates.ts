import type { ObjectId } from 'mongodb';
import type { Collections } from '../db.js';
import type { LedgerEventDoc, RecurringRuleDoc } from '../models.js';
import { idStr } from '../repositories/common.js';
import type { OccurrenceDTO, RecurringRuleDTO } from '../../shared/domain.js';
import { addDays } from '../../shared/dates.js';
import {
  deriveOccurrenceStatus,
  occurrenceKey,
  occurrencesBetween,
  type Schedule,
} from '../../shared/recurrence.js';

/**
 * Los vencimientos se generan de forma determinista a partir de la regla; NO
 * se crean gastos por anticipado. Estado derivado:
 *  - pagado: existe un evento activo con recurringOccurrenceKey = ruleId:dueDate
 *  - omitido: existe una excepción `skipped`
 *  - vencido/pendiente: según la fecha en la zona del usuario
 */

/** Cuántos días hacia atrás se consideran vencidos no pagados en el disponible. */
export const OVERDUE_LOOKBACK_DAYS = 31;

export function scheduleOf(rule: RecurringRuleDoc): Schedule {
  return {
    frequency: rule.frequency,
    startDate: rule.startDate,
    daysOfMonth: rule.daysOfMonth,
    endDate: rule.endDate,
  };
}

export function toRuleDTO(rule: RecurringRuleDoc, nextDueDate: string | null): RecurringRuleDTO {
  return {
    id: rule._id.toHexString(),
    name: rule.name,
    expectedAmountCents: rule.expectedAmountCents,
    amountIsEstimate: rule.amountIsEstimate,
    categoryId: idStr(rule.categoryId),
    accountId: rule.accountId.toHexString(),
    frequency: rule.frequency,
    startDate: rule.startDate,
    daysOfMonth: rule.daysOfMonth,
    endDate: rule.endDate,
    debtId: idStr(rule.debtId),
    notes: rule.notes,
    archivedAt: rule.archivedAt ? rule.archivedAt.toISOString() : null,
    nextDueDate,
  };
}

export async function listOccurrences(
  c: Collections,
  ownerId: string,
  opts: { from: string; to: string; today: string; ruleIds?: ObjectId[]; includeArchived?: boolean },
): Promise<OccurrenceDTO[]> {
  const ruleFilter: Record<string, unknown> = { ownerId };
  if (opts.ruleIds) ruleFilter._id = { $in: opts.ruleIds };
  if (!opts.includeArchived && !opts.ruleIds) ruleFilter.archivedAt = null;
  const rules = await c.recurringRules.find(ruleFilter).limit(500).toArray();
  if (rules.length === 0) return [];
  const ids = rules.map((r) => r._id);

  const [paidEvents, exceptions] = await Promise.all([
    c.ledger
      .find({
        ownerId,
        status: 'active',
        recurringRuleId: { $in: ids },
        recurringDueDate: { $gte: opts.from, $lte: opts.to },
      })
      .toArray(),
    c.recurringExceptions
      .find({ ownerId, ruleId: { $in: ids }, dueDate: { $gte: opts.from, $lte: opts.to } })
      .toArray(),
  ]);
  const paidByKey = new Map<string, LedgerEventDoc>();
  for (const e of paidEvents) if (e.recurringOccurrenceKey) paidByKey.set(e.recurringOccurrenceKey, e);
  const skipped = new Set(exceptions.map((x) => occurrenceKey(x.ruleId.toHexString(), x.dueDate)));

  const out: OccurrenceDTO[] = [];
  for (const rule of rules) {
    const ruleId = rule._id.toHexString();
    const seen = new Set<string>();
    // Las reglas archivadas no generan nuevos vencimientos, pero su historial pagado se conserva.
    const dates = rule.archivedAt ? [] : occurrencesBetween(scheduleOf(rule), opts.from, opts.to);
    for (const dueDate of dates) {
      const key = occurrenceKey(ruleId, dueDate);
      seen.add(key);
      out.push(buildOccurrence(rule, dueDate, key, paidByKey.get(key) ?? null, skipped.has(key), opts.today));
    }
    // Pagos de fechas que ya no genera la regla (p. ej. se cambió la frecuencia) siguen visibles.
    for (const [key, event] of paidByKey) {
      if (event.recurringRuleId?.equals(rule._id) && !seen.has(key) && event.recurringDueDate) {
        out.push(buildOccurrence(rule, event.recurringDueDate, key, event, false, opts.today));
      }
    }
  }
  out.sort((a, b) => (a.dueDate === b.dueDate ? a.ruleName.localeCompare(b.ruleName) : a.dueDate < b.dueDate ? -1 : 1));
  return out;
}

function buildOccurrence(
  rule: RecurringRuleDoc,
  dueDate: string,
  key: string,
  paidEvent: LedgerEventDoc | null,
  isSkipped: boolean,
  today: string,
): OccurrenceDTO {
  return {
    key,
    ruleId: rule._id.toHexString(),
    ruleName: rule.name,
    dueDate,
    amountCents: rule.expectedAmountCents,
    amountIsEstimate: rule.amountIsEstimate,
    status: deriveOccurrenceStatus(dueDate, today, paidEvent !== null, isSkipped),
    accountId: rule.accountId.toHexString(),
    categoryId: idStr(rule.categoryId),
    debtId: idStr(rule.debtId),
    paymentEventId: paidEvent ? paidEvent._id.toHexString() : null,
    paidAmountCents: paidEvent ? paidEvent.amountCents : null,
  };
}

/** Próximo vencimiento no pagado ni omitido de cada regla (desde la ventana de vencidos). */
export async function nextDueDates(
  c: Collections,
  ownerId: string,
  rules: RecurringRuleDoc[],
  today: string,
): Promise<Map<string, string | null>> {
  const result = new Map<string, string | null>();
  const active = rules.filter((r) => !r.archivedAt);
  if (active.length === 0) return result;
  const occurrences = await listOccurrences(c, ownerId, {
    from: addDays(today, -OVERDUE_LOOKBACK_DAYS),
    to: addDays(today, 400),
    today,
    ruleIds: active.map((r) => r._id),
  });
  for (const rule of active) {
    const id = rule._id.toHexString();
    const next = occurrences.find((o) => o.ruleId === id && (o.status === 'pending' || o.status === 'overdue'));
    result.set(id, next?.dueDate ?? null);
  }
  return result;
}
