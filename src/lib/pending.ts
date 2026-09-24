import type { DashboardDTO } from '@shared/domain';
import { computeAvailable } from '@shared/budget';
import type { PendingTx } from './outbox';

/**
 * Aplica al dashboard (datos del servidor) el efecto de los movimientos que
 * siguen en la cola del celular, para que el saldo mostrado sea realista.
 * Los fallidos no se aplican: el usuario debe revisarlos.
 */
export function applyPending(dash: DashboardDTO, pending: PendingTx[]): DashboardDTO {
  const active = pending.filter((p) => p.status === 'pending');
  if (active.length === 0) return dash;
  const delta = (p: PendingTx) => (p.kind === 'income' ? p.amountCents : -p.amountCents);
  const total = active.reduce((s, p) => s + delta(p), 0);
  const inPeriod = active.filter((p) => p.effectiveDate >= dash.period.from && p.effectiveDate <= dash.period.to);

  const realBalanceCents = dash.realBalanceCents + total;
  const availableCents = computeAvailable(realBalanceCents, dash.reservedSavingsCents, dash.pendingCommitmentsCents);
  return {
    ...dash,
    realBalanceCents,
    availableCents,
    periodIncomeCents: dash.periodIncomeCents + inPeriod.filter((p) => p.kind === 'income').reduce((s, p) => s + p.amountCents, 0),
    periodExpenseCents: dash.periodExpenseCents + inPeriod.filter((p) => p.kind === 'expense').reduce((s, p) => s + p.amountCents, 0),
    pay: { ...dash.pay, dailyAllowanceCents: availableCents > 0 ? Math.floor(availableCents / dash.pay.daysUntilPay) : 0 },
    accounts: dash.accounts.map((a) => {
      const d = active.filter((p) => p.accountId === a.id).reduce((s, p) => s + delta(p), 0);
      return d === 0 ? a : { ...a, balanceCents: a.balanceCents + d };
    }),
  };
}
