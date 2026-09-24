import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { ArrowLeft, Archive, Pencil } from 'lucide-react';
import { useAccounts, useDebt, useFinanceMutation, useProfile } from '@/lib/queries';
import { api, ApiError, errorMessage } from '@/lib/api-client';
import { useOnline } from '@/lib/online';
import { newIdempotencyKey } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Sheet } from '@/components/ui/sheet';
import { Field, Input, Select } from '@/components/ui/input';
import { Badge, Card, CardContent, Empty, ErrorState, Loading, Progress } from '@/components/ui/misc';
import { AmountInput, Money, useLookups, withFormData } from '@/components/common';
import { useFeedback } from '@/components/feedback';
import { amountField } from '@/features/transactions/QuickEntry';
import { DebtFormSheet } from './DebtForm';
import { FREQUENCY_LABELS } from '@shared/recurrence';
import { formatMXN, parseAmountToCents } from '@shared/money';
import { formatYMDShort, isValidYMD, todayInTimeZone } from '@shared/dates';
import type { DebtDTO } from '@shared/domain';

export function DebtDetailPage() {
  const { id = '' } = useParams();
  const debt = useDebt(id);
  const { accountMap } = useLookups();
  const [paying, setPaying] = useState(false);
  const [editing, setEditing] = useState(false);
  const { toast, confirm } = useFeedback();
  const online = useOnline();
  const voidPayment = useFinanceMutation((eventId: string) => api.post(`/transactions/${eventId}/void`, { reason: 'Anulado desde deuda' }));
  const archive = useFinanceMutation((archived: boolean) => api.patch(`/debts/${id}`, { archived }));

  if (debt.isLoading) return <Loading />;
  if (debt.isError && !debt.data) {
    const notFound = debt.error instanceof ApiError && debt.error.status === 404;
    return <ErrorState message={notFound ? 'Deuda no encontrada' : errorMessage(debt.error)} onRetry={notFound ? undefined : () => debt.refetch()} />;
  }
  const d = debt.data!;

  const onVoid = async (eventId: string, amount: number) => {
    const ok = await confirm({
      title: 'Anular abono',
      description: `Se anulará el abono de ${formatMXN(amount)}: el dinero regresa a la cuenta y el saldo de la deuda aumenta. Queda registro de la anulación.`,
      confirmLabel: 'Anular',
      danger: true,
    });
    if (!ok) return;
    try {
      await voidPayment.mutateAsync(eventId);
      toast('Abono anulado');
    } catch (err) {
      toast(errorMessage(err), { tone: 'error' });
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <Link to="/pagos?tab=deudas" className="flex items-center gap-1 text-sm font-semibold text-primary">
        <ArrowLeft className="h-4 w-4" aria-hidden /> Deudas
      </Link>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">{d.name}</h1>
          {d.creditor && <p className="text-muted-foreground">{d.creditor}</p>}
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="icon" aria-label="Editar deuda" onClick={() => setEditing(true)} disabled={!online}>
            <Pencil className="h-4 w-4" />
          </Button>
          <Button
            variant="outline"
            size="icon"
            aria-label={d.archivedAt ? 'Desarchivar deuda' : 'Archivar deuda'}
            disabled={!online || archive.isPending}
            onClick={async () => {
              if (!d.archivedAt) {
                const ok = await confirm({
                  title: 'Archivar deuda',
                  description: 'Se ocultará de la lista y se desactivarán sus pagos recurrentes. El historial se conserva.',
                  confirmLabel: 'Archivar',
                });
                if (!ok) return;
              }
              try {
                await archive.mutateAsync(!d.archivedAt);
                toast(d.archivedAt ? 'Deuda restaurada' : 'Deuda archivada');
              } catch (err) {
                toast(errorMessage(err), { tone: 'error' });
              }
            }}
          >
            <Archive className="h-4 w-4" />
          </Button>
        </div>
      </div>

      <Card>
        <CardContent className="flex flex-col gap-3">
          <div className="flex items-end justify-between gap-2">
            <div>
              <p className="text-sm text-muted-foreground">Saldo pendiente</p>
              <Money cents={d.outstandingCents} className="text-3xl font-extrabold" />
            </div>
            {d.isSettled ? <Badge tone="success">Liquidada</Badge> : <Badge tone="accent">{d.percentPaid}% liquidado</Badge>}
          </div>
          <Progress value={d.percentPaid} label="Porcentaje liquidado" />
          <dl className="grid grid-cols-2 gap-2 text-sm">
            <dt className="text-muted-foreground">Importe original</dt>
            <dd className="text-right">
              <Money cents={d.originalAmountCents} />
            </dd>
            <dt className="text-muted-foreground">Pendiente al registrarla</dt>
            <dd className="text-right">
              <Money cents={d.openingOutstandingCents} />
            </dd>
            <dt className="text-muted-foreground">Abonado en la app</dt>
            <dd className="text-right">
              <Money cents={d.paidCents} />
            </dd>
            {d.expectedPaymentCents && (
              <>
                <dt className="text-muted-foreground">Pago esperado</dt>
                <dd className="text-right">
                  <Money cents={d.expectedPaymentCents} /> {d.frequency ? FREQUENCY_LABELS[d.frequency].toLowerCase() : ''}
                </dd>
              </>
            )}
            {d.nextDueDate && (
              <>
                <dt className="text-muted-foreground">Próximo vencimiento</dt>
                <dd className="text-right">{formatYMDShort(d.nextDueDate)}</dd>
              </>
            )}
            {d.interestNote && (
              <>
                <dt className="text-muted-foreground">Interés (informativo)</dt>
                <dd className="text-right">{d.interestNote}</dd>
              </>
            )}
          </dl>
          {d.notes && <p className="text-sm text-muted-foreground">{d.notes}</p>}
          {!d.isSettled && (
            <Button size="lg" onClick={() => setPaying(true)} disabled={!online}>
              Registrar abono
            </Button>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardContent>
          <h2 className="mb-2 font-semibold">Historial de abonos</h2>
          {d.payments.length === 0 ? (
            <Empty title="Sin abonos todavía" />
          ) : (
            <ul className="divide-y divide-border">
              {d.payments.map((p) => (
                <li key={p.id} className="flex items-center justify-between gap-2 py-2.5">
                  <div>
                    <p className={p.status === 'voided' ? 'text-muted-foreground line-through' : 'font-semibold'}>
                      <Money cents={p.amountCents} />
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {formatYMDShort(p.effectiveDate)} · {accountMap.get(p.accountId ?? '')?.name ?? '—'}
                      {p.recurringOccurrenceKey ? ' · cuota programada' : ''}
                    </p>
                  </div>
                  {p.status === 'voided' ? (
                    <Badge>Anulado</Badge>
                  ) : (
                    <Button size="sm" variant="ghost" onClick={() => onVoid(p.id, p.amountCents)} disabled={!online || voidPayment.isPending}>
                      Anular
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      {paying && <DebtPaymentSheet debt={d} onClose={() => setPaying(false)} />}
      {editing && <DebtFormSheet debt={d} onClose={() => setEditing(false)} />}
    </div>
  );
}

const paymentSchema = z.object({
  amount: amountField,
  accountId: z.string().min(1, { error: 'Elige una cuenta' }),
  effectiveDate: z.string().refine(isValidYMD, { error: 'Fecha inválida' }),
});

function DebtPaymentSheetForm({ debt, onClose }: { debt: DebtDTO; onClose: () => void }) {
  const profile = useProfile();
  const accounts = useAccounts();
  const { toast } = useFeedback();
  const online = useOnline();
  const [idempotencyKey] = useState(newIdempotencyKey);
  const active = (accounts.data ?? []).filter((a) => !a.archivedAt);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<z.infer<typeof paymentSchema>>({
    resolver: zodResolver(paymentSchema),
    defaultValues: {
      amount: '',
      accountId: active.find((a) => a.isDefault)?.id ?? active[0]?.id ?? '',
      effectiveDate: todayInTimeZone(profile.data?.timeZone),
    },
  });
  const pay = useFinanceMutation((v: z.infer<typeof paymentSchema>) =>
    api.post(`/debts/${debt.id}/payments`, {
      amountCents: parseAmountToCents(v.amount),
      accountId: v.accountId,
      effectiveDate: v.effectiveDate,
      idempotencyKey,
    }),
  );

  const onSubmit = handleSubmit(async (v) => {
    if ((parseAmountToCents(v.amount) ?? 0) > debt.outstandingCents) {
      setError('amount', { message: `El abono no puede superar ${formatMXN(debt.outstandingCents)}` });
      return;
    }
    try {
      await pay.mutateAsync(v);
      toast('Abono registrado');
      onClose();
    } catch (err) {
      toast(errorMessage(err), { tone: 'error' });
    }
  });

  return (
    <Sheet open onOpenChange={(o) => !o && onClose()} title={`Abonar a ${debt.name}`} description={`Pendiente: ${formatMXN(debt.outstandingCents)}`}>
      <form onSubmit={onSubmit} className="flex flex-col gap-4" noValidate>
        <Field label="Importe" htmlFor="dp-amount" error={errors.amount?.message}>
          <AmountInput id="dp-amount" large autoFocus {...register('amount')} />
        </Field>
        <Field label="Cuenta de origen" htmlFor="dp-acc" error={errors.accountId?.message}>
          <Select id="dp-acc" {...register('accountId')}>
            {active.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Fecha" htmlFor="dp-date" error={errors.effectiveDate?.message}>
          <Input id="dp-date" type="date" {...register('effectiveDate')} />
        </Field>
        <p className="text-xs text-muted-foreground">El abono resta de la cuenta y de la deuda una sola vez; no cuenta como gasto de consumo.</p>
        <Button type="submit" size="lg" disabled={pay.isPending || !online}>
          {pay.isPending ? 'Guardando…' : 'Registrar abono'}
        </Button>
      </form>
    </Sheet>
  );
}

const DebtPaymentSheet = withFormData(DebtPaymentSheetForm);
