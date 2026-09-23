import { ObjectId } from 'mongodb';
import type { Route } from '../http/router.js';
import { isDuplicateKeyError, withTransaction } from '../db.js';
import type { CategoryDoc, ProfileDoc } from '../models.js';
import { nameKey } from '../repositories/common.js';
import { cols } from './helpers.js';
import { DEFAULT_CATEGORIES, type ProfileDTO } from '../../shared/domain.js';
import { todayInTimeZone } from '../../shared/dates.js';
import { profileSetupSchema, profileUpdateSchema } from '../../shared/schemas.js';

export function toProfileDTO(p: ProfileDoc): ProfileDTO {
  return {
    displayName: p.displayName,
    currency: p.currency,
    timeZone: p.timeZone,
    payFrequency: p.payFrequency,
    payDays: p.payDays,
    payAnchorDate: p.payAnchorDate,
    savingsTargetPercent: p.savingsTargetPercent,
    payAmountCents: p.payAmountCents ?? null,
    autoSalary: p.autoSalary ?? false,
    theme: p.theme,
    createdAt: p.createdAt.toISOString(),
    updatedAt: p.updatedAt.toISOString(),
  };
}

export const profileRoutes: Route[] = [
  {
    method: 'GET',
    pattern: '/profile',
    auth: true,
    async handler({ ownerId }) {
      const c = await cols();
      const p = await c.profiles.findOne({ ownerId });
      return { data: { profile: p ? toProfileDTO(p) : null } };
    },
  },
  {
    method: 'PUT',
    pattern: '/profile',
    auth: true,
    async handler(ctx) {
      const { ownerId } = ctx;
      const c = await cols();
      const existing = await c.profiles.findOne({ ownerId });

      if (existing) {
        // Editar configuración no reescribe registros históricos.
        const input = await ctx.body(profileUpdateSchema);
        const set: Partial<ProfileDoc> = { updatedAt: new Date() };
        if (input.displayName !== undefined) set.displayName = input.displayName;
        if (input.timeZone !== undefined) set.timeZone = input.timeZone;
        if (input.payFrequency !== undefined) set.payFrequency = input.payFrequency;
        if (input.payDays !== undefined) set.payDays = input.payDays;
        if (input.payAnchorDate !== undefined) set.payAnchorDate = input.payAnchorDate;
        if (input.savingsTargetPercent !== undefined) set.savingsTargetPercent = input.savingsTargetPercent;
        if (input.payAmountCents !== undefined) set.payAmountCents = input.payAmountCents || null;
        if (input.autoSalary !== undefined) {
          set.autoSalary = input.autoSalary;
          // Al activarlo no se suman cobros pasados: solo los que ocurran desde hoy.
          if (input.autoSalary && !existing.autoSalary) set.autoSalarySince = todayInTimeZone(input.timeZone ?? existing.timeZone);
        }
        if (input.theme !== undefined) set.theme = input.theme;
        const updated = await c.profiles.findOneAndUpdate({ ownerId }, { $set: set }, { returnDocument: 'after' });
        return { data: { profile: toProfileDTO(updated!) } };
      }

      // Configuración inicial: perfil + categorías por defecto + cuenta principal, en una transacción.
      const input = await ctx.body(profileSetupSchema);
      const now = new Date();
      const profile: ProfileDoc = {
        ownerId,
        displayName: input.displayName,
        currency: 'MXN',
        timeZone: input.timeZone,
        payFrequency: input.payFrequency,
        payDays: input.payDays,
        payAnchorDate: input.payAnchorDate,
        savingsTargetPercent: input.savingsTargetPercent,
        payAmountCents: input.payAmountCents || null,
        autoSalary: input.autoSalary ?? !!input.payAmountCents,
        // El saldo inicial ya incluye el cobro del periodo actual: se suman los siguientes.
        autoSalarySince: todayInTimeZone(input.timeZone),
        theme: 'system',
        createdAt: now,
        updatedAt: now,
      };
      try {
        await withTransaction(async (session) => {
          await c.profiles.insertOne({ ...profile }, { session });
          const cats: CategoryDoc[] = DEFAULT_CATEGORIES.map((d) => ({
            _id: new ObjectId(),
            ownerId,
            type: d.type,
            name: d.name,
            nameKey: nameKey(d.name),
            icon: d.icon,
            color: d.color,
            archivedAt: null,
            createdAt: now,
            updatedAt: now,
          }));
          await c.categories.insertMany(cats, { session });
          await c.accounts.insertOne(
            {
              _id: new ObjectId(),
              ownerId,
              name: input.initialAccount.name,
              type: input.initialAccount.type,
              openingBalanceCents: input.initialAccount.openingBalanceCents,
              isDefault: true,
              archivedAt: null,
              lockVersion: 0,
              createdAt: now,
              updatedAt: now,
            },
            { session },
          );
        });
      } catch (err) {
        // Doble envío de la configuración: se devuelve el perfil ya creado.
        if (!isDuplicateKeyError(err)) throw err;
      }
      const saved = await c.profiles.findOne({ ownerId });
      return { status: 201, data: { profile: toProfileDTO(saved!) } };
    },
  },
];
