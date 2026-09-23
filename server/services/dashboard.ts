import type { Collections } from '../db.js';
import type { ProfileDoc } from '../models.js';
import { periodTotals, reservations } from './balances.js';
import { listOccurrences, OVERDUE_LOOKBACK_DAYS } from './due-dates.js';
import { listAccountViews, listGoalViews } from './views.js';
import type { DashboardDTO } from '../../shared/domain.js';
import { addDays, diffDays } from '../../shared/dates.js';
import { computeAvailable, pendingCommitments } from '../../shared/budget.js';
import { currentPayPeriod, type DateRange } from '../../shared/periods.js';
import { sumCents } from '../../shared/money.js';

/**
 * KPIs del dashboard, calculados con agregaciones en el servidor (no se
 * descarga el libro mayor completo al cliente).
 */
export async function buildDashboard(
  c: Collections,
  ownerId: string,
  profile: ProfileDoc,
  today: string,
  period: DateRange,
  horizonToOverride?: string,
): Promise<DashboardDTO> {
  const pay = currentPayPeriod(profile, today);
  // Horizonte por defecto: hasta el día previo al siguiente cobro configurado.
  const horizonTo = horizonToOverride ?? addDays(pay.nextPayDate, -1);
  const horizonFrom = addDays(today, -OVERDUE_LOOKBACK_DAYS);

  const reservationRows = await reservations(c, ownerId);
  const salaryCategory = await c.categories.findOne({ ownerId, type: 'income', nameKey: 'sueldo', archivedAt: null });
  // ¿Ya se registró el sueldo de este periodo de cobro? (se detecta por la categoría «Sueldo»)
  const paycheck = salaryCategory
    ? await c.ledger.findOne({
        ownerId,
        status: 'active',
        kind: 'income',
        categoryId: salaryCategory._id,
        effectiveDate: { $gte: pay.from, $lte: pay.to },
      })
    : null;
  const [accounts, goals, totals, horizonOccurrences, upcomingOccurrences] = await Promise.all([
    listAccountViews(c, ownerId, { includeArchived: true, reservationRows }),
    listGoalViews(c, ownerId, { reservationRows }),
    periodTotals(c, ownerId, period.from, period.to),
    listOccurrences(c, ownerId, { from: horizonFrom, to: horizonTo < today ? today : horizonTo, today }),
    listOccurrences(c, ownerId, { from: horizonFrom, to: addDays(today, 120), today }),
  ]);

  // Saldo real: todas las cuentas (efectivo/débito/nómina/ahorro), incluidas archivadas con saldo.
  const realBalance = sumCents(accounts.map((a) => a.balanceCents));
  const reservedSavings = sumCents(reservationRows.map((r) => r.reservedCents));
  const commitments = pendingCommitments(horizonOccurrences, horizonTo);

  const available = computeAvailable(realBalance, reservedSavings, commitments.totalCents);
  const daysUntilPay = Math.max(1, diffDays(pay.nextPayDate, today));

  return {
    today,
    pay: {
      amountCents: profile.payAmountCents ?? null,
      lastPayDate: pay.from,
      nextPayDate: pay.nextPayDate,
      daysUntilPay,
      paycheckRegistered: paycheck !== null,
      autoSalary: profile.autoSalary ?? false,
      autoPaycheck:
        paycheck && paycheck.idempotencyKey?.startsWith('autosalary-')
          ? { eventId: paycheck._id.toHexString(), amountCents: paycheck.amountCents, date: paycheck.effectiveDate }
          : null,
      salaryCategoryId: salaryCategory ? salaryCategory._id.toHexString() : null,
      dailyAllowanceCents: available > 0 ? Math.floor(available / daysUntilPay) : 0,
    },
    period,
    horizon: { from: horizonFrom, to: horizonTo, nextPayDate: pay.nextPayDate },
    realBalanceCents: realBalance,
    reservedSavingsCents: reservedSavings,
    pendingCommitmentsCents: commitments.totalCents,
    estimatedCommitmentsCents: commitments.estimatedCents,
    availableCents: available,
    periodIncomeCents: totals.income,
    periodExpenseCents: totals.expense,
    periodDebtPaymentsCents: totals.debt_payment,
    upcoming: upcomingOccurrences.filter((o) => o.status === 'pending' || o.status === 'overdue').slice(0, 5),
    goals,
    accounts: accounts.filter((a) => !a.archivedAt || a.balanceCents !== 0),
  };
}
