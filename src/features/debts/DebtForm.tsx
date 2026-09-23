import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Sheet } from '@/components/ui/sheet';
import { Button } from '@/components/ui/button';
import { Field, Input, Select, Textarea } from '@/components/ui/input';
import { AmountInput, withFormData } from '@/components/common';
import { useFeedback } from '@/components/feedback';
import { api, errorMessage } from '@/lib/api-client';
import { useAccounts, useFinanceMutation, useProfile } from '@/lib/queries';
import { useOnline } from '@/lib/online';
import { amountField } from '@/features/transactions/QuickEntry';
import { FREQUENCIES, FREQUENCY_LABELS } from '@shared/recurrence';
import { centsToDecimalString, parseAmountToCents } from '@shared/money';
import { isValidYMD, todayInTimeZone } from '@shared/dates';
import type { DebtDTO } from '@shared/domain';

const optionalAmount = z.string().refine((v) => v.trim() === '' || (parseAmountToCents(v) ?? 0) > 0, { error: 'Importe inválido' });
const optionalDate = z.string().refine((v) => v === '' || isValidYMD(v), { error: 'Fecha inválida' });

const createSchema = z
  .object({
    name: z.string().trim().min(1, { error: 'Requerido' }).max(60),
    creditor: z.string().max(80),
    original: amountField,
    outstanding: amountField,
    startDate: z.string().refine(isValidYMD, { error: 'Fecha inválida' }),
    dueDate: optionalDate,
    expected: optionalAmount,
    frequency: z.union([z.enum(FREQUENCIES), z.literal('')]),
    interestNote: z.string().max(120),
    notes: z.string().max(280),
    schedule: z.boolean(),
    accountId: z.string(),
    firstDueDate: optionalDate,
  })
  .superRefine((v, ctx) => {
    if ((parseAmountToCents(v.outstanding) ?? 0) > (parseAmountToCents(v.original) ?? 0)) {
      ctx.addIssue({ code: 'custom', path: ['outstanding'], message: 'No puede ser mayor que el importe original' });
    }
    if (v.schedule) {
      if (!v.expected.trim()) ctx.addIssue({ code: 'custom', path: ['expected'], message: 'Indica el pago esperado' });
      if (!v.frequency) ctx.addIssue({ code: 'custom', path: ['frequency'], message: 'Indica la frecuencia' });
      if (v.frequency === 'semimonthly') ctx.addIssue({ code: 'custom', path: ['frequency'], message: 'Para dos días fijos crea el compromiso desde Pagos' });
      if (!v.firstDueDate) ctx.addIssue({ code: 'custom', path: ['firstDueDate'], message: 'Indica el primer vencimiento' });
      if (!v.accountId) ctx.addIssue({ code: 'custom', path: ['accountId'], message: 'Elige una cuenta' });
    }
  });
type CreateValues = z.infer<typeof createSchema>;

function DebtFormSheetForm({ debt, onClose }: { debt?: DebtDTO; onClose: () => void }) {
  const profile = useProfile();
  const accounts = useAccounts();
  const { toast } = useFeedback();
  const online = useOnline();
  const activeAccounts = (accounts.data ?? []).filter((a) => !a.archivedAt);
  const today = todayInTimeZone(profile.data?.timeZone);

  const {
    register,
    handleSubmit,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<CreateValues>({
    resolver: zodResolver(createSchema),
    defaultValues: {
      name: debt?.name ?? '',
      creditor: debt?.creditor ?? '',
      original: debt ? centsToDecimalString(debt.originalAmountCents) : '',
      outstanding: debt ? centsToDecimalString(debt.openingOutstandingCents) : '',
      startDate: debt?.startDate ?? today,
      dueDate: debt?.dueDate ?? '',
      expected: debt?.expectedPaymentCents ? centsToDecimalString(debt.expectedPaymentCents) : '',
      frequency: debt?.frequency ?? '',
      interestNote: debt?.interestNote ?? '',
      notes: debt?.notes ?? '',
      schedule: false,
      accountId: activeAccounts.find((a) => a.isDefault)?.id ?? '',
      firstDueDate: '',
    },
  });
  const schedule = watch('schedule');

  const save = useFinanceMutation(async (v: CreateValues) => {
    const common = {
      name: v.name,
      creditor: v.creditor.trim() || null,
      dueDate: v.dueDate || null,
      expectedPaymentCents: v.expected.trim() ? parseAmountToCents(v.expected) : null,
      frequency: v.frequency || null,
      interestNote: v.interestNote.trim() || null,
      notes: v.notes.trim() || null,
    };
    if (debt) return api.patch(`/debts/${debt.id}`, common);
    return api.post('/debts', {
      ...common,
      originalAmountCents: parseAmountToCents(v.original),
      openingOutstandingCents: parseAmountToCents(v.outstanding),
      startDate: v.startDate,
      recurring: v.schedule ? { accountId: v.accountId, firstDueDate: v.firstDueDate } : null,
    });
  });

  const onSubmit = handleSubmit(async (v) => {
    try {
      await save.mutateAsync(v);
      toast(debt ? 'Deuda actualizada' : 'Deuda registrada');
      onClose();
    } catch (err) {
      toast(errorMessage(err), { tone: 'error' });
    }
  });

  return (
    <Sheet
      open
      onOpenChange={(o) => !o && onClose()}
      title={debt ? 'Editar deuda' : 'Nueva deuda'}
      description={debt ? undefined : 'Registrar una deuda no resta dinero de tus cuentas.'}
    >
      <form onSubmit={onSubmit} className="flex flex-col gap-4" noValidate>
        <Field label="Nombre" htmlFor="df-name" error={errors.name?.message}>
          <Input id="df-name" placeholder="Tarjeta, préstamo…" {...register('name')} />
        </Field>
        <Field label="Acreedor (opcional)" htmlFor="df-cred">
          <Input id="df-cred" {...register('creditor')} />
        </Field>
        {!debt && (
          <div className="grid grid-cols-2 gap-3">
            <Field label="Importe original" htmlFor="df-orig" error={errors.original?.message}>
              <AmountInput id="df-orig" {...register('original')} />
            </Field>
            <Field label="Saldo pendiente hoy" htmlFor="df-out" error={errors.outstanding?.message}>
              <AmountInput id="df-out" {...register('outstanding')} />
            </Field>
          </div>
        )}
        <div className="grid grid-cols-2 gap-3">
          {!debt && (
            <Field label="Fecha de inicio" htmlFor="df-start" error={errors.startDate?.message}>
              <Input id="df-start" type="date" {...register('startDate')} />
            </Field>
          )}
          <Field label="Vencimiento final (opcional)" htmlFor="df-due" error={errors.dueDate?.message}>
            <Input id="df-due" type="date" {...register('dueDate')} />
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Pago esperado" htmlFor="df-exp" error={errors.expected?.message}>
            <AmountInput id="df-exp" {...register('expected')} />
          </Field>
          <Field label="Frecuencia" htmlFor="df-freq" error={errors.frequency?.message}>
            <Select id="df-freq" {...register('frequency')}>
              <option value="">—</option>
              {FREQUENCIES.map((f) => (
                <option key={f} value={f}>
                  {FREQUENCY_LABELS[f]}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <Field label="Interés (solo informativo)" htmlFor="df-int" hint="No se calculan intereses automáticamente.">
          <Input id="df-int" placeholder="p. ej. 3% mensual" {...register('interestNote')} />
        </Field>
        <Field label="Notas" htmlFor="df-notes">
          <Textarea id="df-notes" rows={2} maxLength={280} {...register('notes')} />
        </Field>
        {!debt && (
          <>
            <label className="flex items-center gap-2 text-sm font-medium">
              <input type="checkbox" className="h-5 w-5 accent-[var(--primary)]" {...register('schedule')} />
              Programar pagos recurrentes (se reservan en tu disponible)
            </label>
            {schedule && (
              <div className="grid grid-cols-2 gap-3">
                <Field label="Cuenta de pago" htmlFor="df-acc" error={errors.accountId?.message}>
                  <Select id="df-acc" {...register('accountId')}>
                    {activeAccounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label="Primer vencimiento" htmlFor="df-first" error={errors.firstDueDate?.message}>
                  <Input id="df-first" type="date" {...register('firstDueDate')} />
                </Field>
              </div>
            )}
          </>
        )}
        <Button type="submit" size="lg" disabled={isSubmitting || !online}>
          {isSubmitting ? 'Guardando…' : 'Guardar'}
        </Button>
      </form>
    </Sheet>
  );
}

export const DebtFormSheet = withFormData(DebtFormSheetForm);
