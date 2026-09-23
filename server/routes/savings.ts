import { ObjectId } from 'mongodb';
import type { Route } from '../http/router.js';
import { unprocessable } from '../http/errors.js';
import type { SavingsGoalDoc } from '../models.js';
import { requireAccount, requireGoal } from '../repositories/common.js';
import { reservations } from '../services/balances.js';
import { releaseSavings, reserveSavings, toEventDTO } from '../services/ledger.js';
import { listGoalViews, toGoalDTO } from '../services/views.js';
import { flag, ownerContext } from './helpers.js';
import { savingsGoalCreateSchema, savingsGoalUpdateSchema, savingsMoveSchema } from '../../shared/schemas.js';

async function goalView(c: Awaited<ReturnType<typeof ownerContext>>['c'], ownerId: string, goal: SavingsGoalDoc) {
  const rows = await reservations(c, ownerId, { goalId: goal._id });
  return toGoalDTO(goal, rows);
}

export const savingsRoutes: Route[] = [
  {
    method: 'GET',
    pattern: '/savings/goals',
    auth: true,
    async handler({ ownerId, query }) {
      const { c } = await ownerContext(ownerId);
      return { data: { items: await listGoalViews(c, ownerId, { includeArchived: flag(query, 'includeArchived') }) } };
    },
  },
  {
    method: 'POST',
    pattern: '/savings/goals',
    auth: true,
    async handler(ctx) {
      const input = await ctx.body(savingsGoalCreateSchema);
      const { c } = await ownerContext(ctx.ownerId);
      if ((await c.savingsGoals.countDocuments({ ownerId: ctx.ownerId, archivedAt: null })) >= 50) {
        throw unprocessable('Límite de 50 metas activas');
      }
      const account = input.accountId ? await requireAccount(c, ctx.ownerId, input.accountId, { active: true }) : null;
      const now = new Date();
      const goal: SavingsGoalDoc = {
        _id: new ObjectId(),
        ownerId: ctx.ownerId,
        name: input.name,
        targetCents: input.targetCents,
        targetDate: input.targetDate ?? null,
        accountId: account?._id ?? null,
        archivedAt: null,
        lockVersion: 0,
        createdAt: now,
        updatedAt: now,
      };
      await c.savingsGoals.insertOne(goal);
      return { status: 201, data: { goal: toGoalDTO(goal, []) } };
    },
  },
  {
    method: 'PATCH',
    pattern: '/savings/goals/:id',
    auth: true,
    async handler(ctx) {
      const input = await ctx.body(savingsGoalUpdateSchema);
      const { c } = await ownerContext(ctx.ownerId);
      const goal = await requireGoal(c, ctx.ownerId, ctx.params.id!);
      const set: Partial<SavingsGoalDoc> = { updatedAt: new Date() };
      if (input.name !== undefined) set.name = input.name;
      if (input.targetCents !== undefined) set.targetCents = input.targetCents;
      if (input.targetDate !== undefined) set.targetDate = input.targetDate ?? null;
      if (input.accountId !== undefined) {
        set.accountId = input.accountId ? (await requireAccount(c, ctx.ownerId, input.accountId, { active: true }))._id : null;
      }
      if (input.archived === true) {
        const reserved = (await reservations(c, ctx.ownerId, { goalId: goal._id })).reduce((s, r) => s + r.reservedCents, 0);
        if (reserved !== 0) throw unprocessable('Libera lo reservado antes de archivar la meta');
        set.archivedAt = new Date();
      } else if (input.archived === false) {
        set.archivedAt = null;
      }
      const updated = await c.savingsGoals.findOneAndUpdate({ _id: goal._id, ownerId: ctx.ownerId }, { $set: set }, { returnDocument: 'after' });
      return { data: { goal: await goalView(c, ctx.ownerId, updated!) } };
    },
  },
  {
    method: 'POST',
    pattern: '/savings/goals/:id/reserve',
    auth: true,
    async handler(ctx) {
      const input = await ctx.body(savingsMoveSchema);
      const { c, today } = await ownerContext(ctx.ownerId);
      const { event, replayed } = await reserveSavings(c, ctx.ownerId, ctx.params.id!, input, today);
      const goal = await requireGoal(c, ctx.ownerId, ctx.params.id!);
      return { status: replayed ? 200 : 201, data: { event: toEventDTO(event), goal: await goalView(c, ctx.ownerId, goal), replayed } };
    },
  },
  {
    method: 'POST',
    pattern: '/savings/goals/:id/release',
    auth: true,
    async handler(ctx) {
      const input = await ctx.body(savingsMoveSchema);
      const { c, today } = await ownerContext(ctx.ownerId);
      const { event, replayed } = await releaseSavings(c, ctx.ownerId, ctx.params.id!, input, today);
      const goal = await requireGoal(c, ctx.ownerId, ctx.params.id!);
      return { status: replayed ? 200 : 201, data: { event: toEventDTO(event), goal: await goalView(c, ctx.ownerId, goal), replayed } };
    },
  },
];
