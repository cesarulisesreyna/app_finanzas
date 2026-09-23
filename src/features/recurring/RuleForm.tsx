import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Sheet } from '@/components/ui/sheet';
import { Button } from '@/components/ui/button';
import { Field, Input, Select, Textarea } from '@/components/ui/input';
import { AmountInput, withFormData } from '@/components/common';
import { useFeedback } from '@/components/feedback';
import { api, errorMessage } from '@/lib/api-client';
import { useAccounts, useCategories, useDebts, useFinanceMutation, useProfile } from '@/lib/queries';
import { useOnline } from '@/lib/online';
import { amountField } from '@/features/transactions/QuickEntry';
import { FREQUENCIES, FREQUENCY_LABELS } from '@shared/recurrence';
import { centsToDecimalString, parseAmountToCents } from '@shared/money';
import { isValidYMD, todayInTimeZone } from '@shared/dates';
import type { RecurringRuleDTO } from '@shared/domain';

const dayStr = z.string().refine((v) => v === '' || (/^\d{1,2}$/.test(v) && +v >= 1 && +v <= 31), { error: 'Día 1–31' });

const schema = z
  .object({
    name: z.string().trim().min(1, { error: 'Requerido' }).max(60),
    amount: amountField,
    amountIsEstimate: z.boolean(),
    link: z.enum(['category', 'debt']),
    categoryId: z.string(),
    debtId: z.string(),
    accountId: z.string().min(1, { error: 'Elige una cuenta' }),
    frequency: z.enum(FREQUENCIES),
    startDate: z.string().refine(isValidYMD, { error: 'Fecha inválida' }),
    day1: dayStr,
    day2: dayStr,
    endDate: z.string().refine((v) => v === '' || isValidYMD(v), { error: 'Fecha inválida' }),
    notes: z.string().max(280),
  })
  .superRefine((v, ctx) => {
    if (v.link === 'category' && !v.categoryId) ctx.addIssue({ code: 'custom', path: ['categoryId'], message: 'Elige una categoría' });
    if (v.link === 'debt' && !v.debtId) ctx.addIssue({ code: 'custom', path: ['debtId'], message: 'Elige una deuda' });
    if (v.frequency === 'semimonthly' && (!v.day1 || !v.day2 || v.day1 === v.day2)) {
      ctx.addIssue({ code: 'custom', path: ['day2'], message: 'Indica dos días distintos' });
    }
    if (v.endDate && v.endDate < v.startDate) ctx.addIssue({ code: 'custom', path: ['endDate'], message: 'Debe ser posterior a la primera fecha' });
  });
type FormValues = z.infer<typeof schema>;

function RuleFormSheetForm({ rule, onClose }: { rule?: RecurringRuleDTO; onClose: () => void }) {
  const profile = useProfile();
  const accounts = useAccounts();
  const categories = useCategories();
  const debts = useDebts();
  const { toast } = useFeedback();
  const online = useOnline();
  const [saving, setSaving] = useState(false);
  const activeAccounts = (accounts.data ?? []).filter((a) => !a.archivedAt);
  const expenseCats = (categories.data?.items ?? []).filter((c) => c.type === 'expense' && (!c.archivedAt || c.id === rule?.categoryId));
  const openDebts = (debts.data ?? []).filter((d) => !d.isSettled || d.id === rule?.debtId);

  const {
    register,
    handleSubmit,
    watch,
    formState: { errors },
  } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      name: rule?.name ?? '',
      amount: rule ? centsToDecimalString(rule.expectedAmountCents) : '',
      amountIsEstimate: rule?.amountIsEstimate ?? false,
      link: rule?.debtId ? 'debt' : 'category',
      categoryId: rule?.categoryId ?? '',
      debtId: rule?.debtId ?? '',
      accountId: rule?.accountId ?? activeAccounts.find((a) => a.isDefault)?.id ?? '',
      frequency: rule?.frequency ?? 'monthly',
      startDate: rule?.startDate ?? todayInTimeZone(profile.data?.timeZone),
      day1: rule?.daysOfMonth?.[0]?.toString() ?? '',
      day2: rule?.daysOfMonth?.[1]?.toString() ?? '',
      endDate: rule?.endDate ?? '',
      notes: rule?.notes ?? '',
    },
  });
  const link = watch('link');
  const frequency = watch('frequency');

  const save = useFinanceMutation(async (v: FormValues) => {
    const daysOfMonth = v.frequency === 'semimonthly' ? [Number(v.day1), Number(v.day2)].sort((a, b) => a - b) : null;
    const body = {
      name: v.name,
      expectedAmountCents: parseAmountToCents(v.amount),
      amountIsEstimate: v.amountIsEstimate,
      categoryId: v.link === 'category' ? v.categoryId : null,
      accountId: v.accountId,
      frequency: v.frequency,
      startDate: v.startDate,
      daysOfMonth,
      endDate: v.endDate || null,
      notes: v.notes.trim() || null,
    };
    if (rule) return api.patch(`/recurring/${rule.id}`, body);
    return api.post('/recurring', { ...body, debtId: v.link === 'debt' ? v.debtId : null });
  });

  const onSubmit = handleSubmit(async (v) => {
    setSaving(true);
    try {
      await save.mutateAsync(v);
      toast(rule ? 'Compromiso actualizado' : 'Compromiso creado');
      onClose();
    } catch (err) {
      toast(errorMessage(err), { tone: 'error' });
    } finally {
      setSaving(false);
    }
  });

  return (
    <Sheet open onOpenChange={(o) => !o && onClose()} title={rule ? 'Editar compromiso' : 'Nuevo compromiso'} description="Renta, servicios, suscripciones o cuotas de deuda.">
      <form onSubmit={onSubmit} className="flex flex-col gap-4" noValidate>
        <Field label="Nombre" htmlFor="rf-name" error={errors.name?.message}>
          <Input id="rf-name" placeholder="Internet, renta, Netflix…" {...register('name')} />
        </Field>
        <Field label="Importe esperado" htmlFor="rf-amount" error={errors.amount?.message}>
          <AmountInput id="rf-amount" {...register('amount')} />
        </Field>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" className="h-5 w-5 accent-[var(--primary)]" {...register('amountIsEstimate')} />
          El importe es estimado (varía cada vez)
        </label>
        {!rule && (
          <Field label="Tipo de pago" htmlFor="rf-link">
            <Select id="rf-link" {...register('link')}>
              <option value="category">Gasto (con categoría)</option>
              <option value="debt" disabled={openDebts.length === 0}>
                Cuota de una deuda (abono){openDebts.length === 0 ? ' — sin deudas' : ''}
              </option>
            </Select>
          </Field>
        )}
        {link === 'category' ? (
          <Field label="Categoría" htmlFor="rf-cat" error={errors.categoryId?.message}>
            <Select id="rf-cat" {...register('categoryId')}>
              <option value="">Selecciona…</option>
              {expenseCats.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          </Field>
        ) : (
          <Field label="Deuda" htmlFor="rf-debt" error={errors.debtId?.message} hint="Al pagar se registrará como abono, no como gasto.">
            <Select id="rf-debt" disabled={!!rule} {...register('debtId')}>
              <option value="">Selecciona…</option>
              {openDebts.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </Select>
          </Field>
        )}
        <Field label="Cuenta de pago" htmlFor="rf-acc" error={errors.accountId?.message}>
          <Select id="rf-acc" {...register('accountId')}>
            {activeAccounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Frecuencia" htmlFor="rf-freq">
          <Select id="rf-freq" {...register('frequency')}>
            {FREQUENCIES.map((f) => (
              <option key={f} value={f}>
                {FREQUENCY_LABELS[f]}
              </option>
            ))}
          </Select>
        </Field>
        <Field
          label="Primera fecha de vencimiento"
          htmlFor="rf-start"
          error={errors.startDate?.message}
          hint={frequency === 'monthly' ? 'Si el día no existe en un mes (p. ej. 31), se usa el último día.' : undefined}
        >
          <Input id="rf-start" type="date" {...register('startDate')} />
        </Field>
        {frequency === 'semimonthly' && (
          <div className="grid grid-cols-2 gap-3">
            <Field label="Día 1" htmlFor="rf-d1" error={errors.day1?.message}>
              <Input id="rf-d1" inputMode="numeric" {...register('day1')} />
            </Field>
            <Field label="Día 2" htmlFor="rf-d2" error={errors.day2?.message}>
              <Input id="rf-d2" inputMode="numeric" {...register('day2')} />
            </Field>
          </div>
        )}
        <Field label="Fecha final (opcional)" htmlFor="rf-end" error={errors.endDate?.message}>
          <Input id="rf-end" type="date" {...register('endDate')} />
        </Field>
        <Field label="Notas (opcional)" htmlFor="rf-notes">
          <Textarea id="rf-notes" rows={2} maxLength={280} {...register('notes')} />
        </Field>
        <Button type="submit" size="lg" disabled={saving || !online}>
          {saving ? 'Guardando…' : 'Guardar'}
        </Button>
      </form>
    </Sheet>
  );
}

export const RuleFormSheet = withFormData(RuleFormSheetForm);
