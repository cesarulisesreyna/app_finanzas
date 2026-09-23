import type { ObjectId } from 'mongodb';
import type { AccountType, CategoryType, LedgerKind, Theme } from '../shared/domain.js';
import type { Frequency } from '../shared/recurrence.js';
import type { PayFrequency } from '../shared/periods.js';

/**
 * Documentos MongoDB. Todos llevan `ownerId` (id de usuario de Clerk obtenido
 * de la sesión verificada en el servidor). Importes: enteros en centavos MXN.
 * Fechas de calendario: 'YYYY-MM-DD' en la zona financiera del usuario.
 * Instantes (createdAt, voidedAt…): Date (UTC).
 */

export interface ProfileDoc {
  _id?: ObjectId;
  ownerId: string;
  displayName: string;
  currency: 'MXN';
  timeZone: string;
  payFrequency: PayFrequency;
  payDays: number[];
  payAnchorDate: string;
  savingsTargetPercent: number;
  /** Monto neto esperado por cada cobro (previsión; no es un ingreso registrado). */
  payAmountCents?: number | null;
  /** Sumar el sueldo automáticamente cada día de cobro. */
  autoSalary?: boolean;
  /** Solo se suman cobros con fecha POSTERIOR a este día (alta o activación). */
  autoSalarySince?: string | null;
  theme: Theme;
  createdAt: Date;
  updatedAt: Date;
}

export interface AccountDoc {
  _id: ObjectId;
  ownerId: string;
  name: string;
  type: AccountType;
  openingBalanceCents: number;
  isDefault: boolean;
  archivedAt: Date | null;
  /** Se incrementa dentro de transacciones que validan reservas sobre la cuenta. */
  lockVersion: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface CategoryDoc {
  _id: ObjectId;
  ownerId: string;
  type: CategoryType;
  name: string;
  /** Nombre normalizado para unicidad (minúsculas, sin acentos). */
  nameKey: string;
  icon: string;
  color: string;
  archivedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

/**
 * Libro mayor: fuente única de verdad del dinero y las reservas.
 * Un documento = una operación de negocio completa (p. ej. una transferencia
 * contiene origen y destino), de modo que su inserción es atómica.
 */
export interface LedgerEventDoc {
  _id: ObjectId;
  ownerId: string;
  kind: LedgerKind;
  amountCents: number;
  effectiveDate: string;
  accountId: ObjectId | null;
  fromAccountId: ObjectId | null;
  toAccountId: ObjectId | null;
  categoryId: ObjectId | null;
  note: string | null;
  debtId: ObjectId | null;
  recurringRuleId: ObjectId | null;
  /** `${ruleId}:${dueDate}` – único entre eventos activos (índice parcial). */
  recurringOccurrenceKey: string | null;
  recurringDueDate: string | null;
  savingsGoalId: ObjectId | null;
  idempotencyKey: string | null;
  status: 'active' | 'voided';
  voidedAt: Date | null;
  voidReason: string | null;
  voidedBy: string | null;
  createdBy: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface DebtDoc {
  _id: ObjectId;
  ownerId: string;
  name: string;
  creditor: string | null;
  originalAmountCents: number;
  /** Saldo pendiente al darla de alta. El actual se deriva del libro mayor. */
  openingOutstandingCents: number;
  startDate: string;
  dueDate: string | null;
  expectedPaymentCents: number | null;
  frequency: Frequency | null;
  interestNote: string | null;
  notes: string | null;
  archivedAt: Date | null;
  /** Punto de conflicto para serializar abonos concurrentes en transacciones. */
  lockVersion: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface RecurringRuleDoc {
  _id: ObjectId;
  ownerId: string;
  name: string;
  expectedAmountCents: number;
  amountIsEstimate: boolean;
  categoryId: ObjectId | null;
  accountId: ObjectId;
  frequency: Frequency;
  startDate: string;
  daysOfMonth: number[] | null;
  endDate: string | null;
  debtId: ObjectId | null;
  notes: string | null;
  archivedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface RecurringExceptionDoc {
  _id: ObjectId;
  ownerId: string;
  ruleId: ObjectId;
  dueDate: string;
  status: 'skipped';
  createdAt: Date;
}

export interface SavingsGoalDoc {
  _id: ObjectId;
  ownerId: string;
  name: string;
  targetCents: number;
  targetDate: string | null;
  accountId: ObjectId | null;
  archivedAt: Date | null;
  lockVersion: number;
  createdAt: Date;
  updatedAt: Date;
}
