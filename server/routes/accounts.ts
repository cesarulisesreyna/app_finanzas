import { ObjectId } from 'mongodb';
import type { Route } from '../http/router.js';
import { isDuplicateKeyError, withTransaction } from '../db.js';
import { conflict, notFound, unprocessable } from '../http/errors.js';
import type { AccountDoc, CategoryDoc } from '../models.js';
import { nameKey, requireAccount, requireProfile, toObjectId } from '../repositories/common.js';
import { accountBalance, reservations } from '../services/balances.js';
import { listAccountViews, toAccountDTO } from '../services/views.js';
import { cols, colsSynced, flag } from './helpers.js';
import type { CategoryDTO } from '../../shared/domain.js';
import {
  accountCreateSchema,
  accountUpdateSchema,
  categoryCreateSchema,
  categoryUpdateSchema,
} from '../../shared/schemas.js';

export function toCategoryDTO(c: CategoryDoc): CategoryDTO {
  return {
    id: c._id.toHexString(),
    type: c.type,
    name: c.name,
    icon: c.icon,
    color: c.color,
    archivedAt: c.archivedAt ? c.archivedAt.toISOString() : null,
  };
}

export const accountRoutes: Route[] = [
  {
    method: 'GET',
    pattern: '/accounts',
    auth: true,
    async handler({ ownerId, query }) {
      const c = await colsSynced(ownerId);
      const items = await listAccountViews(c, ownerId, { includeArchived: flag(query, 'includeArchived') });
      return { data: { items } };
    },
  },
  {
    method: 'POST',
    pattern: '/accounts',
    auth: true,
    async handler(ctx) {
      const { ownerId } = ctx;
      const input = await ctx.body(accountCreateSchema);
      const c = await cols();
      await requireProfile(c, ownerId);
      const count = await c.accounts.countDocuments({ ownerId, archivedAt: null });
      if (count >= 50) throw unprocessable('Límite de 50 cuentas activas');
      const now = new Date();
      const hasDefault = (await c.accounts.countDocuments({ ownerId, isDefault: true, archivedAt: null })) > 0;
      const doc: AccountDoc = {
        _id: new ObjectId(),
        ownerId,
        name: input.name,
        type: input.type,
        openingBalanceCents: input.openingBalanceCents,
        isDefault: input.isDefault === true || !hasDefault,
        archivedAt: null,
        lockVersion: 0,
        createdAt: now,
        updatedAt: now,
      };
      await withTransaction(async (session) => {
        if (doc.isDefault) await c.accounts.updateMany({ ownerId, isDefault: true }, { $set: { isDefault: false } }, { session });
        await c.accounts.insertOne(doc, { session });
      });
      return { status: 201, data: { account: toAccountDTO(doc, 0, 0) } };
    },
  },
  {
    method: 'PATCH',
    pattern: '/accounts/:id',
    auth: true,
    async handler(ctx) {
      const { ownerId } = ctx;
      const input = await ctx.body(accountUpdateSchema);
      const c = await cols();
      const account = await requireAccount(c, ownerId, ctx.params.id!);
      const set: Partial<AccountDoc> = { updatedAt: new Date() };
      if (input.name !== undefined) set.name = input.name;

      if (input.archived === true && !account.archivedAt) {
        // No se borran cuentas: se archivan, y solo sin saldo ni reservas para no ocultar dinero.
        const balance = await accountBalance(c, ownerId, account);
        if (balance !== 0) throw unprocessable('Transfiere el saldo a otra cuenta antes de archivarla');
        const reserved = (await reservations(c, ownerId, { accountId: account._id })).reduce((s, r) => s + r.reservedCents, 0);
        if (reserved !== 0) throw unprocessable('Libera las reservas de ahorro de esta cuenta antes de archivarla');
        set.archivedAt = new Date();
        set.isDefault = false;
      } else if (input.archived === false) {
        set.archivedAt = null;
      }

      await withTransaction(async (session) => {
        if (input.isDefault === true) {
          if (account.archivedAt && input.archived !== false) throw unprocessable('Una cuenta archivada no puede ser predeterminada');
          await c.accounts.updateMany({ ownerId, isDefault: true }, { $set: { isDefault: false } }, { session });
          set.isDefault = true;
        }
        await c.accounts.updateOne({ _id: account._id, ownerId }, { $set: set }, { session });
        if (set.archivedAt && account.isDefault) {
          // Si se archiva la predeterminada, otra cuenta activa toma su lugar.
          const next = await c.accounts.findOne({ ownerId, archivedAt: null, _id: { $ne: account._id } }, { session });
          if (next) await c.accounts.updateOne({ _id: next._id }, { $set: { isDefault: true } }, { session });
        }
      });
      const items = await listAccountViews(c, ownerId, { includeArchived: true });
      return { data: { account: items.find((a) => a.id === account._id.toHexString()) } };
    },
  },
];

export const categoryRoutes: Route[] = [
  {
    method: 'GET',
    pattern: '/categories',
    auth: true,
    async handler({ ownerId, query }) {
      const c = await cols();
      const filter: Record<string, unknown> = { ownerId };
      if (!flag(query, 'includeArchived')) filter.archivedAt = null;
      const [items, recent] = await Promise.all([
        c.categories.find(filter).sort({ type: 1, createdAt: 1 }).limit(300).toArray(),
        // Categorías usadas recientemente (para la captura rápida).
        c.ledger
          .aggregate<{ _id: ObjectId }>([
            { $match: { ownerId, status: 'active', kind: { $in: ['expense', 'income'] }, categoryId: { $ne: null } } },
            { $sort: { createdAt: -1 } },
            { $limit: 60 },
            { $group: { _id: '$categoryId', last: { $max: '$createdAt' } } },
            { $sort: { last: -1 } },
            { $limit: 8 },
          ])
          .toArray(),
      ]);
      return { data: { items: items.map(toCategoryDTO), recentIds: recent.map((r) => r._id.toHexString()) } };
    },
  },
  {
    method: 'POST',
    pattern: '/categories',
    auth: true,
    async handler(ctx) {
      const { ownerId } = ctx;
      const input = await ctx.body(categoryCreateSchema);
      const c = await cols();
      const count = await c.categories.countDocuments({ ownerId });
      if (count >= 200) throw unprocessable('Límite de 200 categorías');
      const now = new Date();
      const doc: CategoryDoc = {
        _id: new ObjectId(),
        ownerId,
        type: input.type,
        name: input.name,
        nameKey: nameKey(input.name),
        icon: input.icon ?? 'tag',
        color: input.color ?? '#64748b',
        archivedAt: null,
        createdAt: now,
        updatedAt: now,
      };
      try {
        await c.categories.insertOne(doc);
      } catch (err) {
        if (isDuplicateKeyError(err)) throw conflict('Ya existe una categoría con ese nombre');
        throw err;
      }
      return { status: 201, data: { category: toCategoryDTO(doc) } };
    },
  },
  {
    method: 'PATCH',
    pattern: '/categories/:id',
    auth: true,
    async handler(ctx) {
      const { ownerId } = ctx;
      const input = await ctx.body(categoryUpdateSchema);
      const c = await cols();
      const _id = toObjectId(ctx.params.id!);
      const existing = await c.categories.findOne({ _id, ownerId });
      if (!existing) throw notFound('Categoría no encontrada');
      const set: Partial<CategoryDoc> = { updatedAt: new Date() };
      if (input.name !== undefined) {
        set.name = input.name;
        set.nameKey = nameKey(input.name);
      }
      if (input.icon !== undefined) set.icon = input.icon;
      if (input.color !== undefined) set.color = input.color;
      // Archivar no borra referencias históricas.
      if (input.archived !== undefined) set.archivedAt = input.archived ? new Date() : null;
      try {
        const updated = await c.categories.findOneAndUpdate({ _id, ownerId }, { $set: set }, { returnDocument: 'after' });
        return { data: { category: toCategoryDTO(updated!) } };
      } catch (err) {
        if (isDuplicateKeyError(err)) throw conflict('Ya existe una categoría con ese nombre');
        throw err;
      }
    },
  },
];
