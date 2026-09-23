import type { Route } from '../http/router.js';
import { createOrdinary, createTransfer, toEventDTO, updateOrdinary, voidEvent } from '../services/ledger.js';
import {
  buildTransactionsFilter,
  cursorFilter,
  encodeCursor,
  parseTransactionsQuery,
} from '../validation/transactions-query.js';
import { cols, colsSynced, ownerContext } from './helpers.js';
import { transactionCreateSchema, transactionUpdateSchema, transferCreateSchema, voidSchema } from '../../shared/schemas.js';

export const transactionRoutes: Route[] = [
  {
    method: 'GET',
    pattern: '/transactions',
    auth: true,
    async handler({ ownerId, query }) {
      const q = parseTransactionsQuery(query);
      const c = await colsSynced(ownerId);
      const limit = q.limit ?? 30;
      const filter = buildTransactionsFilter(ownerId, q);
      const finalFilter = q.cursor ? { $and: [filter, cursorFilter(q.cursor)] } : filter;
      const docs = await c.ledger
        .find(finalFilter)
        .sort({ effectiveDate: -1, _id: -1 })
        .limit(limit + 1)
        .toArray();
      const hasMore = docs.length > limit;
      const page = hasMore ? docs.slice(0, limit) : docs;
      const last = page[page.length - 1];
      return {
        data: {
          items: page.map(toEventDTO),
          nextCursor: hasMore && last ? encodeCursor(last.effectiveDate, last._id) : null,
        },
      };
    },
  },
  {
    method: 'POST',
    pattern: '/transactions',
    auth: true,
    async handler(ctx) {
      const input = await ctx.body(transactionCreateSchema);
      const { c, today } = await ownerContext(ctx.ownerId);
      const { event, replayed } = await createOrdinary(c, ctx.ownerId, input, today);
      return { status: replayed ? 200 : 201, data: { transaction: toEventDTO(event), replayed } };
    },
  },
  {
    method: 'PATCH',
    pattern: '/transactions/:id',
    auth: true,
    async handler(ctx) {
      const input = await ctx.body(transactionUpdateSchema);
      const c = await cols();
      const event = await updateOrdinary(c, ctx.ownerId, ctx.params.id!, input);
      return { data: { transaction: toEventDTO(event) } };
    },
  },
  {
    method: 'POST',
    pattern: '/transactions/:id/void',
    auth: true,
    async handler(ctx) {
      const input = await ctx.body(voidSchema);
      const c = await cols();
      const event = await voidEvent(c, ctx.ownerId, ctx.params.id!, input.reason);
      return { data: { transaction: toEventDTO(event) } };
    },
  },
  {
    method: 'POST',
    pattern: '/transfers',
    auth: true,
    async handler(ctx) {
      const input = await ctx.body(transferCreateSchema);
      const { c, today } = await ownerContext(ctx.ownerId);
      const { event, replayed } = await createTransfer(c, ctx.ownerId, input, today);
      return { status: replayed ? 200 : 201, data: { transaction: toEventDTO(event), replayed } };
    },
  },
];
