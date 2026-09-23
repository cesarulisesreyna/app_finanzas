import type { Collections } from '../db.js';
import { periodTotals, reservations } from './balances.js';
import { listDebtViews } from './views.js';
import type { ReportDTO } from '../../shared/domain.js';
import { diffDays } from '../../shared/dates.js';
import type { DateRange } from '../../shared/periods.js';
import { sumCents } from '../../shared/money.js';
import type { ObjectId } from 'mongodb';

/**
 * Reportes por rango. Cada tipo de evento se agrega por separado: las
 * transferencias y reservas NO se mezclan con ingresos/gastos de consumo, y
 * los abonos a deuda no se cuentan como gasto nuevo.
 */
export async function buildReport(c: Collections, ownerId: string, period: DateRange, today: string): Promise<ReportDTO> {
  const granularity: 'day' | 'month' = diffDays(period.to, period.from) > 92 ? 'month' : 'day';
  const dateMatch = { $gte: period.from, $lte: period.to };

  const [totals, byCategory, series, reservationRows, debts, debtPaidInPeriod, categories] = await Promise.all([
    periodTotals(c, ownerId, period.from, period.to),
    c.ledger
      .aggregate<{ _id: { k: 'income' | 'expense'; c: ObjectId | null }; total: number }>([
        { $match: { ownerId, status: 'active', kind: { $in: ['income', 'expense'] }, effectiveDate: dateMatch } },
        { $group: { _id: { k: '$kind', c: '$categoryId' }, total: { $sum: '$amountCents' } } },
        { $sort: { total: -1 } },
      ])
      .toArray(),
    c.ledger
      .aggregate<{ _id: string; total: number }>([
        { $match: { ownerId, status: 'active', kind: 'expense', effectiveDate: dateMatch } },
        {
          $group: {
            _id: granularity === 'day' ? '$effectiveDate' : { $substrBytes: ['$effectiveDate', 0, 7] },
            total: { $sum: '$amountCents' },
          },
        },
        { $sort: { _id: 1 } },
      ])
      .toArray(),
    reservations(c, ownerId),
    listDebtViews(c, ownerId, today, { includeArchived: true }),
    c.ledger
      .aggregate<{ _id: ObjectId; total: number }>([
        { $match: { ownerId, status: 'active', kind: 'debt_payment', effectiveDate: dateMatch } },
        { $group: { _id: '$debtId', total: { $sum: '$amountCents' } } },
      ])
      .toArray(),
    c.categories.find({ ownerId }).toArray(),
  ]);

  const catMap = new Map(categories.map((cat) => [cat._id.toHexString(), cat]));
  const mapCat = (row: { _id: { c: ObjectId | null }; total: number }) => {
    const cat = row._id.c ? catMap.get(row._id.c.toHexString()) : undefined;
    return {
      categoryId: row._id.c ? row._id.c.toHexString() : null,
      name: cat?.name ?? 'Sin categoría',
      color: cat?.color ?? '#64748b',
      amountCents: row.total,
    };
  };
  const paidInPeriod = new Map(debtPaidInPeriod.map((r) => [r._id?.toHexString() ?? '', r.total]));

  return {
    period,
    incomeCents: totals.income,
    expenseCents: totals.expense,
    debtPaymentsCents: totals.debt_payment,
    transfersCents: totals.transfer,
    savingsReservedNetCents: totals.savings_reserve - totals.savings_release,
    reservedSavingsTotalCents: sumCents(reservationRows.map((r) => r.reservedCents)),
    expensesByCategory: byCategory.filter((r) => r._id.k === 'expense').map(mapCat),
    incomeByCategory: byCategory.filter((r) => r._id.k === 'income').map(mapCat),
    expenseSeries: series.map((s) => ({ bucket: s._id, amountCents: s.total })),
    seriesGranularity: granularity,
    debts: debts
      .filter((d) => !d.isSettled || (paidInPeriod.get(d.id) ?? 0) > 0)
      .map((d) => ({ id: d.id, name: d.name, outstandingCents: d.outstandingCents, paidInPeriodCents: paidInPeriod.get(d.id) ?? 0 })),
  };
}
