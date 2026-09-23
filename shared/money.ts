/**
 * Dinero en centavos MXN (enteros). Nunca se usa aritmética de punto flotante
 * sobre pesos para calcular saldos: la conversión desde texto es por cadenas.
 */

/** Importe máximo por operación: $100,000,000.00 MXN (10^10 centavos). */
export const MAX_AMOUNT_CENTS = 10_000_000_000;

/**
 * Límite absoluto para sumas agregadas (saldos, totales). Muy por debajo de
 * Number.MAX_SAFE_INTEGER (~9·10^15) para detectar desbordamientos.
 */
export const MAX_AGGREGATE_CENTS = 1_000_000_000_000_000;

const DECIMAL_RE = /^(\d{1,11})(?:\.(\d{1,2}))?$/;

/**
 * Convierte "1,234.5" / "$1234.56" / "12" en centavos enteros.
 * Devuelve null si el texto no es un importe válido (máx. 2 decimales).
 */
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

/** Valida un importe positivo de operación. */
export function isValidAmountCents(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 && value <= MAX_AMOUNT_CENTS;
}

/** Suma segura: lanza si el resultado sale del rango permitido. */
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

/** Convierte centavos a texto decimal sin símbolo ("1234.56"), sin usar floats. */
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

/** Formato de presentación: $1,234.56 (negativos: -$1,234.56). */
export function formatMXN(cents: number): string {
  // Solo presentación: la división no participa en ningún cálculo de saldo.
  return formatter.format(cents / 100);
}

/** Porcentaje entero (0-100) de avance, protegido contra división entre cero. */
export function percentOf(part: number, total: number): number {
  if (total <= 0) return 0;
  return Math.max(0, Math.min(100, Math.floor((part * 100) / total)));
}

/** Aplica un porcentaje (0-100, hasta 2 decimales) a un importe, redondeando hacia abajo. */
export function applyPercent(cents: number, percent: number): number {
  const basisPoints = Math.round(percent * 100); // 10.5% → 1050
  return Math.floor((cents * basisPoints) / 10_000);
}
