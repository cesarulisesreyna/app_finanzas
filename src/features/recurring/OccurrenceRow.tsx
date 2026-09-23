import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Landmark } from 'lucide-react';
import { Badge } from '@/components/ui/misc';
import { Button } from '@/components/ui/button';
import { Sheet } from '@/components/ui/sheet';
import { Field, Input, Select } from '@/components/ui/input';
import { AmountInput, Money, withFormData } from '@/components/common';
import { useFeedback } from '@/components/feedback';
import { api, errorMessage } from '@/lib/api-client';
import { useAccounts, useFinanceMutation, useProfile } from '@/lib/queries';
import { useOnline } from '@/lib/online';
import { newIdempotencyKey } from '@/lib/utils';
import { amountField } from '@/features/transactions/QuickEntry';
import { OCCURRENCE_STATUS_LABELS } from '@shared/recurrence';
import { centsToDecimalString, formatMXN, parseAmountToCents } from '@shared/money';
import { formatYMDShort, isValidYMD, todayInTimeZone } from '@shared/dates';
import type { OccurrenceDTO } from '@shared/domain';

const STATUS_TONE = { pending: 'neutral', overdue: 'danger', paid: 'success', skipped: 'warning' } as const;

export function OccurrenceRow({ occurrence: o, compact = false }: { occurrence: OccurrenceDTO; compact?: boolean }) {
  const [paying, setPaying] = useState(false);
  const { toast, confirm } = useFeedback();
  const online = useOnline();
  const skip = useFinanceMutation((undo: boolean) => api.post(`/recurring/${o.ruleId}/skip`, { dueDate: o.dueDate, undo }));
  const open = o.status === 'pending' || o.status === 'overdue';

  const doSkip = async (undo: boolean) => {
    if (!undo) {
      const ok = await confirm({
        title: 'Omitir vencimiento',
        description: `Se omitirá "${o.ruleName}" del ${formatYMDShort(o.dueDate)}. No se registrará ningún movimiento.`,
        confirmLabel: 'Omitir',
      });
      if (!ok) return;
    }
    try {
      await skip.mutateAsync(undo);
      toast(undo ? 'Omisión deshecha' : 'Vencimiento omitido');
    } catch (err) {
      toast(errorMessage(err), { tone: 'error' });
    }
  };

  return (
    <li className="flex flex-wrap items-center justify-between gap-2 py-3">
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-1.5 truncate font-semibold">
          {o.debtId && <Landmark className="h-4 w-4 shrink-0 text-muted-foreground" aria-label="Pago de deuda" />}
          {o.ruleName}
        </p>
        <p className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
          {formatYMDShort(o.dueDate)}
          <Badge tone={STATUS_TONE[o.status]}>{OCCURRENCE_STATUS_LABELS[o.status]}</Badge>
          {o.amountIsEstimate && open && <Badge>Estimado</Badge>}
        </p>
      </div>
      <div className="flex items-center gap-2">
        <Money cents={o.paidAmountCents ?? o.amountCents} className="font-semibold" />
        {open && (
          <Button size="sm" onClick={() => setPaying(true)} disabled={!online}>
            Pagar
          </Button>
        )}
        {!compact && open && (
          <Button size="sm" variant="ghost" onClick={() => doSkip(false)} disabled={!online || skip.isPending}>
            Omitir
          </Button>
        )}
        {!compact && o.status === 'skipped' && (
          <Button size="sm" variant="ghost" onClick={() => doSkip(true)} disabled={!online || skip.isPending}>
            Deshacer
          </Button>
        )}
      </div>
      {paying && <PayOccurrenceSheet occurrence={o} onClose={() => setPaying(false)} />}
    </li>
  );
}

const paySchema = z.object({
  amount: amountField,
  accountId: z.string().min(1),
  effectiveDate: z.string().refine(isValidYMD, { error: 'Fecha inválida' }),
});

function PayOccurrenceSheetForm({ occurrence: o, onClose }: { occurrence: OccurrenceDTO; onClose: () => void }) {
  const profile = useProfile();
  const accounts = useAccounts();
  const { toast } = useFeedback();
  const online = useOnline();
  const [idempotencyKey] = useState(newIdempotencyKey);
  const active = (accounts.data ?? []).filter((a) => !a.archivedAt);
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<z.infer<typeof paySchema>>({
    resolver: zodResolver(paySchema),
    defaultValues: {
      amount: centsToDecimalString(o.amountCents),
      accountId: active.some((a) => a.id === o.accountId) ? o.accountId : (active.find((a) => a.isDefault)?.id ?? ''),
      effectiveDate: todayInTimeZone(profile.data?.timeZone),
    },
  });
  const pay = useFinanceMutation((v: z.infer<typeof paySchema>) =>
    api.post(`/recurring/${o.ruleId}/pay`, {
      dueDate: o.dueDate,
      amountCents: parseAmountToCents(v.amount),
      accountId: v.accountId,
      effectiveDate: v.effectiveDate,
      idempotencyKey,
    }),
  );

  const onSubmit = handleSubmit(async (v) => {
    try {
      await pay.mutateAsync(v);
      toast(`Pago de ${formatMXN(parseAmountToCents(v.amount) ?? 0)} registrado`);
      onClose();
    } catch (err) {
      toast(errorMessage(err), { tone: 'error' });
    }
  });

  return (
    <Sheet
      open
      onOpenChange={(open) => !open && onClose()}
      title={`Pagar ${o.ruleName}`}
      description={`Vencimiento del ${formatYMDShort(o.dueDate)}${o.debtId ? ' · se registrará como abono a la deuda' : ''}`}
    >
      <form onSubmit={onSubmit} className="flex flex-col gap-4" noValidate>
        <Field label="Importe pagado" htmlFor="pay-amount" error={errors.amount?.message}>
          <AmountInput id="pay-amount" large {...register('amount')} />
        </Field>
        <Field label="Cuenta de pago" htmlFor="pay-account" error={errors.accountId?.message}>
          <Select id="pay-account" {...register('accountId')}>
            {active.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Fecha de pago" htmlFor="pay-date" error={errors.effectiveDate?.message}>
          <Input id="pay-date" type="date" {...register('effectiveDate')} />
        </Field>
        <Button type="submit" size="lg" disabled={pay.isPending || !online}>
          {pay.isPending ? 'Guardando…' : 'Confirmar pago'}
        </Button>
      </form>
    </Sheet>
  );
}

const PayOccurrenceSheet = withFormData(PayOccurrenceSheetForm);
