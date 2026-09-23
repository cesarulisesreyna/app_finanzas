import type { Frequency, OccurrenceStatus } from './recurrence.js';
import type { PayFrequency } from './periods.js';

export const ACCOUNT_TYPES = ['cash', 'debit', 'payroll', 'savings'] as const;
export type AccountType = (typeof ACCOUNT_TYPES)[number];
export const ACCOUNT_TYPE_LABELS: Record<AccountType, string> = {
  cash: 'Efectivo',
  debit: 'Débito',
  payroll: 'Nómina',
  savings: 'Ahorro',
};

export const CATEGORY_TYPES = ['expense', 'income'] as const;
export type CategoryType = (typeof CATEGORY_TYPES)[number];

export const LEDGER_KINDS = [
  'income',
  'expense',
  'transfer',
  'debt_payment',
  'savings_reserve',
  'savings_release',
] as const;
export type LedgerKind = (typeof LEDGER_KINDS)[number];

export const LEDGER_KIND_LABELS: Record<LedgerKind, string> = {
  income: 'Ingreso',
  expense: 'Gasto',
  transfer: 'Transferencia',
  debt_payment: 'Abono a deuda',
  savings_reserve: 'Reserva de ahorro',
  savings_release: 'Liberación de ahorro',
};

export const THEMES = ['system', 'light', 'dark'] as const;
export type Theme = (typeof THEMES)[number];

export interface DefaultCategory {
  type: CategoryType;
  name: string;
  icon: string;
  color: string;
}

export const DEFAULT_CATEGORIES: DefaultCategory[] = [
  { type: 'expense', name: 'Alimentación', icon: 'utensils', color: '#f97316' },
  { type: 'expense', name: 'Transporte', icon: 'bus', color: '#0ea5e9' },
  { type: 'expense', name: 'Gasolina', icon: 'fuel', color: '#eab308' },
  { type: 'expense', name: 'Vivienda', icon: 'home', color: '#8b5cf6' },
  { type: 'expense', name: 'Servicios', icon: 'plug', color: '#14b8a6' },
  { type: 'expense', name: 'Compras', icon: 'shopping-bag', color: '#ec4899' },
  { type: 'expense', name: 'Entretenimiento', icon: 'film', color: '#6366f1' },
  { type: 'expense', name: 'Salud', icon: 'heart-pulse', color: '#ef4444' },
  { type: 'expense', name: 'Educación', icon: 'graduation-cap', color: '#22c55e' },
  { type: 'expense', name: 'Otros', icon: 'circle-ellipsis', color: '#64748b' },
  { type: 'income', name: 'Sueldo', icon: 'briefcase', color: '#16a34a' },
  { type: 'income', name: 'Extras', icon: 'sparkles', color: '#84cc16' },
  { type: 'income', name: 'Ventas', icon: 'store', color: '#0891b2' },
  { type: 'income', name: 'Reembolso', icon: 'undo-2', color: '#a855f7' },
  { type: 'income', name: 'Otros', icon: 'circle-ellipsis', color: '#64748b' },
];

// ─── DTOs (JSON que devuelve la API) ────────────────────────────────────────

export interface ProfileDTO {
  displayName: string;
  currency: 'MXN';
  timeZone: string;
  payFrequency: PayFrequency;
  payDays: number[];
  payAnchorDate: string;
  savingsTargetPercent: number;
  payAmountCents: number | null;
  autoSalary: boolean;
  theme: Theme;
  createdAt: string;
  updatedAt: string;
}

export interface AccountDTO {
  id: string;
  name: string;
  type: AccountType;
  openingBalanceCents: number;
  balanceCents: number;
  reservedCents: number;
  isDefault: boolean;
  archivedAt: string | null;
}

export interface CategoryDTO {
  id: string;
  type: CategoryType;
  name: string;
  icon: string;
  color: string;
  archivedAt: string | null;
}

export interface LedgerEventDTO {
  id: string;
  kind: LedgerKind;
  amountCents: number;
  effectiveDate: string;
  accountId: string | null;
  fromAccountId: string | null;
  toAccountId: string | null;
  categoryId: string | null;
  note: string | null;
  debtId: string | null;
  recurringRuleId: string | null;
  recurringOccurrenceKey: string | null;
  savingsGoalId: string | null;
  status: 'active' | 'voided';
  voidedAt: string | null;
  voidReason: string | null;
  createdAt: string;
  updatedAt: string;
  /** true si es un ingreso/gasto sin vínculos (editable directamente). */
  isOrdinary: boolean;
  /** true si lo creó el sueldo automático. */
  isAuto: boolean;
}

export interface TransactionsPageDTO {
  items: LedgerEventDTO[];
  nextCursor: string | null;
}

export interface DebtDTO {
  id: string;
  name: string;
  creditor: string | null;
  originalAmountCents: number;
  openingOutstandingCents: number;
  paidCents: number;
  outstandingCents: number;
  percentPaid: number;
  isSettled: boolean;
  startDate: string;
  dueDate: string | null;
  expectedPaymentCents: number | null;
  frequency: Frequency | null;
  interestNote: string | null;
  notes: string | null;
  nextDueDate: string | null;
  archivedAt: string | null;
  createdAt: string;
}

export interface DebtDetailDTO extends DebtDTO {
  payments: LedgerEventDTO[];
}

export interface RecurringRuleDTO {
  id: string;
  name: string;
  expectedAmountCents: number;
  amountIsEstimate: boolean;
  categoryId: string | null;
  accountId: string;
  frequency: Frequency;
  startDate: string;
  daysOfMonth: number[] | null;
  endDate: string | null;
  debtId: string | null;
  notes: string | null;
  archivedAt: string | null;
  nextDueDate: string | null;
}

export interface OccurrenceDTO {
  key: string;
  ruleId: string;
  ruleName: string;
  dueDate: string;
  amountCents: number;
  amountIsEstimate: boolean;
  status: OccurrenceStatus;
  accountId: string;
  categoryId: string | null;
  debtId: string | null;
  paymentEventId: string | null;
  paidAmountCents: number | null;
}

export interface SavingsGoalDTO {
  id: string;
  name: string;
  targetCents: number;
  targetDate: string | null;
  accountId: string | null;
  reservedCents: number;
  remainingCents: number;
  percent: number;
  reservedByAccount: { accountId: string; reservedCents: number }[];
  archivedAt: string | null;
}

export interface PayInfoDTO {
  /** Sueldo esperado por cobro (previsión) o null si no se configuró. */
  amountCents: number | null;
  /** Último día de cobro (inicio del periodo actual) y el siguiente. */
  lastPayDate: string;
  nextPayDate: string;
  daysUntilPay: number;
  /** true si ya hay un ingreso «Sueldo» registrado en el periodo de cobro actual. */
  paycheckRegistered: boolean;
  autoSalary: boolean;
  /** Sueldo sumado automáticamente en el periodo actual (para avisar y permitir ajustarlo). */
  autoPaycheck: { eventId: string; amountCents: number; date: string } | null;
  salaryCategoryId: string | null;
  /** Disponible ÷ días hasta el siguiente cobro (0 si el disponible es negativo). */
  dailyAllowanceCents: number;
}

export interface DashboardDTO {
  today: string;
  pay: PayInfoDTO;
  period: { from: string; to: string };
  horizon: { from: string; to: string; nextPayDate: string };
  realBalanceCents: number;
  reservedSavingsCents: number;
  pendingCommitmentsCents: number;
  estimatedCommitmentsCents: number;
  availableCents: number;
  periodIncomeCents: number;
  periodExpenseCents: number;
  periodDebtPaymentsCents: number;
  upcoming: OccurrenceDTO[];
  goals: SavingsGoalDTO[];
  accounts: AccountDTO[];
}

export interface ReportDTO {
  period: { from: string; to: string };
  incomeCents: number;
  expenseCents: number;
  debtPaymentsCents: number;
  transfersCents: number;
  savingsReservedNetCents: number;
  reservedSavingsTotalCents: number;
  expensesByCategory: { categoryId: string | null; name: string; color: string; amountCents: number }[];
  incomeByCategory: { categoryId: string | null; name: string; color: string; amountCents: number }[];
  expenseSeries: { bucket: string; amountCents: number }[];
  seriesGranularity: 'day' | 'month';
  debts: { id: string; name: string; outstandingCents: number; paidInPeriodCents: number }[];
}

export interface ApiErrorBody {
  error: { code: string; message: string; details?: unknown };
}
