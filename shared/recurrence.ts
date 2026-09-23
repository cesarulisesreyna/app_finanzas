import {
  addDays,
  compareYMD,
  daysInMonth,
  diffDays,
  maxYMD,
  minYMD,
  parseYMD,
  toYMD,
  type YMD,
} from './dates.js';

export const FREQUENCIES = ['weekly', 'biweekly', 'monthly', 'semimonthly', 'yearly'] as const;
export type Frequency = (typeof FREQUENCIES)[number];

export const FREQUENCY_LABELS: Record<Frequency, string> = {
  weekly: 'Semanal',
  biweekly: 'Cada 14 días',
  monthly: 'Mensual',
  semimonthly: 'Dos días fijos del mes',
  yearly: 'Anual',
};

export interface Schedule {
  frequency: Frequency;
  /** Primera fecha de vencimiento (fecha base). */
  startDate: YMD;
  /**
   * Días del mes configurados originalmente.
   * - monthly: [día] (por defecto el día de startDate)
   * - semimonthly: [día1, día2]
   * Se conservan tal cual (p. ej. 31) aunque un mes no tenga ese día.
   */
  daysOfMonth?: number[] | null;
  endDate?: YMD | null;
}

/** Hard cap para evitar generar listas enormes por un rango mal formado. */
const MAX_OCCURRENCES = 1000;

/**
 * Genera las fechas de vencimiento de la regla dentro de [from, to] (inclusive),
 * de forma determinista. No crea movimientos: solo calcula fechas.
 */
export function occurrencesBetween(schedule: Schedule, from: YMD, to: YMD): YMD[] {
  const lower = maxYMD(from, schedule.startDate);
  const upper = schedule.endDate ? minYMD(to, schedule.endDate) : to;
  if (compareYMD(lower, upper) > 0) return [];

  switch (schedule.frequency) {
    case 'weekly':
      return fixedStep(schedule.startDate, 7, lower, upper);
    case 'biweekly':
      return fixedStep(schedule.startDate, 14, lower, upper);
    case 'monthly': {
      const day = schedule.daysOfMonth?.[0] ?? parseYMD(schedule.startDate).d;
      return monthlyDays(schedule.startDate, [day], lower, upper);
    }
    case 'semimonthly': {
      const days = schedule.daysOfMonth && schedule.daysOfMonth.length > 0
        ? schedule.daysOfMonth
        : [parseYMD(schedule.startDate).d];
      return monthlyDays(schedule.startDate, days, lower, upper);
    }
    case 'yearly':
      return yearly(schedule.startDate, lower, upper);
  }
}

function fixedStep(start: YMD, step: number, lower: YMD, upper: YMD): YMD[] {
  const out: YMD[] = [];
  const offset = diffDays(lower, start);
  let k = Math.max(0, Math.ceil(offset / step));
  let current = addDays(start, k * step);
  while (compareYMD(current, upper) <= 0 && out.length < MAX_OCCURRENCES) {
    out.push(current);
    k += 1;
    current = addDays(start, k * step);
  }
  return out;
}

function monthlyDays(start: YMD, days: number[], lower: YMD, upper: YMD): YMD[] {
  const out: YMD[] = [];
  const sortedDays = [...new Set(days)].sort((a, b) => a - b);
  const lo = parseYMD(lower);
  const hi = parseYMD(upper);
  let idx = lo.y * 12 + (lo.m - 1);
  const lastIdx = hi.y * 12 + (hi.m - 1);
  while (idx <= lastIdx && out.length < MAX_OCCURRENCES) {
    const y = Math.floor(idx / 12);
    const m = (idx % 12) + 1;
    const dim = daysInMonth(y, m);
    const seen = new Set<number>();
    for (const day of sortedDays) {
      // Si el día no existe en el mes, se usa el último día, sin alterar la regla.
      const actual = Math.min(day, dim);
      if (seen.has(actual)) continue;
      seen.add(actual);
      const date = toYMD(y, m, actual);
      if (compareYMD(date, start) >= 0 && compareYMD(date, lower) >= 0 && compareYMD(date, upper) <= 0) {
        out.push(date);
      }
    }
    idx += 1;
  }
  return out;
}

function yearly(start: YMD, lower: YMD, upper: YMD): YMD[] {
  const out: YMD[] = [];
  const s = parseYMD(start);
  const lo = parseYMD(lower);
  const hi = parseYMD(upper);
  for (let y = Math.max(s.y, lo.y); y <= hi.y && out.length < MAX_OCCURRENCES; y += 1) {
    const date = toYMD(y, s.m, Math.min(s.d, daysInMonth(y, s.m)));
    if (compareYMD(date, lower) >= 0 && compareYMD(date, upper) <= 0) out.push(date);
  }
  return out;
}

/** Siguiente vencimiento en o después de `from` (busca hasta ~2 años). */
export function nextOccurrenceOnOrAfter(schedule: Schedule, from: YMD): YMD | null {
  let windowStart = from;
  for (let i = 0; i < 4; i += 1) {
    const windowEnd = addDays(windowStart, 200);
    const list = occurrencesBetween(schedule, windowStart, windowEnd);
    if (list.length > 0) return list[0]!;
    if (schedule.endDate && compareYMD(windowEnd, schedule.endDate) >= 0) return null;
    windowStart = addDays(windowEnd, 1);
  }
  return null;
}

/** Último vencimiento en o antes de `to` (busca hasta ~2 años atrás). */
export function previousOccurrenceOnOrBefore(schedule: Schedule, to: YMD): YMD | null {
  let windowEnd = to;
  for (let i = 0; i < 4; i += 1) {
    const windowStart = addDays(windowEnd, -200);
    const list = occurrencesBetween(schedule, windowStart, windowEnd);
    if (list.length > 0) return list[list.length - 1]!;
    if (compareYMD(windowStart, schedule.startDate) <= 0) return null;
    windowEnd = addDays(windowStart, -1);
  }
  return null;
}

export function occurrenceKey(ruleId: string, dueDate: YMD): string {
  return `${ruleId}:${dueDate}`;
}

export type OccurrenceStatus = 'pending' | 'overdue' | 'paid' | 'skipped';

export const OCCURRENCE_STATUS_LABELS: Record<OccurrenceStatus, string> = {
  pending: 'Pendiente',
  overdue: 'Vencido',
  paid: 'Pagado',
  skipped: 'Omitido',
};

/** Deriva el estado: pagado/omitido tienen prioridad; si no, vencido según `today`. */
export function deriveOccurrenceStatus(dueDate: YMD, today: YMD, paid: boolean, skipped: boolean): OccurrenceStatus {
  if (paid) return 'paid';
  if (skipped) return 'skipped';
  return compareYMD(dueDate, today) < 0 ? 'overdue' : 'pending';
}
