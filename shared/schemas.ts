import { z } from 'zod';
import { ACCOUNT_TYPES, CATEGORY_TYPES, THEMES } from './domain.js';
import { isValidTimeZone, isValidYMD } from './dates.js';
import { MAX_AMOUNT_CENTS } from './money.js';
import { FREQUENCIES } from './recurrence.js';
import { PAY_FREQUENCIES } from './periods.js';

/**
 * Esquemas Zod compartidos por el cliente (formularios) y el servidor
 * (validación obligatoria de cada petición). Todos son estrictos: rechazan
 * campos desconocidos, incluido cualquier `ownerId` enviado por el cliente.
 */

export const objectIdSchema = z.string().regex(/^[a-f0-9]{24}$/, { error: 'Identificador inválido' });

export const ymdSchema = z.string().refine(isValidYMD, { error: 'Fecha inválida (AAAA-MM-DD)' });

export const amountCentsSchema = z
  .number({ error: 'Importe requerido' })
  .int({ error: 'Importe en centavos enteros' })
  .positive({ error: 'El importe debe ser mayor que cero' })
  .max(MAX_AMOUNT_CENTS, { error: 'Importe demasiado grande' });

export const signedCentsSchema = z
  .number()
  .int()
  .min(-MAX_AMOUNT_CENTS, { error: 'Importe fuera de rango' })
  .max(MAX_AMOUNT_CENTS, { error: 'Importe fuera de rango' });

export const nonNegativeCentsSchema = z.number().int().min(0).max(MAX_AMOUNT_CENTS, { error: 'Importe fuera de rango' });

export const idempotencyKeySchema = z
  .string()
  .min(8)
  .max(100)
  .regex(/^[A-Za-z0-9_-]+$/, { error: 'Clave de idempotencia inválida' });

const nameSchema = z.string().trim().min(1, { error: 'Requerido' }).max(60, { error: 'Máximo 60 caracteres' });
const noteSchema = z.string().trim().max(280, { error: 'Máximo 280 caracteres' });
const optionalText = (max: number) => z.string().trim().max(max).nullable().optional();
const dayOfMonth = z.number().int().min(1).max(31);

// ─── Perfil ─────────────────────────────────────────────────────────────────

const payScheduleFields = {
  payFrequency: z.enum(PAY_FREQUENCIES),
  payDays: z.array(dayOfMonth).max(2),
  payAnchorDate: ymdSchema,
};

function checkPayDays(v: { payFrequency?: string; payDays?: number[] }, ctx: z.RefinementCtx) {
  if (v.payFrequency === 'semimonthly' && (v.payDays?.length ?? 0) !== 2) {
    ctx.addIssue({ code: 'custom', path: ['payDays'], message: 'Indica los dos días de cobro' });
  }
  if (v.payFrequency === 'semimonthly' && v.payDays?.length === 2 && v.payDays[0] === v.payDays[1]) {
    ctx.addIssue({ code: 'custom', path: ['payDays'], message: 'Los días de cobro deben ser distintos' });
  }
  if (v.payFrequency === 'monthly' && (v.payDays?.length ?? 0) !== 1) {
    ctx.addIssue({ code: 'custom', path: ['payDays'], message: 'Indica el día de cobro' });
  }
}

export const timeZoneSchema = z.string().min(1).max(64).refine(isValidTimeZone, { error: 'Zona horaria inválida' });

export const profileSetupSchema = z
  .strictObject({
    displayName: nameSchema,
    timeZone: timeZoneSchema,
    ...payScheduleFields,
    savingsTargetPercent: z.number().min(0).max(100),
    payAmountCents: nonNegativeCentsSchema.nullable().optional(),
    autoSalary: z.boolean().optional(),
    initialAccount: z.strictObject({
      name: nameSchema,
      type: z.enum(ACCOUNT_TYPES),
      openingBalanceCents: signedCentsSchema,
    }),
  })
  .superRefine(checkPayDays);
export type ProfileSetupInput = z.infer<typeof profileSetupSchema>;

export const profileUpdateSchema = z
  .strictObject({
    displayName: nameSchema.optional(),
    timeZone: timeZoneSchema.optional(),
    payFrequency: payScheduleFields.payFrequency.optional(),
    payDays: payScheduleFields.payDays.optional(),
    payAnchorDate: ymdSchema.optional(),
    savingsTargetPercent: z.number().min(0).max(100).optional(),
    payAmountCents: nonNegativeCentsSchema.nullable().optional(),
    autoSalary: z.boolean().optional(),
    theme: z.enum(THEMES).optional(),
  })
  .superRefine((v, ctx) => {
    if (v.payFrequency) checkPayDays(v, ctx);
  });
export type ProfileUpdateInput = z.infer<typeof profileUpdateSchema>;

// ─── Cuentas y categorías ───────────────────────────────────────────────────

export const accountCreateSchema = z.strictObject({
  name: nameSchema,
  type: z.enum(ACCOUNT_TYPES),
  openingBalanceCents: signedCentsSchema,
  isDefault: z.boolean().optional(),
});
export type AccountCreateInput = z.infer<typeof accountCreateSchema>;

export const accountUpdateSchema = z.strictObject({
  name: nameSchema.optional(),
  isDefault: z.literal(true).optional(),
  archived: z.boolean().optional(),
});
export type AccountUpdateInput = z.infer<typeof accountUpdateSchema>;

const colorSchema = z.string().regex(/^#[0-9a-fA-F]{6}$/, { error: 'Color inválido' });
const iconSchema = z.string().regex(/^[a-z0-9-]{1,40}$/, { error: 'Ícono inválido' });

export const categoryCreateSchema = z.strictObject({
  type: z.enum(CATEGORY_TYPES),
  name: nameSchema,
  icon: iconSchema.optional(),
  color: colorSchema.optional(),
});
export type CategoryCreateInput = z.infer<typeof categoryCreateSchema>;

export const categoryUpdateSchema = z.strictObject({
  name: nameSchema.optional(),
  icon: iconSchema.optional(),
  color: colorSchema.optional(),
  archived: z.boolean().optional(),
});
export type CategoryUpdateInput = z.infer<typeof categoryUpdateSchema>;

// ─── Movimientos ────────────────────────────────────────────────────────────

export const transactionCreateSchema = z.strictObject({
  kind: z.enum(['income', 'expense']),
  amountCents: amountCentsSchema,
  categoryId: objectIdSchema,
  accountId: objectIdSchema,
  effectiveDate: ymdSchema.optional(),
  note: noteSchema.optional(),
  idempotencyKey: idempotencyKeySchema,
});
export type TransactionCreateInput = z.infer<typeof transactionCreateSchema>;

export const transactionUpdateSchema = z.strictObject({
  amountCents: amountCentsSchema.optional(),
  categoryId: objectIdSchema.optional(),
  accountId: objectIdSchema.optional(),
  effectiveDate: ymdSchema.optional(),
  note: noteSchema.nullable().optional(),
});
export type TransactionUpdateInput = z.infer<typeof transactionUpdateSchema>;

export const transferCreateSchema = z
  .strictObject({
    fromAccountId: objectIdSchema,
    toAccountId: objectIdSchema,
    amountCents: amountCentsSchema,
    effectiveDate: ymdSchema.optional(),
    note: noteSchema.optional(),
    idempotencyKey: idempotencyKeySchema,
  })
  .refine((v) => v.fromAccountId !== v.toAccountId, {
    path: ['toAccountId'],
    error: 'La cuenta de origen y destino deben ser distintas',
  });
export type TransferCreateInput = z.infer<typeof transferCreateSchema>;

export const voidSchema = z.strictObject({
  reason: z.string().trim().max(200).optional(),
});

// ─── Deudas ─────────────────────────────────────────────────────────────────

export const debtCreateSchema = z
  .strictObject({
    name: nameSchema,
    creditor: optionalText(80),
    originalAmountCents: amountCentsSchema,
    openingOutstandingCents: amountCentsSchema,
    startDate: ymdSchema,
    dueDate: ymdSchema.nullable().optional(),
    expectedPaymentCents: amountCentsSchema.nullable().optional(),
    frequency: z.enum(FREQUENCIES).nullable().optional(),
    interestNote: optionalText(120),
    notes: optionalText(280),
    /** Si se indica, crea además un compromiso recurrente vinculado a la deuda. */
    recurring: z
      .strictObject({
        accountId: objectIdSchema,
        firstDueDate: ymdSchema,
        daysOfMonth: z.array(dayOfMonth).max(2).nullable().optional(),
      })
      .nullable()
      .optional(),
  })
  .superRefine((v, ctx) => {
    if (v.openingOutstandingCents > v.originalAmountCents) {
      ctx.addIssue({
        code: 'custom',
        path: ['openingOutstandingCents'],
        message: 'El saldo pendiente no puede ser mayor que el importe original',
      });
    }
    if (v.recurring && (!v.expectedPaymentCents || !v.frequency)) {
      ctx.addIssue({
        code: 'custom',
        path: ['recurring'],
        message: 'Para programar pagos indica monto esperado y frecuencia',
      });
    }
  });
export type DebtCreateInput = z.infer<typeof debtCreateSchema>;

export const debtUpdateSchema = z.strictObject({
  name: nameSchema.optional(),
  creditor: optionalText(80),
  dueDate: ymdSchema.nullable().optional(),
  expectedPaymentCents: amountCentsSchema.nullable().optional(),
  frequency: z.enum(FREQUENCIES).nullable().optional(),
  interestNote: optionalText(120),
  notes: optionalText(280),
  archived: z.boolean().optional(),
});
export type DebtUpdateInput = z.infer<typeof debtUpdateSchema>;

export const debtPaymentSchema = z.strictObject({
  amountCents: amountCentsSchema,
  accountId: objectIdSchema,
  effectiveDate: ymdSchema.optional(),
  note: noteSchema.optional(),
  idempotencyKey: idempotencyKeySchema,
});
export type DebtPaymentInput = z.infer<typeof debtPaymentSchema>;

// ─── Compromisos recurrentes ────────────────────────────────────────────────

const recurringBase = {
  name: nameSchema,
  expectedAmountCents: amountCentsSchema,
  amountIsEstimate: z.boolean().optional(),
  categoryId: objectIdSchema.nullable().optional(),
  accountId: objectIdSchema,
  frequency: z.enum(FREQUENCIES),
  startDate: ymdSchema,
  daysOfMonth: z.array(dayOfMonth).max(2).nullable().optional(),
  endDate: ymdSchema.nullable().optional(),
  debtId: objectIdSchema.nullable().optional(),
  notes: optionalText(280),
};

function checkRecurring(
  v: { frequency?: string; daysOfMonth?: number[] | null; startDate?: string; endDate?: string | null; debtId?: string | null; categoryId?: string | null },
  ctx: z.RefinementCtx,
) {
  if (v.frequency === 'semimonthly' && v.daysOfMonth && v.daysOfMonth.length !== 2) {
    ctx.addIssue({ code: 'custom', path: ['daysOfMonth'], message: 'Indica dos días del mes' });
  }
  if (v.startDate && v.endDate && v.endDate < v.startDate) {
    ctx.addIssue({ code: 'custom', path: ['endDate'], message: 'La fecha final debe ser posterior a la primera' });
  }
}

export const recurringCreateSchema = z
  .strictObject(recurringBase)
  .superRefine((v, ctx) => {
    checkRecurring(v, ctx);
    if (!v.debtId && !v.categoryId) {
      ctx.addIssue({ code: 'custom', path: ['categoryId'], message: 'Selecciona una categoría' });
    }
  });
export type RecurringCreateInput = z.infer<typeof recurringCreateSchema>;

export const recurringUpdateSchema = z
  .strictObject({
    name: recurringBase.name.optional(),
    expectedAmountCents: recurringBase.expectedAmountCents.optional(),
    amountIsEstimate: z.boolean().optional(),
    categoryId: recurringBase.categoryId,
    accountId: recurringBase.accountId.optional(),
    frequency: recurringBase.frequency.optional(),
    startDate: recurringBase.startDate.optional(),
    daysOfMonth: recurringBase.daysOfMonth,
    endDate: recurringBase.endDate,
    notes: recurringBase.notes,
    archived: z.boolean().optional(),
  })
  .superRefine(checkRecurring);
export type RecurringUpdateInput = z.infer<typeof recurringUpdateSchema>;

export const recurringPaySchema = z.strictObject({
  dueDate: ymdSchema,
  amountCents: amountCentsSchema.optional(),
  effectiveDate: ymdSchema.optional(),
  accountId: objectIdSchema.optional(),
  note: noteSchema.optional(),
  idempotencyKey: idempotencyKeySchema,
});
export type RecurringPayInput = z.infer<typeof recurringPaySchema>;

export const recurringSkipSchema = z.strictObject({
  dueDate: ymdSchema,
  undo: z.boolean().optional(),
});

// ─── Ahorro ─────────────────────────────────────────────────────────────────

export const savingsGoalCreateSchema = z.strictObject({
  name: nameSchema,
  targetCents: amountCentsSchema,
  targetDate: ymdSchema.nullable().optional(),
  accountId: objectIdSchema.nullable().optional(),
});
export type SavingsGoalCreateInput = z.infer<typeof savingsGoalCreateSchema>;

export const savingsGoalUpdateSchema = z.strictObject({
  name: nameSchema.optional(),
  targetCents: amountCentsSchema.optional(),
  targetDate: ymdSchema.nullable().optional(),
  accountId: objectIdSchema.nullable().optional(),
  archived: z.boolean().optional(),
});
export type SavingsGoalUpdateInput = z.infer<typeof savingsGoalUpdateSchema>;

export const savingsMoveSchema = z.strictObject({
  amountCents: amountCentsSchema,
  accountId: objectIdSchema,
  effectiveDate: ymdSchema.optional(),
  note: noteSchema.optional(),
  idempotencyKey: idempotencyKeySchema,
});
export type SavingsMoveInput = z.infer<typeof savingsMoveSchema>;
