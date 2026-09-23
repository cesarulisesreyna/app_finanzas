import { ObjectId, type ClientSession } from 'mongodb';
import type { Collections } from '../db.js';
import { isDuplicateKeyError, withTransaction } from '../db.js';
import { conflict, notFound, unprocessable } from '../http/errors.js';
import type { LedgerEventDoc } from '../models.js';
import { idStr, iso, requireAccount, requireCategory, requireDebt, requireGoal, toObjectId } from '../repositories/common.js';
import { accountBalance, debtPaidTotals, reservations } from './balances.js';
import type { LedgerEventDTO, LedgerKind } from '../../shared/domain.js';
import { formatMXN } from '../../shared/money.js';
import type {
  DebtPaymentInput,
  SavingsMoveInput,
  TransactionCreateInput,
  TransactionUpdateInput,
  TransferCreateInput,
} from '../../shared/schemas.js';

export interface WriteResult {
  event: LedgerEventDoc;
  /** true si la clave de idempotencia ya existía y se devolvió el evento original. */
  replayed: boolean;
}

export function isOrdinary(e: Pick<LedgerEventDoc, 'kind' | 'debtId' | 'recurringOccurrenceKey' | 'savingsGoalId'>): boolean {
  return (e.kind === 'income' || e.kind === 'expense') && !e.debtId && !e.recurringOccurrenceKey && !e.savingsGoalId;
}

export function toEventDTO(e: LedgerEventDoc): LedgerEventDTO {
  return {
    id: e._id.toHexString(),
    kind: e.kind,
    amountCents: e.amountCents,
    effectiveDate: e.effectiveDate,
    accountId: idStr(e.accountId),
    fromAccountId: idStr(e.fromAccountId),
    toAccountId: idStr(e.toAccountId),
    categoryId: idStr(e.categoryId),
    note: e.note,
    debtId: idStr(e.debtId),
    recurringRuleId: idStr(e.recurringRuleId),
    recurringOccurrenceKey: e.recurringOccurrenceKey,
    savingsGoalId: idStr(e.savingsGoalId),
    status: e.status,
    voidedAt: iso(e.voidedAt),
    voidReason: e.voidReason,
    createdAt: e.createdAt.toISOString(),
    updatedAt: e.updatedAt.toISOString(),
    isOrdinary: isOrdinary(e),
    isAuto: e.idempotencyKey?.startsWith('autosalary-') ?? false,
  };
}

type EventFields = Partial<Omit<LedgerEventDoc, '_id' | 'ownerId' | 'kind' | 'amountCents' | 'effectiveDate'>> & {
  kind: LedgerKind;
  amountCents: number;
  effectiveDate: string;
};

export function buildEvent(ownerId: string, f: EventFields): LedgerEventDoc {
  const now = new Date();
  return {
    _id: new ObjectId(),
    ownerId,
    kind: f.kind,
    amountCents: f.amountCents,
    effectiveDate: f.effectiveDate,
    accountId: f.accountId ?? null,
    fromAccountId: f.fromAccountId ?? null,
    toAccountId: f.toAccountId ?? null,
    categoryId: f.categoryId ?? null,
    note: f.note?.trim() ? f.note.trim() : null,
    debtId: f.debtId ?? null,
    recurringRuleId: f.recurringRuleId ?? null,
    recurringOccurrenceKey: f.recurringOccurrenceKey ?? null,
    recurringDueDate: f.recurringDueDate ?? null,
    savingsGoalId: f.savingsGoalId ?? null,
    idempotencyKey: f.idempotencyKey ?? null,
    status: 'active',
    voidedAt: null,
    voidReason: null,
    voidedBy: null,
    createdBy: ownerId,
    createdAt: now,
    updatedAt: now,
  };
}

/** Devuelve el evento previo con la misma clave, validando que sea la misma acción. */
async function findReplay(c: Collections, ownerId: string, doc: LedgerEventDoc): Promise<LedgerEventDoc | null> {
  if (!doc.idempotencyKey) return null;
  const existing = await c.ledger.findOne({ ownerId, idempotencyKey: doc.idempotencyKey });
  if (!existing) return null;
  if (existing.kind !== doc.kind || existing.amountCents !== doc.amountCents) {
    throw conflict('La clave de idempotencia ya se usó para otra operación', 'IDEMPOTENCY_MISMATCH');
  }
  return existing;
}

async function handleDuplicate(c: Collections, ownerId: string, doc: LedgerEventDoc, err: unknown): Promise<WriteResult> {
  if (isDuplicateKeyError(err)) {
    const pattern = err.keyPattern ?? {};
    if ('idempotencyKey' in pattern || /idempotency/.test(err.message)) {
      const replay = await findReplay(c, ownerId, doc);
      if (replay) return { event: replay, replayed: true };
    }
    if ('recurringOccurrenceKey' in pattern || /occurrence/.test(err.message)) {
      throw conflict('Este vencimiento ya está registrado como pagado', 'OCCURRENCE_ALREADY_PAID');
    }
  }
  throw err;
}

/**
 * Inserta un evento de un solo documento con idempotencia. Si la clave ya
 * existe devuelve el evento original (reintento/doble clic) sin duplicar.
 */
export async function insertIdempotent(c: Collections, ownerId: string, doc: LedgerEventDoc): Promise<WriteResult> {
  const replay = await findReplay(c, ownerId, doc);
  if (replay) return { event: replay, replayed: true };
  try {
    await c.ledger.insertOne(doc);
    return { event: doc, replayed: false };
  } catch (err) {
    return handleDuplicate(c, ownerId, doc, err);
  }
}

/** Igual que `insertIdempotent`, pero la validación + inserción ocurren en una transacción. */
export async function insertInTransaction(
  c: Collections,
  ownerId: string,
  doc: LedgerEventDoc,
  validate: (session: ClientSession) => Promise<void>,
): Promise<WriteResult> {
  const replay = await findReplay(c, ownerId, doc);
  if (replay) return { event: replay, replayed: true };
  try {
    await withTransaction(async (session) => {
      await validate(session);
      await c.ledger.insertOne(doc, { session });
    });
    return { event: doc, replayed: false };
  } catch (err) {
    return handleDuplicate(c, ownerId, doc, err);
  }
}

// ─── Operaciones ordinarias ─────────────────────────────────────────────────

export async function createOrdinary(
  c: Collections,
  ownerId: string,
  input: TransactionCreateInput,
  today: string,
): Promise<WriteResult> {
  const account = await requireAccount(c, ownerId, input.accountId, { active: true });
  const category = await requireCategory(c, ownerId, input.categoryId, input.kind, { active: true });
  const doc = buildEvent(ownerId, {
    kind: input.kind,
    amountCents: input.amountCents,
    effectiveDate: input.effectiveDate ?? today,
    accountId: account._id,
    categoryId: category._id,
    note: input.note ?? null,
    idempotencyKey: input.idempotencyKey,
  });
  return insertIdempotent(c, ownerId, doc);
}

export async function updateOrdinary(
  c: Collections,
  ownerId: string,
  eventId: string,
  input: TransactionUpdateInput,
): Promise<LedgerEventDoc> {
  const _id = toObjectId(eventId);
  const event = await c.ledger.findOne({ _id, ownerId });
  if (!event) throw notFound('Movimiento no encontrado');
  if (event.status !== 'active') throw conflict('El movimiento está anulado');
  if (!isOrdinary(event)) {
    throw conflict('Este movimiento está vinculado a una deuda, pago o meta: anúlalo y vuelve a registrarlo', 'LINKED_EVENT');
  }
  const set: Partial<LedgerEventDoc> = { updatedAt: new Date() };
  if (input.amountCents !== undefined) set.amountCents = input.amountCents;
  if (input.effectiveDate !== undefined) set.effectiveDate = input.effectiveDate;
  if (input.note !== undefined) set.note = input.note?.trim() ? input.note.trim() : null;
  if (input.accountId !== undefined) set.accountId = (await requireAccount(c, ownerId, input.accountId, { active: true }))._id;
  if (input.categoryId !== undefined) {
    set.categoryId = (await requireCategory(c, ownerId, input.categoryId, event.kind as 'income' | 'expense', { active: true }))._id;
  }
  // Actualización condicional: si otra petición lo anuló entretanto, no se modifica.
  const updated = await c.ledger.findOneAndUpdate(
    { _id, ownerId, status: 'active' },
    { $set: set },
    { returnDocument: 'after' },
  );
  if (!updated) throw conflict('El movimiento cambió mientras se editaba; recarga e intenta de nuevo');
  return updated;
}

export async function createTransfer(
  c: Collections,
  ownerId: string,
  input: TransferCreateInput,
  today: string,
): Promise<WriteResult> {
  const from = await requireAccount(c, ownerId, input.fromAccountId, { active: true });
  const to = await requireAccount(c, ownerId, input.toAccountId, { active: true });
  if (from._id.equals(to._id)) throw unprocessable('La cuenta de origen y destino deben ser distintas');
  // Un único documento con origen y destino: la transferencia es atómica.
  const doc = buildEvent(ownerId, {
    kind: 'transfer',
    amountCents: input.amountCents,
    effectiveDate: input.effectiveDate ?? today,
    fromAccountId: from._id,
    toAccountId: to._id,
    note: input.note ?? null,
    idempotencyKey: input.idempotencyKey,
  });
  return insertIdempotent(c, ownerId, doc);
}

// ─── Deudas ─────────────────────────────────────────────────────────────────

/**
 * Abono a deuda. Dentro de una transacción se incrementa `lockVersion` de la
 * deuda ANTES de leer lo abonado: dos abonos concurrentes escriben el mismo
 * documento, MongoDB detecta el conflicto de escritura y `withTransaction`
 * reintenta el segundo, que ya ve el primer abono. Así nunca se sobrepasa el
 * saldo pendiente.
 */
export async function createDebtPayment(
  c: Collections,
  ownerId: string,
  debtId: string | ObjectId,
  input: DebtPaymentInput,
  today: string,
  link: { ruleId: ObjectId; dueDate: string; occurrenceKey: string } | null = null,
): Promise<WriteResult> {
  const debt = await requireDebt(c, ownerId, debtId);
  const account = await requireAccount(c, ownerId, input.accountId, { active: true });
  const doc = buildEvent(ownerId, {
    kind: 'debt_payment',
    amountCents: input.amountCents,
    effectiveDate: input.effectiveDate ?? today,
    accountId: account._id,
    debtId: debt._id,
    note: input.note ?? null,
    idempotencyKey: input.idempotencyKey,
    recurringRuleId: link?.ruleId ?? null,
    recurringDueDate: link?.dueDate ?? null,
    recurringOccurrenceKey: link?.occurrenceKey ?? null,
  });
  return insertInTransaction(c, ownerId, doc, async (session) => {
    const locked = await c.debts.findOneAndUpdate(
      { _id: debt._id, ownerId },
      { $inc: { lockVersion: 1 }, $set: { updatedAt: new Date() } },
      { session, returnDocument: 'after' },
    );
    if (!locked) throw notFound('Deuda no encontrada');
    if (locked.archivedAt) throw unprocessable('La deuda está archivada; restáurala para registrar abonos', 'DEBT_ARCHIVED');
    const paid = (await debtPaidTotals(c, ownerId, { debtIds: [locked._id], session })).get(locked._id.toHexString()) ?? 0;
    const outstanding = locked.openingOutstandingCents - paid;
    if (outstanding <= 0) throw unprocessable('La deuda ya está liquidada', 'DEBT_SETTLED');
    if (input.amountCents > outstanding) {
      throw unprocessable(`El abono excede el saldo pendiente (${formatMXN(outstanding)})`, 'OVERPAYMENT');
    }
  });
}

// ─── Ahorro ─────────────────────────────────────────────────────────────────

/**
 * Reserva: no mueve dinero real. Se valida que la cuenta tenga saldo no
 * reservado suficiente, serializando por cuenta con `lockVersion`.
 */
export async function reserveSavings(
  c: Collections,
  ownerId: string,
  goalId: string,
  input: SavingsMoveInput,
  today: string,
): Promise<WriteResult> {
  const goal = await requireGoal(c, ownerId, goalId);
  if (goal.archivedAt) throw unprocessable('La meta está archivada');
  const account = await requireAccount(c, ownerId, input.accountId, { active: true });
  const doc = buildEvent(ownerId, {
    kind: 'savings_reserve',
    amountCents: input.amountCents,
    effectiveDate: input.effectiveDate ?? today,
    accountId: account._id,
    savingsGoalId: goal._id,
    note: input.note ?? null,
    idempotencyKey: input.idempotencyKey,
  });
  return insertInTransaction(c, ownerId, doc, async (session) => {
    await assertUnreservedAvailable(c, ownerId, account._id, input.amountCents, session);
  });
}

export async function releaseSavings(
  c: Collections,
  ownerId: string,
  goalId: string,
  input: SavingsMoveInput,
  today: string,
): Promise<WriteResult> {
  const goal = await requireGoal(c, ownerId, goalId);
  const account = await requireAccount(c, ownerId, input.accountId);
  const doc = buildEvent(ownerId, {
    kind: 'savings_release',
    amountCents: input.amountCents,
    effectiveDate: input.effectiveDate ?? today,
    accountId: account._id,
    savingsGoalId: goal._id,
    note: input.note ?? null,
    idempotencyKey: input.idempotencyKey,
  });
  return insertInTransaction(c, ownerId, doc, async (session) => {
    await assertGoalReserved(c, ownerId, goal._id, account._id, input.amountCents, session);
  });
}

async function assertUnreservedAvailable(
  c: Collections,
  ownerId: string,
  accountId: ObjectId,
  amountCents: number,
  session: ClientSession,
): Promise<void> {
  const locked = await c.accounts.findOneAndUpdate(
    { _id: accountId, ownerId },
    { $inc: { lockVersion: 1 } },
    { session, returnDocument: 'after' },
  );
  if (!locked) throw notFound('Cuenta no encontrada');
  const balance = await accountBalance(c, ownerId, locked, session);
  const reserved = (await reservations(c, ownerId, { accountId, session })).reduce((s, r) => s + r.reservedCents, 0);
  const usable = balance - reserved;
  if (amountCents > usable) {
    throw unprocessable(
      usable > 0
        ? `Solo puedes reservar hasta ${formatMXN(usable)} de esta cuenta`
        : 'La cuenta no tiene saldo sin reservar',
      'INSUFFICIENT_UNRESERVED',
    );
  }
}

async function assertGoalReserved(
  c: Collections,
  ownerId: string,
  goalId: ObjectId,
  accountId: ObjectId,
  amountCents: number,
  session: ClientSession,
): Promise<void> {
  const locked = await c.savingsGoals.findOneAndUpdate(
    { _id: goalId, ownerId },
    { $inc: { lockVersion: 1 } },
    { session, returnDocument: 'after' },
  );
  if (!locked) throw notFound('Meta no encontrada');
  const reserved = (await reservations(c, ownerId, { goalId, accountId, session })).reduce((s, r) => s + r.reservedCents, 0);
  if (amountCents > reserved) {
    throw unprocessable(`Solo hay ${formatMXN(Math.max(0, reserved))} reservados en esa cuenta para esta meta`, 'INSUFFICIENT_RESERVED');
  }
}

// ─── Anulación ──────────────────────────────────────────────────────────────

/**
 * Anulación lógica (auditable). La actualización es condicional sobre
 * `status: 'active'`, por lo que dos anulaciones simultáneas no se duplican.
 * Las anulaciones que podrían dejar reservas negativas se validan en transacción.
 */
export async function voidEvent(
  c: Collections,
  ownerId: string,
  eventId: string,
  reason: string | undefined,
): Promise<LedgerEventDoc> {
  const _id = toObjectId(eventId);
  const event = await c.ledger.findOne({ _id, ownerId });
  if (!event) throw notFound('Movimiento no encontrado');
  if (event.status === 'voided') return event; // idempotente

  const update = {
    $set: {
      status: 'voided' as const,
      voidedAt: new Date(),
      voidReason: reason?.trim() ? reason.trim() : null,
      voidedBy: ownerId,
      updatedAt: new Date(),
    },
  };

  if (event.kind === 'savings_reserve' && event.savingsGoalId && event.accountId) {
    await withTransaction(async (session) => {
      await assertGoalReserved(c, ownerId, event.savingsGoalId!, event.accountId!, event.amountCents, session);
      await c.ledger.updateOne({ _id, ownerId, status: 'active' }, update, { session });
    });
  } else if (event.kind === 'savings_release' && event.accountId) {
    await withTransaction(async (session) => {
      await assertUnreservedAvailable(c, ownerId, event.accountId!, event.amountCents, session);
      await c.ledger.updateOne({ _id, ownerId, status: 'active' }, update, { session });
    });
  } else if (event.kind === 'debt_payment' && event.debtId) {
    await withTransaction(async (session) => {
      await c.debts.updateOne({ _id: event.debtId!, ownerId }, { $inc: { lockVersion: 1 } }, { session });
      await c.ledger.updateOne({ _id, ownerId, status: 'active' }, update, { session });
    });
  } else {
    await c.ledger.updateOne({ _id, ownerId, status: 'active' }, update);
  }
  const after = await c.ledger.findOne({ _id, ownerId });
  if (!after) throw notFound('Movimiento no encontrado');
  return after;
}
