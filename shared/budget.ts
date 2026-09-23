import type { OccurrenceDTO } from './domain.js';
import { addCents, sumCents } from './money.js';

/**
 * disponibleCents = saldoRealTotalCents − ahorroReservadoCents − compromisosPendientesReservadosCents
 * Puede ser negativo: el déficit se muestra, nunca se oculta.
 */
export function computeAvailable(realBalanceCents: number, reservedSavingsCents: number, pendingCommitmentsCents: number): number {
  return addCents(addCents(realBalanceCents, -reservedSavingsCents), -pendingCommitmentsCents);
}

/**
 * Suma los compromisos pendientes/vencidos dentro del horizonte. Los pagados
 * ya están reflejados en el saldo real y los omitidos no se reservan, así que
 * ninguna obligación se descuenta dos veces. Los de importe estimado se
 * incluyen (criterio conservador) y además se informan por separado.
 */
export function pendingCommitments(occurrences: OccurrenceDTO[], horizonTo: string): { totalCents: number; estimatedCents: number } {
  const pending = occurrences.filter(
    (o) => (o.status === 'pending' || o.status === 'overdue') && o.dueDate <= horizonTo,
  );
  return {
    totalCents: sumCents(pending.map((o) => o.amountCents)),
    estimatedCents: sumCents(pending.filter((o) => o.amountIsEstimate).map((o) => o.amountCents)),
  };
}
