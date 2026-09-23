import { ObjectId } from 'mongodb';
import type { Route } from '../http/router.js';
import { badRequest, conflict, unprocessable } from '../http/errors.js';
import type { RecurringRuleDoc } from '../models.js';
import { requireAccount, requireCategory, requireDebt, requireRule } from '../repositories/common.js';
import { listOccurrences, nextDueDates, scheduleOf, toRuleDTO } from '../services/due-dates.js';
import { buildEvent, createDebtPayment, insertIdempotent, toEventDTO } from '../services/ledger.js';
import { flag, ownerContext } from './helpers.js';
import { addDays, diffDays, isValidYMD } from '../../shared/dates.js';
import { occurrenceKey, occurrencesBetween } from '../../shared/recurrence.js';
import {
  recurringCreateSchema,
  recurringPaySchema,
  recurringSkipSchema,
  recurringUpdateSchema,
} from '../../shared/schemas.js';

function assertOccurrence(rule: RecurringRuleDoc, dueDate: string): void {
  const dates = occurrencesBetween(scheduleOf(rule), dueDate, dueDate);
  if (dates.length === 0) throw badRequest('La fecha no corresponde a un vencimiento de este compromiso');
}

export const recurringRoutes: Route[] = [
  {
    method: 'GET',
    pattern: '/recurring',
    auth: true,
    async handler({ ownerId, query }) {
      const { c, today } = await ownerContext(ownerId);
      const filter: Record<string, unknown> = { ownerId };
      if (!flag(query, 'includeArchived')) filter.archivedAt = null;
      const rules = await c.recurringRules.find(filter).sort({ createdAt: 1 }).limit(300).toArray();
      const next = await nextDueDates(c, ownerId, rules, today);
      return { data: { items: rules.map((r) => toRuleDTO(r, next.get(r._id.toHexString()) ?? null)) } };
    },
  },
  {
    method: 'POST',
    pattern: '/recurring',
    auth: true,
    async handler(ctx) {
      const input = await ctx.body(recurringCreateSchema);
      const { c, today } = await ownerContext(ctx.ownerId);
      if ((await c.recurringRules.countDocuments({ ownerId: ctx.ownerId, archivedAt: null })) >= 200) {
        throw unprocessable('Límite de 200 compromisos activos');
      }
      const account = await requireAccount(c, ctx.ownerId, input.accountId, { active: true });
      const debt = input.debtId ? await requireDebt(c, ctx.ownerId, input.debtId) : null;
      // Si está vinculado a deuda, el pago será un abono (no un gasto): no lleva categoría.
      const category = !debt && input.categoryId ? await requireCategory(c, ctx.ownerId, input.categoryId, 'expense', { active: true }) : null;
      const now = new Date();
      const rule: RecurringRuleDoc = {
        _id: new ObjectId(),
        ownerId: ctx.ownerId,
        name: input.name,
        expectedAmountCents: input.expectedAmountCents,
        amountIsEstimate: input.amountIsEstimate ?? false,
        categoryId: category?._id ?? null,
        accountId: account._id,
        frequency: input.frequency,
        startDate: input.startDate,
        daysOfMonth: input.daysOfMonth ?? null,
        endDate: input.endDate ?? null,
        debtId: debt?._id ?? null,
        notes: input.notes ?? null,
        archivedAt: null,
        createdAt: now,
        updatedAt: now,
      };
      await c.recurringRules.insertOne(rule);
      const next = await nextDueDates(c, ctx.ownerId, [rule], today);
      return { status: 201, data: { rule: toRuleDTO(rule, next.get(rule._id.toHexString()) ?? null) } };
    },
  },
  {
    method: 'PATCH',
    pattern: '/recurring/:id',
    auth: true,
    async handler(ctx) {
      const input = await ctx.body(recurringUpdateSchema);
      const { c, today } = await ownerContext(ctx.ownerId);
      const rule = await requireRule(c, ctx.ownerId, ctx.params.id!);
      // Los pagos ya registrados conservan su clave (regla + fecha) y no se reescriben.
      const set: Partial<RecurringRuleDoc> = { updatedAt: new Date() };
      if (input.name !== undefined) set.name = input.name;
      if (input.expectedAmountCents !== undefined) set.expectedAmountCents = input.expectedAmountCents;
      if (input.amountIsEstimate !== undefined) set.amountIsEstimate = input.amountIsEstimate;
      if (input.accountId !== undefined) set.accountId = (await requireAccount(c, ctx.ownerId, input.accountId, { active: true }))._id;
      if (input.categoryId !== undefined && !rule.debtId) {
        set.categoryId = input.categoryId
          ? (await requireCategory(c, ctx.ownerId, input.categoryId, 'expense', { active: true }))._id
          : null;
      }
      if (input.frequency !== undefined) set.frequency = input.frequency;
      if (input.startDate !== undefined) set.startDate = input.startDate;
      if (input.daysOfMonth !== undefined) set.daysOfMonth = input.daysOfMonth ?? null;
      if (input.endDate !== undefined) set.endDate = input.endDate ?? null;
      if (input.notes !== undefined) set.notes = input.notes ?? null;
      if (input.archived !== undefined) set.archivedAt = input.archived ? new Date() : null;
      const merged = { ...rule, ...set };
      if (!merged.debtId && !merged.categoryId) throw badRequest('Selecciona una categoría');
      if (merged.endDate && merged.endDate < merged.startDate) throw badRequest('La fecha final debe ser posterior a la primera');
      const updated = await c.recurringRules.findOneAndUpdate(
        { _id: rule._id, ownerId: ctx.ownerId },
        { $set: set },
        { returnDocument: 'after' },
      );
      const next = await nextDueDates(c, ctx.ownerId, [updated!], today);
      return { data: { rule: toRuleDTO(updated!, next.get(rule._id.toHexString()) ?? null) } };
    },
  },
  {
    method: 'GET',
    pattern: '/recurring/occurrences',
    auth: true,
    async handler({ ownerId, query }) {
      const { c, today } = await ownerContext(ownerId);
      const from = query.get('from') ?? addDays(today, -31);
      const to = query.get('to') ?? addDays(today, 62);
      if (!isValidYMD(from) || !isValidYMD(to) || from > to) throw badRequest('Rango de fechas inválido');
      if (diffDays(to, from) > 400) throw badRequest('El rango máximo es de 400 días');
      const items = await listOccurrences(c, ownerId, { from, to, today, includeArchived: true });
      return { data: { items, today } };
    },
  },
  {
    method: 'POST',
    pattern: '/recurring/:id/pay',
    auth: true,
    async handler(ctx) {
      const input = await ctx.body(recurringPaySchema);
      const { c, today } = await ownerContext(ctx.ownerId);
      const rule = await requireRule(c, ctx.ownerId, ctx.params.id!);
      assertOccurrence(rule, input.dueDate);
      const key = occurrenceKey(rule._id.toHexString(), input.dueDate);
      const skipped = await c.recurringExceptions.findOne({ ownerId: ctx.ownerId, ruleId: rule._id, dueDate: input.dueDate });
      if (skipped) throw conflict('Este vencimiento está omitido; deshaz la omisión para pagarlo', 'OCCURRENCE_SKIPPED');

      const amountCents = input.amountCents ?? rule.expectedAmountCents;
      const accountId = input.accountId ?? rule.accountId.toHexString();
      const effectiveDate = input.effectiveDate ?? today;

      if (rule.debtId) {
        // Cuota de deuda: se registra como ABONO (no como gasto de consumo adicional).
        const { event, replayed } = await createDebtPayment(
          c,
          ctx.ownerId,
          rule.debtId,
          { amountCents, accountId, effectiveDate, note: input.note, idempotencyKey: input.idempotencyKey },
          today,
          { ruleId: rule._id, dueDate: input.dueDate, occurrenceKey: key },
        );
        return { status: replayed ? 200 : 201, data: { payment: toEventDTO(event), replayed } };
      }

      const account = await requireAccount(c, ctx.ownerId, accountId, { active: true });
      if (!rule.categoryId) throw badRequest('El compromiso no tiene categoría');
      const doc = buildEvent(ctx.ownerId, {
        kind: 'expense',
        amountCents,
        effectiveDate,
        accountId: account._id,
        categoryId: rule.categoryId,
        note: input.note ?? rule.name,
        recurringRuleId: rule._id,
        recurringDueDate: input.dueDate,
        recurringOccurrenceKey: key,
        idempotencyKey: input.idempotencyKey,
      });
      // El índice único parcial sobre recurringOccurrenceKey impide un segundo cargo.
      const { event, replayed } = await insertIdempotent(c, ctx.ownerId, doc);
      return { status: replayed ? 200 : 201, data: { payment: toEventDTO(event), replayed } };
    },
  },
  {
    method: 'POST',
    pattern: '/recurring/:id/skip',
    auth: true,
    async handler(ctx) {
      const input = await ctx.body(recurringSkipSchema);
      const { c } = await ownerContext(ctx.ownerId);
      const rule = await requireRule(c, ctx.ownerId, ctx.params.id!);
      assertOccurrence(rule, input.dueDate);
      if (input.undo) {
        await c.recurringExceptions.deleteOne({ ownerId: ctx.ownerId, ruleId: rule._id, dueDate: input.dueDate });
        return { data: { skipped: false } };
      }
      const key = occurrenceKey(rule._id.toHexString(), input.dueDate);
      const paid = await c.ledger.findOne({ ownerId: ctx.ownerId, status: 'active', recurringOccurrenceKey: key });
      if (paid) throw conflict('Este vencimiento ya está pagado; anula el pago si necesitas omitirlo', 'OCCURRENCE_ALREADY_PAID');
      // Omitir no crea ningún movimiento financiero.
      await c.recurringExceptions.updateOne(
        { ownerId: ctx.ownerId, ruleId: rule._id, dueDate: input.dueDate },
        { $setOnInsert: { _id: new ObjectId(), status: 'skipped', createdAt: new Date() } },
        { upsert: true },
      );
      return { data: { skipped: true } };
    },
  },
];
