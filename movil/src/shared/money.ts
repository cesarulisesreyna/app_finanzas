export const MAX_AMOUNT_CENTS = 10_000_000_000;

export const MAX_AGGREGATE_CENTS = 1_000_000_000_000_000;

const DECIMAL_RE = /^(\d{1,11})(?:\.(\d{1,2}))?$/;

export function parseAmountToCents(input: string): number | null {
  const cleaned = input.trim().replace(/[\s$,]/g, '');
  const m = DECIMAL_RE.exec(cleaned);
  if (!m) return null;
  const pesos = m[1]!;
  const frac = (m[2] ?? '').padEnd(2, '0');
  const cents = Number(pesos) * 100 + Number(frac);
  if (!Number.isSafeInteger(cents)) return null;
  return cents;
}

export function isValidAmountCents(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 && value <= MAX_AMOUNT_CENTS;
}

export function addCents(a: number, b: number): number {
  const r = a + b;
  if (!Number.isSafeInteger(r) || Math.abs(r) > MAX_AGGREGATE_CENTS) {
    throw new RangeError('Desbordamiento de importe');
  }
  return r;
}

export function sumCents(values: Iterable<number>): number {
  let total = 0;
  for (const v of values) total = addCents(total, v);
  return total;
}

export function centsToDecimalString(cents: number): string {
  const sign = cents < 0 ? '-' : '';
  const abs = Math.abs(cents);
  const pesos = Math.trunc(abs / 100);
  const frac = String(abs % 100).padStart(2, '0');
  return `${sign}${pesos}.${frac}`;
}

const formatter = new Intl.NumberFormat('es-MX', {
  style: 'currency',
  currency: 'MXN',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

export function formatMXN(cents: number): string {
  return formatter.format(cents / 100);
}

export function percentOf(part: number, total: number): number {
  if (total <= 0) return 0;
  return Math.max(0, Math.min(100, Math.floor((part * 100) / total)));
}

export function applyPercent(cents: number, percent: number): number {
  const basisPoints = Math.round(percent * 100);
  return Math.floor((cents * basisPoints) / 10_000);
}
