import { z } from 'zod';
import { collections, getDb, type Collections } from '../db.js';
import { badRequest } from '../http/errors.js';
import type { ProfileDoc } from '../models.js';
import { requireProfile } from '../repositories/common.js';
import { syncAutoSalary } from '../services/auto-salary.js';
import { todayInTimeZone, isValidYMD } from '../../shared/dates.js';
import { PERIOD_PRESETS, resolvePeriod, type DateRange } from '../../shared/periods.js';

export async function cols(): Promise<Collections> {
  return collections(await getDb());
}

export async function ownerContext(ownerId: string): Promise<{ c: Collections; profile: ProfileDoc; today: string }> {
  const c = await cols();
  const profile = await requireProfile(c, ownerId);
  const today = todayInTimeZone(profile.timeZone);
  await syncAutoSalary(c, ownerId, profile, today);
  return { c, profile, today };
}

/** Para lecturas que no exigen perfil: aplica el sueldo automático si ya hay perfil. */
export async function colsSynced(ownerId: string): Promise<Collections> {
  const c = await cols();
  const profile = await c.profiles.findOne({ ownerId });
  if (profile) await syncAutoSalary(c, ownerId, profile, todayInTimeZone(profile.timeZone));
  return c;
}

export function flag(query: URLSearchParams, name: string): boolean {
  const v = query.get(name);
  return v === '1' || v === 'true';
}

const MAX_RANGE_DAYS = 3660;

/** Periodo solicitado: ?period=current|previous|month|custom&from=&to= */
export function periodFromQuery(query: URLSearchParams, profile: ProfileDoc, today: string): DateRange {
  const preset = z.enum(PERIOD_PRESETS).catch('current').parse(query.get('period') ?? 'current');
  const from = query.get('from') ?? undefined;
  const to = query.get('to') ?? undefined;
  if (preset === 'custom') {
    if (!from || !to || !isValidYMD(from) || !isValidYMD(to)) throw badRequest('Rango de fechas inválido');
    if (from > to) throw badRequest('La fecha inicial debe ser anterior a la final');
    const days = (Date.parse(to) - Date.parse(from)) / 86_400_000;
    if (days > MAX_RANGE_DAYS) throw badRequest('El rango máximo es de 10 años');
  }
  return resolvePeriod(preset, profile, today, { from, to });
}
