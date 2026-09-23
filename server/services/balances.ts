import type { ClientSession, Document, ObjectId } from 'mongodb';
import type { Collections } from '../db.js';
import { addCents } from '../../shared/money.js';

/**
 * Saldos DERIVADOS del libro mayor (eventos activos). No existe un campo de
 * saldo actual editable: saldo = saldo inicial + efecto neto de los eventos.
 */

const MONEY_KINDS = ['income', 'expense', 'transfer', 'debt_payment'];

/** Efecto neto por cuenta (sin saldo inicial). */
export async function accountDeltas(
  c: Collections,
  ownerId: string,
  opts: { accountIds?: ObjectId[]; session?: ClientSession } = {},
): Promise<Map<string, number>> {
  const match: Document = { ownerId, status: 'active', kind: { $in: MONEY_KINDS } };
  if (opts.accountIds) {
    match.$or = [
      { accountId: { $in: opts.accountIds } },
      { fromAccountId: { $in: opts.accountIds } },
      { toAccountId: { $in: opts.accountIds } },
    ];
  }
  const rows = await c.ledger
    .aggregate<{ _id: ObjectId; delta: number }>(
      [
        { $match: match },
        {
          $project: {
            entries: {
              $switch: {
                branches: [
                  { case: { $eq: ['$kind', 'income'] }, then: [{ a: '$accountId', d: '$amountCents' }] },
                  {
                    case: { $in: ['$kind', ['expense', 'debt_payment']] },
                    then: [{ a: '$accountId', d: { $multiply: ['$amountCents', -1] } }],
                  },
                  {
                    case: { $eq: ['$kind', 'transfer'] },
                    then: [
                      { a: '$fromAccountId', d: { $multiply: ['$amountCents', -1] } },
                      { a: '$toAccountId', d: '$amountCents' },
                    ],
                  },
                ],
                default: [],
              },
            },
          },
        },
        { $unwind: '$entries' },
        { $group: { _id: '$entries.a', delta: { $sum: '$entries.d' } } },
      ],
      { session: opts.session },
    )
    .toArray();
  const map = new Map<string, number>();
  for (const r of rows) if (r._id) map.set(r._id.toHexString(), r.delta);
  return map;
}

export async function accountBalance(
  c: Collections,
  ownerId: string,
  account: { _id: ObjectId; openingBalanceCents: number },
  session?: ClientSession,
): Promise<number> {
  const deltas = await accountDeltas(c, ownerId, { accountIds: [account._id], session });
  return addCents(account.openingBalanceCents, deltas.get(account._id.toHexString()) ?? 0);
}

export interface ReservationRow {
  goalId: string;
  accountId: string;
  reservedCents: number;
}

/** Reservas netas (reserve − release) por meta y cuenta. No alteran el saldo real. */
export async function reservations(
  c: Collections,
  ownerId: string,
  opts: { goalId?: ObjectId; accountId?: ObjectId; session?: ClientSession } = {},
): Promise<ReservationRow[]> {
  const match: Document = { ownerId, status: 'active', kind: { $in: ['savings_reserve', 'savings_release'] } };
  if (opts.goalId) match.savingsGoalId = opts.goalId;
  if (opts.accountId) match.accountId = opts.accountId;
  const rows = await c.ledger
    .aggregate<{ _id: { g: ObjectId; a: ObjectId }; net: number }>(
      [
        { $match: match },
        {
          $group: {
            _id: { g: '$savingsGoalId', a: '$accountId' },
            net: {
              $sum: {
                $cond: [{ $eq: ['$kind', 'savings_reserve'] }, '$amountCents', { $multiply: ['$amountCents', -1] }],
              },
            },
          },
        },
      ],
      { session: opts.session },
    )
    .toArray();
  return rows
    .filter((r) => r._id.g && r._id.a)
    .map((r) => ({ goalId: r._id.g.toHexString(), accountId: r._id.a.toHexString(), reservedCents: r.net }));
}

/** Total abonado (eventos activos) por deuda. */
export async function debtPaidTotals(
  c: Collections,
  ownerId: string,
  opts: { debtIds?: ObjectId[]; session?: ClientSession } = {},
): Promise<Map<string, number>> {
  const match: Document = { ownerId, status: 'active', kind: 'debt_payment' };
  if (opts.debtIds) match.debtId = { $in: opts.debtIds };
  const rows = await c.ledger
    .aggregate<{ _id: ObjectId; paid: number }>(
      [{ $match: match }, { $group: { _id: '$debtId', paid: { $sum: '$amountCents' } } }],
      { session: opts.session },
    )
    .toArray();
  const map = new Map<string, number>();
  for (const r of rows) if (r._id) map.set(r._id.toHexString(), r.paid);
  return map;
}

export interface PeriodTotals {
  income: number;
  expense: number;
  debt_payment: number;
  transfer: number;
  savings_reserve: number;
  savings_release: number;
}

/** Totales por tipo en un rango de fechas (inclusive). Cada tipo se reporta por separado. */
export async function periodTotals(c: Collections, ownerId: string, from: string, to: string): Promise<PeriodTotals> {
  const rows = await c.ledger
    .aggregate<{ _id: keyof PeriodTotals; total: number }>([
      { $match: { ownerId, status: 'active', effectiveDate: { $gte: from, $lte: to } } },
      { $group: { _id: '$kind', total: { $sum: '$amountCents' } } },
    ])
    .toArray();
  const totals: PeriodTotals = {
    income: 0,
    expense: 0,
    debt_payment: 0,
    transfer: 0,
    savings_reserve: 0,
    savings_release: 0,
  };
  for (const r of rows) totals[r._id] = r.total;
  return totals;
}
