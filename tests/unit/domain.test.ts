import { describe, expect, it } from 'vitest';
import {
  addCents,
  applyPercent,
  centsToDecimalString,
  formatMXN,
  isValidAmountCents,
  MAX_AMOUNT_CENTS,
  parseAmountToCents,
  percentOf,
} from '../../shared/money.js';
import { addDays, addMonthsClamped, dateInTimeZone, isValidYMD, todayInTimeZone } from '../../shared/dates.js';
import { deriveOccurrenceStatus, nextOccurrenceOnOrAfter, occurrencesBetween } from '../../shared/recurrence.js';
import { currentPayPeriod, previousPayPeriod, resolvePeriod } from '../../shared/periods.js';
import { computeAvailable, pendingCommitments } from '../../shared/budget.js';
import { csvCell, neutralizeCell } from '../../shared/csv.js';
import type { OccurrenceDTO } from '../../shared/domain.js';

describe('dinero en centavos', () => {
  it('convierte texto a centavos sin punto flotante', () => {
    expect(parseAmountToCents('0.1')).toBe(10);
    expect(parseAmountToCents('0.07')).toBe(7);
    expect(parseAmountToCents('1,234.56')).toBe(123_456);
    expect(parseAmountToCents('$ 19.99')).toBe(1_999);
    expect(parseAmountToCents('100')).toBe(10_000);
    // 0.1 + 0.2 no produce errores de redondeo en centavos.
    expect(addCents(parseAmountToCents('0.1')!, parseAmountToCents('0.2')!)).toBe(30);
  });

  it('rechaza importes inválidos', () => {
    for (const bad of ['', 'abc', '1.234', '-5', '1e3', '12.', '.5', '1.2.3']) {
      expect(parseAmountToCents(bad)).toBeNull();
    }
    expect(isValidAmountCents(0)).toBe(false);
    expect(isValidAmountCents(1.5)).toBe(false);
    expect(isValidAmountCents(MAX_AMOUNT_CENTS)).toBe(true);
    expect(isValidAmountCents(MAX_AMOUNT_CENTS + 1)).toBe(false);
  });

  it('detecta desbordamientos en sumas', () => {
    expect(() => addCents(Number.MAX_SAFE_INTEGER, 1)).toThrow(RangeError);
  });

  it('formatea en MXN', () => {
    expect(formatMXN(123_456)).toBe('$1,234.56');
    expect(formatMXN(-5_000)).toMatch(/^-\$50\.00$/);
    expect(centsToDecimalString(-123_456)).toBe('-1234.56');
    expect(centsToDecimalString(5)).toBe('0.05');
  });

  it('porcentajes enteros y seguros', () => {
    expect(percentOf(1, 3)).toBe(33);
    expect(percentOf(5, 0)).toBe(0);
    expect(percentOf(200, 100)).toBe(100);
    expect(applyPercent(100_000, 10)).toBe(10_000);
    expect(applyPercent(99_999, 12.5)).toBe(12_499);
  });
});

describe('fechas de calendario', () => {
  it('valida fechas reales', () => {
    expect(isValidYMD('2026-02-29')).toBe(false);
    expect(isValidYMD('2028-02-29')).toBe(true);
    expect(isValidYMD('2026-13-01')).toBe(false);
  });

  it('hoy se calcula en America/Monterrey (sin desfase por UTC)', () => {
    // 2026-09-24 03:30 UTC = 2026-09-23 21:30 en Monterrey (UTC-6).
    const instant = new Date('2026-09-24T03:30:00Z');
    expect(dateInTimeZone(instant, 'America/Monterrey')).toBe('2026-09-23');
    expect(todayInTimeZone('UTC', instant)).toBe('2026-09-24');
  });

  it('aritmética de días y meses', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
    expect(addMonthsClamped('2026-01-31', 1)).toBe('2026-02-28');
  });
});

describe('recurrencias', () => {
  it('día 31: usa el último día de febrero y regresa al 31 en marzo', () => {
    const dates = occurrencesBetween({ frequency: 'monthly', startDate: '2026-01-31' }, '2026-01-01', '2026-05-31');
    expect(dates).toEqual(['2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30', '2026-05-31']);
  });

  it('día 29 en año bisiesto y no bisiesto', () => {
    expect(occurrencesBetween({ frequency: 'monthly', startDate: '2027-12-29' }, '2028-02-01', '2028-03-31')).toEqual([
      '2028-02-29',
      '2028-03-29',
    ]);
  });

  it('semanal y cada 14 días', () => {
    expect(occurrencesBetween({ frequency: 'weekly', startDate: '2026-09-01' }, '2026-09-10', '2026-09-30')).toEqual([
      '2026-09-15',
      '2026-09-22',
      '2026-09-29',
    ]);
    expect(occurrencesBetween({ frequency: 'biweekly', startDate: '2026-09-04' }, '2026-09-01', '2026-10-31')).toEqual([
      '2026-09-04',
      '2026-09-18',
      '2026-10-02',
      '2026-10-16',
      '2026-10-30',
    ]);
  });

  it('dos días fijos del mes, con recorte a fin de mes sin duplicar', () => {
    const s = { frequency: 'semimonthly' as const, startDate: '2026-01-15', daysOfMonth: [15, 30] };
    expect(occurrencesBetween(s, '2026-01-01', '2026-03-31')).toEqual([
      '2026-01-15',
      '2026-01-30',
      '2026-02-15',
      '2026-02-28',
      '2026-03-15',
      '2026-03-30',
    ]);
    const s2 = { frequency: 'semimonthly' as const, startDate: '2026-02-01', daysOfMonth: [30, 31] };
    expect(occurrencesBetween(s2, '2026-02-01', '2026-02-28')).toEqual(['2026-02-28']);
  });

  it('anual (29 de febrero → 28 en años no bisiestos) y fecha final', () => {
    expect(occurrencesBetween({ frequency: 'yearly', startDate: '2028-02-29' }, '2028-01-01', '2030-12-31')).toEqual([
      '2028-02-29',
      '2029-02-28',
      '2030-02-28',
    ]);
    expect(
      occurrencesBetween({ frequency: 'monthly', startDate: '2026-01-10', endDate: '2026-03-09' }, '2026-01-01', '2026-12-31'),
    ).toEqual(['2026-01-10', '2026-02-10']);
  });

  it('no genera fechas antes de la fecha base; siguiente ocurrencia', () => {
    expect(occurrencesBetween({ frequency: 'monthly', startDate: '2026-09-20' }, '2026-01-01', '2026-10-31')).toEqual([
      '2026-09-20',
      '2026-10-20',
    ]);
    expect(nextOccurrenceOnOrAfter({ frequency: 'monthly', startDate: '2026-01-31' }, '2026-02-01')).toBe('2026-02-28');
  });

  it('estado derivado de la ocurrencia', () => {
    expect(deriveOccurrenceStatus('2026-09-01', '2026-09-23', false, false)).toBe('overdue');
    expect(deriveOccurrenceStatus('2026-09-23', '2026-09-23', false, false)).toBe('pending');
    expect(deriveOccurrenceStatus('2026-09-01', '2026-09-23', true, false)).toBe('paid');
    expect(deriveOccurrenceStatus('2026-09-01', '2026-09-23', false, true)).toBe('skipped');
  });
});

describe('periodos de cobro', () => {
  it('quincenal por dos fechas (15 y 30) no equivale a 14 días', () => {
    const pay = { payFrequency: 'semimonthly' as const, payDays: [15, 30], payAnchorDate: '2026-09-15' };
    expect(currentPayPeriod(pay, '2026-09-23')).toEqual({ from: '2026-09-15', to: '2026-09-29', nextPayDate: '2026-09-30' });
    expect(currentPayPeriod(pay, '2026-09-30')).toEqual({ from: '2026-09-30', to: '2026-10-14', nextPayDate: '2026-10-15' });
    expect(previousPayPeriod(pay, '2026-09-23')).toEqual({ from: '2026-08-30', to: '2026-09-14' });
    // Febrero: el 30 se recorta al 28.
    expect(currentPayPeriod(pay, '2027-02-20')).toEqual({ from: '2027-02-15', to: '2027-02-27', nextPayDate: '2027-02-28' });
  });

  it('cada 14 días a partir de una fecha ancla', () => {
    const pay = { payFrequency: 'biweekly' as const, payDays: [], payAnchorDate: '2026-09-04' };
    expect(currentPayPeriod(pay, '2026-09-23')).toEqual({ from: '2026-09-18', to: '2026-10-01', nextPayDate: '2026-10-02' });
    // Periodos anteriores a la fecha ancla también funcionan.
    expect(currentPayPeriod(pay, '2026-08-25')).toEqual({ from: '2026-08-21', to: '2026-09-03', nextPayDate: '2026-09-04' });
  });

  it('semanal y mensual', () => {
    expect(currentPayPeriod({ payFrequency: 'weekly', payDays: [], payAnchorDate: '2026-09-04' }, '2026-09-23')).toEqual({
      from: '2026-09-18',
      to: '2026-09-24',
      nextPayDate: '2026-09-25',
    });
    expect(currentPayPeriod({ payFrequency: 'monthly', payDays: [31], payAnchorDate: '2026-01-31' }, '2026-02-10')).toEqual({
      from: '2026-01-31',
      to: '2026-02-27',
      nextPayDate: '2026-02-28',
    });
  });

  it('preset de mes calendario y personalizado', () => {
    const pay = { payFrequency: 'monthly' as const, payDays: [1], payAnchorDate: '2026-09-01' };
    expect(resolvePeriod('month', pay, '2026-02-10')).toEqual({ from: '2026-02-01', to: '2026-02-28' });
    expect(resolvePeriod('custom', pay, '2026-02-10', { from: '2026-01-05', to: '2026-01-20' })).toEqual({
      from: '2026-01-05',
      to: '2026-01-20',
    });
  });
});

describe('disponible para gastar', () => {
  const occ = (over: Partial<OccurrenceDTO>): OccurrenceDTO => ({
    key: 'k',
    ruleId: 'r',
    ruleName: 'x',
    dueDate: '2026-09-25',
    amountCents: 1_000,
    amountIsEstimate: false,
    status: 'pending',
    accountId: 'a',
    categoryId: null,
    debtId: null,
    paymentEventId: null,
    paidAmountCents: null,
    ...over,
  });

  it('fórmula: saldo real − reservado − compromisos (puede ser negativa)', () => {
    expect(computeAvailable(10_000, 3_000, 2_000)).toBe(5_000);
    expect(computeAvailable(1_000, 500, 2_000)).toBe(-1_500);
  });

  it('solo cuenta pendientes/vencidos dentro del horizonte, una vez cada uno', () => {
    const list = [
      occ({ amountCents: 100, status: 'pending' }),
      occ({ amountCents: 200, status: 'overdue', dueDate: '2026-09-01' }),
      occ({ amountCents: 400, status: 'paid' }),
      occ({ amountCents: 800, status: 'skipped' }),
      occ({ amountCents: 1_600, status: 'pending', dueDate: '2026-10-30' }),
      occ({ amountCents: 50, status: 'pending', amountIsEstimate: true }),
    ];
    expect(pendingCommitments(list, '2026-09-29')).toEqual({ totalCents: 350, estimatedCents: 50 });
  });
});

describe('CSV seguro', () => {
  it('neutraliza celdas que empiezan con = + - @', () => {
    expect(neutralizeCell('=1+1')).toBe("'=1+1");
    expect(neutralizeCell('+52 81')).toBe("'+52 81");
    expect(neutralizeCell('-x')).toBe("'-x");
    expect(neutralizeCell('@SUM')).toBe("'@SUM");
    expect(neutralizeCell('Tacos')).toBe('Tacos');
    expect(csvCell('a,"b"')).toBe('"a,""b"""');
    expect(csvCell('-12.50', { raw: true })).toBe('-12.50');
  });
});
