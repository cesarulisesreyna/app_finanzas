import { addDays, formatYMDShort } from '@/shared/dates';

export function dayLabel(date: string, today: string): string {
  if (date === today) return 'Hoy';
  if (date === addDays(today, -1)) return 'Ayer';
  if (date === addDays(today, 1)) return 'Mañana';
  return formatYMDShort(date, date.slice(0, 4) !== today.slice(0, 4));
}
