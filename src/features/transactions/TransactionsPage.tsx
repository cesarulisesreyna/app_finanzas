import { useDeferredValue, useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { ArrowLeftRight, Download, Filter, Landmark, PiggyBank, Plus, Repeat, Search } from 'lucide-react';
import { useAccounts, useCategories, useFinanceMutation, useProfile, useTransactions } from '@/lib/queries';
import { api, downloadFile, errorMessage } from '@/lib/api-client';
import { useOnline } from '@/lib/online';
import { cn, newIdempotencyKey } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Sheet } from '@/components/ui/sheet';
import { Field, Input, Select, Textarea } from '@/components/ui/input';
import { Badge, Card, Empty, ErrorState, Loading, PageHeader } from '@/components/ui/misc';
import { AmountInput, CategoryIcon, Money, useLookups, withFormData } from '@/components/common';
import { useFeedback } from '@/components/feedback';
import { amountField, useQuickEntry } from './QuickEntry';
import { PendingList } from './PendingList';
import { LEDGER_KINDS, LEDGER_KIND_LABELS, type LedgerEventDTO, type LedgerKind } from '@shared/domain';
import { centsToDecimalString, formatMXN, parseAmountToCents } from '@shared/money';
import { formatYMDShort, isValidYMD, todayInTimeZone } from '@shared/dates';

interface Filters {
  q: string;
  kind: '' | LedgerKind;
  accountId: string;
  categoryId: string;
  from: string;
  to: string;
  showVoided: boolean;
}

const EMPTY: Filters = { q: '', kind: '', accountId: '', categoryId: '', from: '', to: '', showVoided: false };

function toParams(f: Filters): URLSearchParams {
  const p = new URLSearchParams();
  if (f.q.trim()) p.set('q', f.q.trim());
  if (f.kind) p.set('kind', f.kind);
  if (f.accountId) p.set('accountId', f.accountId);
  if (f.categoryId) p.set('categoryId', f.categoryId);
  if (f.from) p.set('from', f.from);
  if (f.to) p.set('to', f.to);
  if (f.showVoided) p.set('status', 'all');
  return p;
}

export function TransactionsPage() {
  const quick = useQuickEntry();
  const online = useOnline();
  const { toast } = useFeedback();
  const [filters, setFilters] = useState<Filters>(EMPTY);
  const [showFilters, setShowFilters] = useState(false);
  const [selected, setSelected] = useState<LedgerEventDTO | null>(null);
  const [transfer, setTransfer] = useState(false);
  const deferredQ = useDeferredValue(filters.q);
  const params = toParams({ ...filters, q: deferredQ });
  const paramStr = params.toString();
  const tx = useTransactions(`limit=30${paramStr ? `&${paramStr}` : ''}`);
  const accounts = useAccounts(true);
  const categories = useCategories();
  const { accountMap, categoryMap } = useLookups();

  const items = useMemo(() => tx.data?.pages.flatMap((p) => p.items) ?? [], [tx.data]);
  const grouped = useMemo(() => {
    const map = new Map<string, LedgerEventDTO[]>();
    for (const i of items) map.set(i.effectiveDate, [...(map.get(i.effectiveDate) ?? []), i]);
    return [...map.entries()];
  }, [items]);
  const activeFilters = Object.entries(filters).filter(([k, v]) => k !== 'q' && v).length;

  const exportCsv = async () => {
    try {
      await downloadFile(`/export/csv${paramStr ? `?${paramStr}` : ''}`, 'movimientos.csv');
    } catch (err) {
      toast(errorMessage(err), { tone: 'error' });
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Movimientos"
        actions={
          <>
            <Button onClick={() => quick.open('expense')}>
              <Plus className="h-4 w-4" aria-hidden /> Registrar gasto
            </Button>
            <Button variant="outline" onClick={() => setTransfer(true)} disabled={!online}>
              <ArrowLeftRight className="h-4 w-4" aria-hidden /> Transferir
            </Button>
          </>
        }
      />

      <div className="flex gap-2">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <Input
            aria-label="Buscar en notas"
            placeholder="Buscar en notas…"
            className="pl-9"
            value={filters.q}
            maxLength={100}
            onChange={(e) => setFilters((f) => ({ ...f, q: e.target.value }))}
          />
        </div>
        <Button variant="outline" onClick={() => setShowFilters((v) => !v)} aria-expanded={showFilters}>
          <Filter className="h-4 w-4" aria-hidden /> Filtros{activeFilters > 0 ? ` (${activeFilters})` : ''}
        </Button>
        <Button variant="outline" size="icon" aria-label="Exportar CSV" onClick={exportCsv} disabled={!online}>
          <Download className="h-4 w-4" />
        </Button>
      </div>

      {showFilters && (
        <Card className="grid grid-cols-2 gap-3 p-4 md:grid-cols-3">
          <Field label="Tipo" htmlFor="f-kind">
            <Select id="f-kind" value={filters.kind} onChange={(e) => setFilters((f) => ({ ...f, kind: e.target.value as Filters['kind'] }))}>
              <option value="">Todos</option>
              {LEDGER_KINDS.map((k) => (
                <option key={k} value={k}>
                  {LEDGER_KIND_LABELS[k]}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Cuenta" htmlFor="f-acc">
            <Select id="f-acc" value={filters.accountId} onChange={(e) => setFilters((f) => ({ ...f, accountId: e.target.value }))}>
              <option value="">Todas</option>
              {accounts.data?.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Categoría" htmlFor="f-cat">
            <Select id="f-cat" value={filters.categoryId} onChange={(e) => setFilters((f) => ({ ...f, categoryId: e.target.value }))}>
              <option value="">Todas</option>
              {categories.data?.items.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.type === 'expense' ? 'gasto' : 'ingreso'})
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Desde" htmlFor="f-from">
            <Input id="f-from" type="date" value={filters.from} onChange={(e) => setFilters((f) => ({ ...f, from: e.target.value }))} />
          </Field>
          <Field label="Hasta" htmlFor="f-to">
            <Input id="f-to" type="date" value={filters.to} onChange={(e) => setFilters((f) => ({ ...f, to: e.target.value }))} />
          </Field>
          <div className="flex flex-col justify-end gap-2">
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                className="h-4 w-4"
                checked={filters.showVoided}
                onChange={(e) => setFilters((f) => ({ ...f, showVoided: e.target.checked }))}
              />
              Incluir anulados
            </label>
            <Button variant="ghost" size="sm" onClick={() => setFilters(EMPTY)}>
              Limpiar filtros
            </Button>
          </div>
        </Card>
      )}

      {tx.isLoading && <Loading />}
      {tx.isError && !tx.data && <ErrorState message={errorMessage(tx.error)} onRetry={() => tx.refetch()} />}
      {tx.isSuccess && items.length === 0 && (
        <Card>
          <Empty title="Sin movimientos">{activeFilters || filters.q ? 'Prueba con otros filtros.' : 'Registra tu primer gasto.'}</Empty>
        </Card>
      )}

      <PendingList />

      <div className="flex flex-col gap-4">
        {grouped.map(([date, list]) => (
          <section key={date} aria-label={formatYMDShort(date)}>
            <h2 className="mb-1.5 px-1 text-xs font-bold tracking-wide text-muted-foreground uppercase">{formatYMDShort(date)}</h2>
            <Card>
              <ul className="divide-y divide-border">
                {list.map((e) => (
                  <li key={e.id}>
                    <button type="button" className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-muted" onClick={() => setSelected(e)}>
                      <EventIcon event={e} />
                      <div className="min-w-0 flex-1">
                        <p className={cn('truncate font-semibold', e.status === 'voided' && 'text-muted-foreground line-through')}>
                          {describe(e, categoryMap, accountMap)}
                        </p>
                        <p className="truncate text-xs text-muted-foreground">
                          {e.kind === 'transfer'
                            ? `${accountMap.get(e.fromAccountId ?? '')?.name ?? '—'} → ${accountMap.get(e.toAccountId ?? '')?.name ?? '—'}`
                            : (accountMap.get(e.accountId ?? '')?.name ?? '—')}
                          {e.note ? ` · ${e.note}` : ''}
                        </p>
                      </div>
                      <div className="flex flex-col items-end">
                        <Money
                          cents={e.kind === 'income' ? e.amountCents : e.kind === 'expense' || e.kind === 'debt_payment' ? -e.amountCents : e.amountCents}
                          signed={e.kind === 'income'}
                          tone={e.kind === 'income' ? 'income' : 'expense'}
                          className="font-semibold"
                        />
                        {e.status === 'voided' && <Badge>Anulado</Badge>}
                        {e.isAuto && e.status === 'active' && <Badge tone="accent">Automático</Badge>}
                      </div>
                    </button>
                  </li>
                ))}
              </ul>
            </Card>
          </section>
        ))}
      </div>

      {tx.hasNextPage && (
        <Button variant="outline" onClick={() => tx.fetchNextPage()} disabled={tx.isFetchingNextPage}>
          {tx.isFetchingNextPage ? 'Cargando…' : 'Cargar más'}
        </Button>
      )}

      {selected && <EventSheet event={selected} onClose={() => setSelected(null)} />}
      {transfer && <TransferSheet onClose={() => setTransfer(false)} />}
    </div>
  );
}

function describe(e: LedgerEventDTO, categoryMap: Map<string, { name: string }>, _accounts: Map<string, { name: string }>): string {
  if (e.kind === 'income' || e.kind === 'expense') return categoryMap.get(e.categoryId ?? '')?.name ?? LEDGER_KIND_LABELS[e.kind];
  return LEDGER_KIND_LABELS[e.kind];
}

function EventIcon({ event: e }: { event: LedgerEventDTO }) {
  const { categoryMap } = useLookups();
  const cat = e.categoryId ? categoryMap.get(e.categoryId) : undefined;
  if (cat) return <CategoryIcon icon={cat.icon} color={cat.color} />;
  const Icon = e.kind === 'transfer' ? ArrowLeftRight : e.kind === 'debt_payment' ? Landmark : e.kind.startsWith('savings') ? PiggyBank : Repeat;
  return (
    <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-muted text-muted-foreground" aria-hidden>
      <Icon className="h-5 w-5" />
    </span>
  );
}

const editSchema = z.object({
  amount: amountField,
  categoryId: z.string().min(1),
  accountId: z.string().min(1),
  effectiveDate: z.string().refine(isValidYMD, { error: 'Fecha inválida' }),
  note: z.string().max(280),
});

/** Detalle: los ordinarios se editan; los vinculados (deuda, pago, ahorro) solo se anulan. */
function EventSheetForm({ event: e, onClose }: { event: LedgerEventDTO; onClose: () => void }) {
  const { accountMap, categoryMap } = useLookups();
  const accounts = useAccounts();
  const categories = useCategories();
  const { toast, confirm } = useFeedback();
  const online = useOnline();
  const canEdit = e.isOrdinary && e.status === 'active';
  const {
    register,
    handleSubmit,
    formState: { errors, isDirty },
  } = useForm<z.infer<typeof editSchema>>({
    resolver: zodResolver(editSchema),
    defaultValues: {
      amount: centsToDecimalString(e.amountCents),
      categoryId: e.categoryId ?? '',
      accountId: e.accountId ?? '',
      effectiveDate: e.effectiveDate,
      note: e.note ?? '',
    },
  });
  const update = useFinanceMutation((v: z.infer<typeof editSchema>) =>
    api.patch(`/transactions/${e.id}`, {
      amountCents: parseAmountToCents(v.amount),
      categoryId: v.categoryId,
      accountId: v.accountId,
      effectiveDate: v.effectiveDate,
      note: v.note.trim() || null,
    }),
  );
  const voidEvent = useFinanceMutation(() => api.post(`/transactions/${e.id}/void`, {}));

  const onVoid = async () => {
    const ok = await confirm({
      title: 'Eliminar movimiento',
      description: `Se anulará ${LEDGER_KIND_LABELS[e.kind].toLowerCase()} de ${formatMXN(e.amountCents)} y se recalcularán los saldos. Queda registro de la anulación.`,
      confirmLabel: 'Eliminar',
      danger: true,
    });
    if (!ok) return;
    try {
      await voidEvent.mutateAsync(undefined);
      toast('Movimiento anulado');
      onClose();
    } catch (err) {
      toast(errorMessage(err), { tone: 'error' });
    }
  };

  const onSubmit = handleSubmit(async (v) => {
    try {
      await update.mutateAsync(v);
      toast('Movimiento actualizado');
      onClose();
    } catch (err) {
      toast(errorMessage(err), { tone: 'error' });
    }
  });

  const catType = e.kind === 'income' ? 'income' : 'expense';

  return (
    <Sheet open onOpenChange={(o) => !o && onClose()} title={LEDGER_KIND_LABELS[e.kind]} description={`${formatYMDShort(e.effectiveDate)} · ${formatMXN(e.amountCents)}`}>
      {canEdit ? (
        <form onSubmit={onSubmit} className="flex flex-col gap-4" noValidate>
          <Field label="Importe" htmlFor="ev-amount" error={errors.amount?.message}>
            <AmountInput id="ev-amount" {...register('amount')} />
          </Field>
          <Field label="Categoría" htmlFor="ev-cat">
            <Select id="ev-cat" {...register('categoryId')}>
              {categories.data?.items
                .filter((c) => c.type === catType && (!c.archivedAt || c.id === e.categoryId))
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
            </Select>
          </Field>
          <Field label="Cuenta" htmlFor="ev-acc">
            <Select id="ev-acc" {...register('accountId')}>
              {accounts.data
                ?.filter((a) => !a.archivedAt || a.id === e.accountId)
                .map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
            </Select>
          </Field>
          <Field label="Fecha" htmlFor="ev-date" error={errors.effectiveDate?.message}>
            <Input id="ev-date" type="date" {...register('effectiveDate')} />
          </Field>
          <Field label="Nota" htmlFor="ev-note">
            <Textarea id="ev-note" rows={2} maxLength={280} {...register('note')} />
          </Field>
          <div className="flex gap-2">
            <Button variant="danger" onClick={onVoid} disabled={!online || voidEvent.isPending}>
              Eliminar
            </Button>
            <Button type="submit" className="flex-1" disabled={!online || !isDirty || update.isPending}>
              {update.isPending ? 'Guardando…' : 'Guardar cambios'}
            </Button>
          </div>
        </form>
      ) : (
        <div className="flex flex-col gap-3 text-sm">
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2">
            <dt className="text-muted-foreground">Importe</dt>
            <dd className="text-right font-semibold">{formatMXN(e.amountCents)}</dd>
            {e.kind === 'transfer' ? (
              <>
                <dt className="text-muted-foreground">De</dt>
                <dd className="text-right">{accountMap.get(e.fromAccountId ?? '')?.name}</dd>
                <dt className="text-muted-foreground">A</dt>
                <dd className="text-right">{accountMap.get(e.toAccountId ?? '')?.name}</dd>
              </>
            ) : (
              <>
                <dt className="text-muted-foreground">Cuenta</dt>
                <dd className="text-right">{accountMap.get(e.accountId ?? '')?.name ?? '—'}</dd>
              </>
            )}
            {e.categoryId && (
              <>
                <dt className="text-muted-foreground">Categoría</dt>
                <dd className="text-right">{categoryMap.get(e.categoryId)?.name}</dd>
              </>
            )}
            {e.note && (
              <>
                <dt className="text-muted-foreground">Nota</dt>
                <dd className="text-right">{e.note}</dd>
              </>
            )}
            <dt className="text-muted-foreground">Estado</dt>
            <dd className="text-right">{e.status === 'voided' ? `Anulado${e.voidReason ? ` (${e.voidReason})` : ''}` : 'Vigente'}</dd>
          </dl>
          {e.status === 'active' && (
            <>
              <p className="text-muted-foreground">
                {e.isOrdinary
                  ? ''
                  : 'Este movimiento está vinculado a una deuda, un vencimiento o una meta. Para corregirlo, anúlalo y regístralo de nuevo desde su sección.'}
              </p>
              <Button variant="danger" onClick={onVoid} disabled={!online || voidEvent.isPending}>
                {voidEvent.isPending ? 'Anulando…' : 'Anular movimiento'}
              </Button>
            </>
          )}
        </div>
      )}
    </Sheet>
  );
}

const transferSchema = z
  .object({
    amount: amountField,
    fromAccountId: z.string().min(1, { error: 'Elige la cuenta de origen' }),
    toAccountId: z.string().min(1, { error: 'Elige la cuenta de destino' }),
    effectiveDate: z.string().refine(isValidYMD, { error: 'Fecha inválida' }),
    note: z.string().max(280),
  })
  .refine((v) => v.fromAccountId !== v.toAccountId, { path: ['toAccountId'], error: 'Debe ser distinta de la de origen' });

function TransferSheetForm({ onClose, defaultTo }: { onClose: () => void; defaultTo?: string }) {
  const profile = useProfile();
  const accounts = useAccounts();
  const { toast } = useFeedback();
  const online = useOnline();
  const [idempotencyKey] = useState(newIdempotencyKey);
  const active = (accounts.data ?? []).filter((a) => !a.archivedAt);
  const from = active.find((a) => a.isDefault)?.id ?? active[0]?.id ?? '';
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<z.infer<typeof transferSchema>>({
    resolver: zodResolver(transferSchema),
    defaultValues: {
      amount: '',
      fromAccountId: from,
      toAccountId: defaultTo ?? active.find((a) => a.id !== from)?.id ?? '',
      effectiveDate: todayInTimeZone(profile.data?.timeZone),
      note: '',
    },
  });
  const save = useFinanceMutation((v: z.infer<typeof transferSchema>) =>
    api.post('/transfers', {
      fromAccountId: v.fromAccountId,
      toAccountId: v.toAccountId,
      amountCents: parseAmountToCents(v.amount),
      effectiveDate: v.effectiveDate,
      note: v.note.trim() || undefined,
      idempotencyKey,
    }),
  );
  const onSubmit = handleSubmit(async (v) => {
    try {
      await save.mutateAsync(v);
      toast('Transferencia registrada');
      onClose();
    } catch (err) {
      toast(errorMessage(err), { tone: 'error' });
    }
  });

  return (
    <Sheet open onOpenChange={(o) => !o && onClose()} title="Transferir entre cuentas" description="No es gasto ni ingreso: tu saldo total no cambia.">
      {active.length < 2 ? (
        <Empty title="Necesitas al menos dos cuentas">Crea otra cuenta en la sección Cuentas.</Empty>
      ) : (
        <form onSubmit={onSubmit} className="flex flex-col gap-4" noValidate>
          <Field label="Importe" htmlFor="tr-amount" error={errors.amount?.message}>
            <AmountInput id="tr-amount" large autoFocus {...register('amount')} />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Desde" htmlFor="tr-from" error={errors.fromAccountId?.message}>
              <Select id="tr-from" {...register('fromAccountId')}>
                {active.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Hacia" htmlFor="tr-to" error={errors.toAccountId?.message}>
              <Select id="tr-to" {...register('toAccountId')}>
                {active.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <Field label="Fecha" htmlFor="tr-date" error={errors.effectiveDate?.message}>
            <Input id="tr-date" type="date" {...register('effectiveDate')} />
          </Field>
          <Field label="Nota (opcional)" htmlFor="tr-note">
            <Input id="tr-note" maxLength={280} {...register('note')} />
          </Field>
          <Button type="submit" size="lg" disabled={save.isPending || !online}>
            {save.isPending ? 'Guardando…' : 'Transferir'}
          </Button>
        </form>
      )}
    </Sheet>
  );
}

export const TransferSheet = withFormData(TransferSheetForm);

const EventSheet = withFormData(EventSheetForm);
