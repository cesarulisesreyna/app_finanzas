import { ObjectId, type ClientSession } from 'mongodb';
import type { Collections } from '../db.js';
import { badRequest, notFound, unprocessable } from '../http/errors.js';
import type { AccountDoc, CategoryDoc, DebtDoc, ProfileDoc, RecurringRuleDoc, SavingsGoalDoc } from '../models.js';
import type { CategoryType } from '../../shared/domain.js';

export function toObjectId(id: string): ObjectId {
  if (!/^[a-f0-9]{24}$/.test(id)) throw notFound();
  return new ObjectId(id);
}

export function oidOrNull(id: string | null | undefined): ObjectId | null {
  return id ? toObjectId(id) : null;
}

export const idStr = (id: ObjectId | null | undefined): string | null => (id ? id.toHexString() : null);
export const iso = (d: Date | null | undefined): string | null => (d ? d.toISOString() : null);

/**
 * Todas las lecturas de recursos filtran por `ownerId` de la sesión.
 * Un recurso ajeno o inexistente produce 404 (no se revela su existencia).
 */
export async function getProfile(c: Collections, ownerId: string): Promise<ProfileDoc | null> {
  return c.profiles.findOne({ ownerId });
}

export async function requireProfile(c: Collections, ownerId: string): Promise<ProfileDoc> {
  const p = await getProfile(c, ownerId);
  if (!p) throw unprocessable('Completa la configuración inicial', 'PROFILE_REQUIRED');
  return p;
}

export async function requireAccount(
  c: Collections,
  ownerId: string,
  id: string | ObjectId,
  opts: { active?: boolean; session?: ClientSession } = {},
): Promise<AccountDoc> {
  const _id = typeof id === 'string' ? toObjectId(id) : id;
  const acc = await c.accounts.findOne({ _id, ownerId }, { session: opts.session });
  if (!acc) throw notFound('Cuenta no encontrada');
  if (opts.active && acc.archivedAt) throw badRequest('La cuenta está archivada');
  return acc;
}

export async function requireCategory(
  c: Collections,
  ownerId: string,
  id: string | ObjectId,
  type: CategoryType,
  opts: { active?: boolean } = {},
): Promise<CategoryDoc> {
  const _id = typeof id === 'string' ? toObjectId(id) : id;
  const cat = await c.categories.findOne({ _id, ownerId });
  if (!cat) throw notFound('Categoría no encontrada');
  if (cat.type !== type) throw badRequest(type === 'expense' ? 'Selecciona una categoría de gasto' : 'Selecciona una categoría de ingreso');
  if (opts.active && cat.archivedAt) throw badRequest('La categoría está archivada');
  return cat;
}

export async function requireDebt(
  c: Collections,
  ownerId: string,
  id: string | ObjectId,
  session?: ClientSession,
): Promise<DebtDoc> {
  const _id = typeof id === 'string' ? toObjectId(id) : id;
  const debt = await c.debts.findOne({ _id, ownerId }, { session });
  if (!debt) throw notFound('Deuda no encontrada');
  return debt;
}

export async function requireRule(c: Collections, ownerId: string, id: string | ObjectId): Promise<RecurringRuleDoc> {
  const _id = typeof id === 'string' ? toObjectId(id) : id;
  const rule = await c.recurringRules.findOne({ _id, ownerId });
  if (!rule) throw notFound('Compromiso no encontrado');
  return rule;
}

export async function requireGoal(
  c: Collections,
  ownerId: string,
  id: string | ObjectId,
  session?: ClientSession,
): Promise<SavingsGoalDoc> {
  const _id = typeof id === 'string' ? toObjectId(id) : id;
  const goal = await c.savingsGoals.findOne({ _id, ownerId }, { session });
  if (!goal) throw notFound('Meta no encontrada');
  return goal;
}

/** Normaliza un nombre para comparar unicidad (minúsculas, sin acentos). */
export function nameKey(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}
