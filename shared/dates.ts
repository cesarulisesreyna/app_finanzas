/**
 * Fechas de calendario ("YYYY-MM-DD") sin zona horaria. Toda la aritmética se
 * hace sobre Date.UTC para evitar desplazamientos de un día por horario local.
 */

export const DEFAULT_TIME_ZONE = 'America/Monterrey';

export type YMD = string; // 'YYYY-MM-DD'

const YMD_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isValidYMD(value: string): boolean {
  const m = YMD_RE.exec(value);
  if (!m) return false;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (y < 1900 || y > 2200 || mo < 1 || mo > 12 || d < 1) return false;
  return d <= daysInMonth(y, mo);
}

export function parseYMD(value: YMD): { y: number; m: number; d: number } {
  const m = YMD_RE.exec(value);
  if (!m) throw new RangeError(`Fecha inválida: ${value}`);
  return { y: Number(m[1]), m: Number(m[2]), d: Number(m[3]) };
}

export function toYMD(y: number, m: number, d: number): YMD {
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

export function daysInMonth(y: number, m: number): number {
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

function toUTCms(value: YMD): number {
  const { y, m, d } = parseYMD(value);
  return Date.UTC(y, m - 1, d);
}

function fromUTCms(ms: number): YMD {
  const dt = new Date(ms);
  return toYMD(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
}

export function addDays(value: YMD, days: number): YMD {
  return fromUTCms(toUTCms(value) + days * 86_400_000);
}

export function diffDays(a: YMD, b: YMD): number {
  return Math.round((toUTCms(a) - toUTCms(b)) / 86_400_000);
}

/** Suma meses conservando el día; si no existe, usa el último día del mes. */
export function addMonthsClamped(value: YMD, months: number, preferredDay?: number): YMD {
  const { y, m, d } = parseYMD(value);
  const idx = y * 12 + (m - 1) + months;
  const ny = Math.floor(idx / 12);
  const nm = (idx % 12) + 1;
  const day = Math.min(preferredDay ?? d, daysInMonth(ny, nm));
  return toYMD(ny, nm, day);
}

export function compareYMD(a: YMD, b: YMD): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function maxYMD(a: YMD, b: YMD): YMD {
  return a > b ? a : b;
}

export function minYMD(a: YMD, b: YMD): YMD {
  return a < b ? a : b;
}

/** Fecha de calendario actual en la zona financiera del usuario. */
export function todayInTimeZone(timeZone: string = DEFAULT_TIME_ZONE, now: Date = new Date()): YMD {
  return dateInTimeZone(now, timeZone);
}

export function dateInTimeZone(instant: Date, timeZone: string = DEFAULT_TIME_ZONE): YMD {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(instant);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

export function isValidTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export function startOfMonth(value: YMD): YMD {
  const { y, m } = parseYMD(value);
  return toYMD(y, m, 1);
}

export function endOfMonth(value: YMD): YMD {
  const { y, m } = parseYMD(value);
  return toYMD(y, m, daysInMonth(y, m));
}

/** Día de la semana ISO (1 = lunes … 7 = domingo). */
export function isoWeekday(value: YMD): number {
  const wd = new Date(toUTCms(value)).getUTCDay();
  return wd === 0 ? 7 : wd;
}

const MONTHS_SHORT = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

/** "5 mar 2026" – formateo corto, sin depender de la zona del dispositivo. */
export function formatYMDShort(value: YMD, withYear = true): string {
  const { y, m, d } = parseYMD(value);
  return withYear ? `${d} ${MONTHS_SHORT[m - 1]} ${y}` : `${d} ${MONTHS_SHORT[m - 1]}`;
}
