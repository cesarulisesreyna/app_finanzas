import type { Collections } from '../db.js';
import type { TransactionsQuery } from '../validation/transactions-query.js';
import { buildTransactionsFilter } from '../validation/transactions-query.js';
import { toEventDTO } from './ledger.js';
import { toProfileDTO } from '../routes/profile.js';
import { toCategoryDTO } from '../routes/accounts.js';
import { toRuleDTO } from './due-dates.js';
import { toDebtDTO, toGoalDTO } from './views.js';
import { debtPaidTotals, reservations } from './balances.js';
import { LEDGER_KIND_LABELS } from '../../shared/domain.js';
import { CSV_BOM, csvCell, csvRow } from '../../shared/csv.js';
import { centsToDecimalString } from '../../shared/money.js';

export const MAX_EXPORT_ROWS = 20_000;
export const BACKUP_FORMAT_VERSION = '1.0';

/** CSV de movimientos filtrados. Fechas ISO; celdas de texto neutralizadas. */
export async function buildCsvExport(c: Collections, ownerId: string, q: TransactionsQuery): Promise<string> {
  const [events, accounts, categories, debts, goals] = await Promise.all([
    c.ledger
      .find(buildTransactionsFilter(ownerId, q))
      .sort({ effectiveDate: -1, _id: -1 })
      .limit(MAX_EXPORT_ROWS)
      .toArray(),
    c.accounts.find({ ownerId }).toArray(),
    c.categories.find({ ownerId }).toArray(),
    c.debts.find({ ownerId }).toArray(),
    c.savingsGoals.find({ ownerId }).toArray(),
  ]);
  const name = <T extends { _id: { toHexString(): string }; name: string }>(list: T[]) =>
    new Map(list.map((x) => [x._id.toHexString(), x.name]));
  const accountName = name(accounts);
  const categoryName = name(categories);
  const debtName = name(debts);
  const goalName = name(goals);
  const lookup = (m: Map<string, string>, id: { toHexString(): string } | null) => (id ? (m.get(id.toHexString()) ?? '') : '');

  const lines = [
    csvRow(
      [
        'fecha',
        'tipo',
        'importe_mxn',
        'cuenta',
        'cuenta_destino',
        'categoria',
        'nota',
        'deuda',
        'meta_ahorro',
        'estado',
        'id',
      ].map((h) => csvCell(h)),
    ),
  ];
  for (const e of events) {
    const account = e.kind === 'transfer' ? lookup(accountName, e.fromAccountId) : lookup(accountName, e.accountId);
    lines.push(
      csvRow([
        csvCell(e.effectiveDate, { raw: true }),
        csvCell(LEDGER_KIND_LABELS[e.kind]),
        csvCell(centsToDecimalString(e.amountCents), { raw: true }),
        csvCell(account),
        csvCell(e.kind === 'transfer' ? lookup(accountName, e.toAccountId) : ''),
        csvCell(lookup(categoryName, e.categoryId)),
        csvCell(e.note ?? ''),
        csvCell(lookup(debtName, e.debtId)),
        csvCell(lookup(goalName, e.savingsGoalId)),
        csvCell(e.status === 'active' ? 'vigente' : 'anulado'),
        csvCell(e._id.toHexString(), { raw: true }),
      ]),
    );
  }
  return CSV_BOM + lines.join('\r\n') + '\r\n';
}

/**
 * Respaldo JSON completo del usuario. Incluye solo datos financieros y de
 * configuración: no contiene contraseñas, sesiones, tokens ni secretos
 * (ninguno se guarda en MongoDB). Tampoco incluye el ownerId.
 */
export async function buildJsonBackup(c: Collections, ownerId: string) {
  const [profile, accounts, categories, events, debts, rules, exceptions, goals, paid, rows] = await Promise.all([
    c.profiles.findOne({ ownerId }),
    c.accounts.find({ ownerId }).toArray(),
    c.categories.find({ ownerId }).toArray(),
    c.ledger.find({ ownerId }).sort({ effectiveDate: 1, _id: 1 }).toArray(),
    c.debts.find({ ownerId }).toArray(),
    c.recurringRules.find({ ownerId }).toArray(),
    c.recurringExceptions.find({ ownerId }).toArray(),
    c.savingsGoals.find({ ownerId }).toArray(),
    debtPaidTotals(c, ownerId),
    reservations(c, ownerId),
  ]);
  return {
    format: 'mis-finanzas-backup',
    formatVersion: BACKUP_FORMAT_VERSION,
    exportedAt: new Date().toISOString(),
    currency: 'MXN',
    amountsIn: 'centavos (enteros)',
    profile: profile ? toProfileDTO(profile) : null,
    accounts: accounts.map((a) => ({
      id: a._id.toHexString(),
      name: a.name,
      type: a.type,
      openingBalanceCents: a.openingBalanceCents,
      isDefault: a.isDefault,
      archivedAt: a.archivedAt?.toISOString() ?? null,
      createdAt: a.createdAt.toISOString(),
    })),
    categories: categories.map(toCategoryDTO),
    ledgerEvents: events.map(toEventDTO),
    debts: debts.map((d) => toDebtDTO(d, paid.get(d._id.toHexString()) ?? 0, null)),
    recurringRules: rules.map((r) => toRuleDTO(r, null)),
    recurringExceptions: exceptions.map((x) => ({ ruleId: x.ruleId.toHexString(), dueDate: x.dueDate, status: x.status })),
    savingsGoals: goals.map((g) => toGoalDTO(g, rows.filter((r) => r.goalId === g._id.toHexString()))),
  };
}
