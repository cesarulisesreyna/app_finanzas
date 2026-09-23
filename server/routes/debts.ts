import { ObjectId } from 'mongodb';
import type { Route } from '../http/router.js';
import { withTransaction } from '../db.js';
import type { DebtDoc, RecurringRuleDoc } from '../models.js';
import { requireAccount, requireDebt, toObjectId } from '../repositories/common.js';
import { createDebtPayment, toEventDTO } from '../services/ledger.js';
import { listDebtViews } from '../services/views.js';
import { flag, ownerContext } from './helpers.js';
import { debtCreateSchema, debtPaymentSchema, debtUpdateSchema } from '../../shared/schemas.js';
import { unprocessable } from '../http/errors.js';

export const debtRoutes: Route[] = [
  {
    method: 'GET',
    pattern: '/debts',
    auth: true,
    async handler({ ownerId, query }) {
      const { c, today } = await ownerContext(ownerId);
      const items = await listDebtViews(c, ownerId, today, { includeArchived: flag(query, 'includeArchived') });
      return { data: { items } };
    },
  },
  {
    method: 'POST',
    pattern: '/debts',
    auth: true,
    async handler(ctx) {
      const input = await ctx.body(debtCreateSchema);
      const { c, today } = await ownerContext(ctx.ownerId);
      if ((await c.debts.countDocuments({ ownerId: ctx.ownerId, archivedAt: null })) >= 100) {
        throw unprocessable('Límite de 100 deudas activas');
      }
      if (input.recurring) await requireAccount(c, ctx.ownerId, input.recurring.accountId, { active: true });
      const now = new Date();
      // Dar de alta una deuda NO resta dinero de ninguna cuenta: proviene de gastos previos.
      const debt: DebtDoc = {
        _id: new ObjectId(),
        ownerId: ctx.ownerId,
        name: input.name,
        creditor: input.creditor ?? null,
        originalAmountCents: input.originalAmountCents,
        openingOutstandingCents: input.openingOutstandingCents,
        startDate: input.startDate,
        dueDate: input.dueDate ?? null,
        expectedPaymentCents: input.expectedPaymentCents ?? null,
        frequency: input.frequency ?? null,
        interestNote: input.interestNote ?? null,
        notes: input.notes ?? null,
        archivedAt: null,
        lockVersion: 0,
        createdAt: now,
        updatedAt: now,
      };
      await withTransaction(async (session) => {
        await c.debts.insertOne(debt, { session });
        if (input.recurring && input.expectedPaymentCents && input.frequency) {
          const rule: RecurringRuleDoc = {
            _id: new ObjectId(),
            ownerId: ctx.ownerId,
            name: `Pago ${input.name}`,
            expectedAmountCents: input.expectedPaymentCents,
            amountIsEstimate: false,
            categoryId: null,
            accountId: new ObjectId(input.recurring.accountId),
            frequency: input.frequency,
            startDate: input.recurring.firstDueDate,
            daysOfMonth: input.recurring.daysOfMonth ?? null,
            endDate: input.dueDate ?? null,
            debtId: debt._id,
            notes: null,
            archivedAt: null,
            createdAt: now,
            updatedAt: now,
          };
          await c.recurringRules.insertOne(rule, { session });
        }
      });
      const [view] = await listDebtViews(c, ctx.ownerId, today, { ids: [debt._id] });
      return { status: 201, data: { debt: view } };
    },
  },
  {
    method: 'GET',
    pattern: '/debts/:id',
    auth: true,
    async handler({ ownerId, params }) {
      const { c, today } = await ownerContext(ownerId);
      const debt = await requireDebt(c, ownerId, params.id!);
      const [view] = await listDebtViews(c, ownerId, today, { ids: [debt._id] });
      const payments = await c.ledger
        .find({ ownerId, debtId: debt._id, kind: 'debt_payment' })
        .sort({ effectiveDate: -1, _id: -1 })
        .limit(500)
        .toArray();
      return { data: { debt: { ...view, payments: payments.map(toEventDTO) } } };
    },
  },
  {
    method: 'PATCH',
    pattern: '/debts/:id',
    auth: true,
    async handler(ctx) {
      const input = await ctx.body(debtUpdateSchema);
      const { c, today } = await ownerContext(ctx.ownerId);
      const debt = await requireDebt(c, ctx.ownerId, ctx.params.id!);
      // Los importes financieros (original/pendiente inicial) no se editan: se derivan del libro mayor.
      const set: Partial<DebtDoc> = { updatedAt: new Date() };
      if (input.name !== undefined) set.name = input.name;
      if (input.creditor !== undefined) set.creditor = input.creditor ?? null;
      if (input.dueDate !== undefined) set.dueDate = input.dueDate ?? null;
      if (input.expectedPaymentCents !== undefined) set.expectedPaymentCents = input.expectedPaymentCents ?? null;
      if (input.frequency !== undefined) set.frequency = input.frequency ?? null;
      if (input.interestNote !== undefined) set.interestNote = input.interestNote ?? null;
      if (input.notes !== undefined) set.notes = input.notes ?? null;
      if (input.archived !== undefined) set.archivedAt = input.archived ? new Date() : null;
      await c.debts.updateOne({ _id: debt._id, ownerId: ctx.ownerId }, { $set: set });
      if (input.archived) {
        // Archivar la deuda archiva sus compromisos recurrentes (el historial se conserva).
        await c.recurringRules.updateMany(
          { ownerId: ctx.ownerId, debtId: debt._id, archivedAt: null },
          { $set: { archivedAt: new Date(), updatedAt: new Date() } },
        );
      }
      const [view] = await listDebtViews(c, ctx.ownerId, today, { ids: [debt._id] });
      return { data: { debt: view } };
    },
  },
  {
    method: 'POST',
    pattern: '/debts/:id/payments',
    auth: true,
    async handler(ctx) {
      const input = await ctx.body(debtPaymentSchema);
      const { c, today } = await ownerContext(ctx.ownerId);
      const debtId = toObjectId(ctx.params.id!);
      const { event, replayed } = await createDebtPayment(c, ctx.ownerId, debtId, input, today);
      const [view] = await listDebtViews(c, ctx.ownerId, today, { ids: [debtId] });
      return { status: replayed ? 200 : 201, data: { payment: toEventDTO(event), debt: view, replayed } };
    },
  },
];
