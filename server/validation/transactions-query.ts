import { z } from 'zod';
import { ObjectId, type Filter } from 'mongodb';
import type { LedgerEventDoc } from '../models.js';
import { LEDGER_KINDS } from '../../shared/domain.js';
import { objectIdSchema, ymdSchema } from '../../shared/schemas.js';
import { badRequest } from '../http/errors.js';

/**
 * Filtros del historial. Se construyen EXPLÍCITAMENTE campo por campo
 * (nunca se reutiliza un objeto JSON del cliente como consulta MongoDB).
 */
export const transactionsQuerySchema = z.strictObject({
  from: ymdSchema.optional(),
  to: ymdSchema.optional(),
  accountId: objectIdSchema.optional(),
  categoryId: objectIdSchema.optional(),
  kind: z
    .string()
    .max(200)
    .optional()
    .transform((v) => (v ? v.split(',').filter(Boolean) : undefined))
    .pipe(z.array(z.enum(LEDGER_KINDS)).max(LEDGER_KINDS.length).optional()),
  q: z.string().trim().max(100).optional(),
  status: z.enum(['active', 'all']).optional(),
  debtId: objectIdSchema.optional(),
  goalId: objectIdSchema.optional(),
  cursor: z.string().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
});
export type TransactionsQuery = z.infer<typeof transactionsQuerySchema>;

export function parseTransactionsQuery(params: URLSearchParams): TransactionsQuery {
  const obj: Record<string, string> = {};
  for (const [k, v] of params) {
    if (k in obj) throw badRequest(`Parámetro repetido: ${k}`);
    obj[k] = v;
  }
  return transactionsQuerySchema.parse(obj);
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function buildTransactionsFilter(ownerId: string, q: TransactionsQuery): Filter<LedgerEventDoc> {
  const and: Filter<LedgerEventDoc>[] = [{ ownerId }];
  if (q.status !== 'all') and.push({ status: 'active' });
  if (q.from || q.to) {
    const range: { $gte?: string; $lte?: string } = {};
    if (q.from) range.$gte = q.from;
    if (q.to) range.$lte = q.to;
    and.push({ effectiveDate: range });
  }
  if (q.accountId) {
    const id = new ObjectId(q.accountId);
    and.push({ $or: [{ accountId: id }, { fromAccountId: id }, { toAccountId: id }] });
  }
  if (q.categoryId) and.push({ categoryId: new ObjectId(q.categoryId) });
  if (q.debtId) and.push({ debtId: new ObjectId(q.debtId) });
  if (q.goalId) and.push({ savingsGoalId: new ObjectId(q.goalId) });
  if (q.kind && q.kind.length > 0) and.push({ kind: { $in: q.kind } });
  if (q.q) and.push({ note: { $regex: escapeRegex(q.q), $options: 'i' } });
  return { $and: and };
}

export function encodeCursor(effectiveDate: string, id: ObjectId): string {
  return Buffer.from(`${effectiveDate}|${id.toHexString()}`, 'utf8').toString('base64url');
}

export function cursorFilter(cursor: string): Filter<LedgerEventDoc> {
  const decoded = Buffer.from(cursor, 'base64url').toString('utf8');
  const m = /^(\d{4}-\d{2}-\d{2})\|([a-f0-9]{24})$/.exec(decoded);
  if (!m) throw badRequest('Cursor inválido');
  const date = m[1]!;
  const id = new ObjectId(m[2]!);
  return { $or: [{ effectiveDate: { $lt: date } }, { effectiveDate: date, _id: { $lt: id } }] };
}
