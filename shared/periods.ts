import { addDays, parseYMD, endOfMonth, startOfMonth, addMonthsClamped, type YMD } from './dates.js';
import { nextOccurrenceOnOrAfter, previousOccurrenceOnOrBefore, type Schedule } from './recurrence.js';

/**
 * Frecuencias de cobro/periodo:
 * - weekly: cada 7 días a partir de una fecha ancla.
 * - biweekly: cada 14 días a partir de una fecha ancla (NO es una quincena calendario).
 * - semimonthly: quincenal por dos días fijos del mes (p. ej. 15 y 30).
 * - monthly: un día fijo del mes.
 */
export const PAY_FREQUENCIES = ['weekly', 'biweekly', 'semimonthly', 'monthly'] as const;
export type PayFrequency = (typeof PAY_FREQUENCIES)[number];

export const PAY_FREQUENCY_LABELS: Record<PayFrequency, string> = {
  weekly: 'Semanal',
  biweekly: 'Cada 14 días',
  semimonthly: 'Quincenal (dos días fijos)',
  monthly: 'Mensual',
};

export interface PaySchedule {
  payFrequency: PayFrequency;
  /** semimonthly: [d1, d2]; monthly: [d]. Ignorado para weekly/biweekly. */
  payDays: number[];
  /** Un día de cobro conocido (para weekly/biweekly). */
  payAnchorDate: YMD;
}

export interface DateRange {
  from: YMD;
  to: YMD;
}

/** Convierte el calendario de cobro en una regla de recurrencia (para generar días de pago). */
export function payScheduleToRecurrence(pay: PaySchedule): Schedule {
  switch (pay.payFrequency) {
    case 'weekly':
    case 'biweekly': {
      const step = pay.payFrequency === 'weekly' ? 7 : 14;
      // Se desplaza el ancla hacia atrás para poder calcular periodos anteriores.
      return { frequency: pay.payFrequency, startDate: addDays(pay.payAnchorDate, -step * 400) };
    }
    case 'semimonthly':
      return { frequency: 'semimonthly', startDate: '1990-01-01', daysOfMonth: pay.payDays.slice(0, 2) };
    case 'monthly':
      return { frequency: 'monthly', startDate: '1990-01-01', daysOfMonth: pay.payDays.slice(0, 1) };
  }
}

/** Periodo de cobro que contiene `today`: [último cobro, siguiente cobro − 1]. */
export function currentPayPeriod(pay: PaySchedule, today: YMD): DateRange & { nextPayDate: YMD } {
  const schedule = payScheduleToRecurrence(pay);
  const last = previousOccurrenceOnOrBefore(schedule, today) ?? startOfMonth(today);
  const next = nextOccurrenceOnOrAfter(schedule, addDays(today, 1)) ?? addMonthsClamped(last, 1);
  return { from: last, to: addDays(next, -1), nextPayDate: next };
}

export function previousPayPeriod(pay: PaySchedule, today: YMD): DateRange {
  const current = currentPayPeriod(pay, today);
  const schedule = payScheduleToRecurrence(pay);
  const end = addDays(current.from, -1);
  const start = previousOccurrenceOnOrBefore(schedule, end) ?? startOfMonth(end);
  return { from: start, to: end };
}

export function nextPayDate(pay: PaySchedule, today: YMD): YMD {
  return currentPayPeriod(pay, today).nextPayDate;
}

export function calendarMonth(today: YMD, offsetMonths = 0): DateRange {
  const { y, m } = parseYMD(today);
  const anchor = addMonthsClamped(`${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-01`, offsetMonths);
  return { from: startOfMonth(anchor), to: endOfMonth(anchor) };
}

export const PERIOD_PRESETS = ['current', 'previous', 'month', 'custom'] as const;
export type PeriodPreset = (typeof PERIOD_PRESETS)[number];

export const PERIOD_PRESET_LABELS: Record<PeriodPreset, string> = {
  current: 'Periodo actual',
  previous: 'Periodo anterior',
  month: 'Este mes',
  custom: 'Personalizado',
};

export function resolvePeriod(
  preset: PeriodPreset,
  pay: PaySchedule,
  today: YMD,
  custom?: Partial<DateRange>,
): DateRange {
  switch (preset) {
    case 'current': {
      const p = currentPayPeriod(pay, today);
      return { from: p.from, to: p.to };
    }
    case 'previous':
      return previousPayPeriod(pay, today);
    case 'month':
      return calendarMonth(today);
    case 'custom': {
      if (custom?.from && custom.to && custom.from <= custom.to) return { from: custom.from, to: custom.to };
      const p = currentPayPeriod(pay, today);
      return { from: p.from, to: p.to };
    }
  }
}
