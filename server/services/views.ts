import type { Collections } from '../db.js';
import type { AccountDoc, DebtDoc, SavingsGoalDoc } from '../models.js';
import { idStr, iso } from '../repositories/common.js';
import { accountDeltas, debtPaidTotals, reservations, type ReservationRow } from './balances.js';
import { nextDueDates } from './due-dates.js';
import type { AccountDTO, DebtDTO, SavingsGoalDTO } from '../../shared/domain.js';
import { addCents, percentOf } from '../../shared/money.js';

/** Vistas de lectura: combinan documentos con valores derivados del libro mayor. */

export async function listAccountViews(
  c: Collections,
  ownerId: string,
  opts: { includeArchived?: boolean; reservationRows?: ReservationRow[] } = {},
): Promise<AccountDTO[]> {
  const filter: Record<string, unknown> = { ownerId };
  if (!opts.includeArchived) filter.archivedAt = null;
  const accounts = await c.accounts.find(filter).sort({ isDefault: -1, createdAt: 1 }).limit(200).toArray();
  const [deltas, rows] = await Promise.all([
    accountDeltas(c, ownerId),
    opts.reservationRows ? Promise.resolve(opts.reservationRows) : reservations(c, ownerId),
  ]);
  const reservedByAccount = new Map<string, number>();
  for (const r of rows) reservedByAccount.set(r.accountId, (reservedByAccount.get(r.accountId) ?? 0) + r.reservedCents);
  return accounts.map((a) => toAccountDTO(a, deltas.get(a._id.toHexString()) ?? 0, reservedByAccount.get(a._id.toHexString()) ?? 0));
}

export function toAccountDTO(a: AccountDoc, delta: number, reserved: number): AccountDTO {
  return {
    id: a._id.toHexString(),
    name: a.name,
    type: a.type,
    openingBalanceCents: a.openingBalanceCents,
    balanceCents: addCents(a.openingBalanceCents, delta),
    reservedCents: reserved,
    isDefault: a.isDefault,
    archivedAt: iso(a.archivedAt),
  };
}

export async function listDebtViews(
  c: Collections,
  ownerId: string,
  today: string,
  opts: { includeArchived?: boolean; ids?: DebtDoc['_id'][] } = {},
): Promise<DebtDTO[]> {
  const filter: Record<string, unknown> = { ownerId };
  if (opts.ids) filter._id = { $in: opts.ids };
  else if (!opts.includeArchived) filter.archivedAt = null;
  const debts = await c.debts.find(filter).sort({ createdAt: 1 }).limit(200).toArray();
  if (debts.length === 0) return [];
  const paid = await debtPaidTotals(c, ownerId, { debtIds: debts.map((d) => d._id) });
  const rules = await c.recurringRules
    .find({ ownerId, debtId: { $in: debts.map((d) => d._id) }, archivedAt: null })
    .toArray();
  const nextByRule = await nextDueDates(c, ownerId, rules, today);
  return debts.map((d) => {
    const ruleDates = rules
      .filter((r) => r.debtId?.equals(d._id))
      .map((r) => nextByRule.get(r._id.toHexString()))
      .filter((x): x is string => !!x)
      .sort();
    return toDebtDTO(d, paid.get(d._id.toHexString()) ?? 0, ruleDates[0] ?? null);
  });
}

export function toDebtDTO(d: DebtDoc, paidCents: number, ruleNextDue: string | null): DebtDTO {
  const outstanding = Math.max(0, d.openingOutstandingCents - paidCents);
  const settled = outstanding === 0;
  // Porcentaje liquidado respecto del importe original (incluye lo pagado antes del alta).
  const paidOverall = d.originalAmountCents - outstanding;
  return {
    id: d._id.toHexString(),
    name: d.name,
    creditor: d.creditor,
    originalAmountCents: d.originalAmountCents,
    openingOutstandingCents: d.openingOutstandingCents,
    paidCents,
    outstandingCents: outstanding,
    percentPaid: percentOf(paidOverall, d.originalAmountCents),
    isSettled: settled,
    startDate: d.startDate,
    dueDate: d.dueDate,
    expectedPaymentCents: d.expectedPaymentCents,
    frequency: d.frequency,
    interestNote: d.interestNote,
    notes: d.notes,
    nextDueDate: settled ? null : (ruleNextDue ?? d.dueDate),
    archivedAt: iso(d.archivedAt),
    createdAt: d.createdAt.toISOString(),
  };
}

export async function listGoalViews(
  c: Collections,
  ownerId: string,
  opts: { includeArchived?: boolean; reservationRows?: ReservationRow[] } = {},
): Promise<SavingsGoalDTO[]> {
  const filter: Record<string, unknown> = { ownerId };
  if (!opts.includeArchived) filter.archivedAt = null;
  const goals = await c.savingsGoals.find(filter).sort({ createdAt: 1 }).limit(200).toArray();
  const rows = opts.reservationRows ?? (await reservations(c, ownerId));
  return goals.map((g) => toGoalDTO(g, rows.filter((r) => r.goalId === g._id.toHexString())));
}

export function toGoalDTO(g: SavingsGoalDoc, rows: ReservationRow[]): SavingsGoalDTO {
  const reserved = rows.reduce((s, r) => s + r.reservedCents, 0);
  return {
    id: g._id.toHexString(),
    name: g.name,
    targetCents: g.targetCents,
    targetDate: g.targetDate,
    accountId: idStr(g.accountId),
    reservedCents: reserved,
    remainingCents: Math.max(0, g.targetCents - reserved),
    percent: percentOf(reserved, g.targetCents),
    reservedByAccount: rows.filter((r) => r.reservedCents !== 0).map((r) => ({ accountId: r.accountId, reservedCents: r.reservedCents })),
    archivedAt: iso(g.archivedAt),
  };
}
