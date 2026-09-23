import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useAppAuth } from '@/lib/auth';
import { useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Field, Input, Select } from '@/components/ui/input';
import { Card, CardContent } from '@/components/ui/misc';
import { AmountInput } from '@/components/common';
import { useFeedback } from '@/components/feedback';
import { api, errorMessage } from '@/lib/api-client';
import { useOnline } from '@/lib/online';
import { qk } from '@/lib/queries';
import { useApplyTheme } from '@/app/theme';
import { ACCOUNT_TYPES, ACCOUNT_TYPE_LABELS, type ProfileDTO } from '@shared/domain';
import { PAY_FREQUENCIES, PAY_FREQUENCY_LABELS } from '@shared/periods';
import { DEFAULT_TIME_ZONE, isValidYMD, todayInTimeZone } from '@shared/dates';
import { parseAmountToCents } from '@shared/money';

export const TIME_ZONES = [
  { value: 'America/Monterrey', label: 'Monterrey (centro)' },
  { value: 'America/Mexico_City', label: 'Ciudad de México (centro)' },
  { value: 'America/Cancun', label: 'Cancún (sureste)' },
  { value: 'America/Chihuahua', label: 'Chihuahua' },
  { value: 'America/Mazatlan', label: 'Mazatlán (pacífico)' },
  { value: 'America/Hermosillo', label: 'Hermosillo (Sonora)' },
  { value: 'America/Tijuana', label: 'Tijuana (noroeste)' },
];

const signedAmount = z.string().refine((v) => {
  const t = v.trim();
  const neg = t.startsWith('-');
  const c = parseAmountToCents(neg ? t.slice(1) : t);
  return t === '' || c !== null;
}, { error: 'Importe inválido (máximo dos decimales)' });

const schema = z
  .object({
    displayName: z.string().trim().min(1, { error: 'Escribe tu nombre' }).max(60),
    accountName: z.string().trim().min(1, { error: 'Nombre de la cuenta' }).max(60),
    accountType: z.enum(ACCOUNT_TYPES),
    openingBalance: signedAmount,
    payFrequency: z.enum(PAY_FREQUENCIES),
    payDay1: z.string(),
    payDay2: z.string(),
    payAnchorDate: z.string(),
    savingsTargetPercent: z.string().refine((v) => v === '' || (/^\d{1,3}(\.\d{1,2})?$/.test(v) && Number(v) <= 100), {
      error: 'Porcentaje entre 0 y 100',
    }),
    timeZone: z.string().min(1),
  })
  .superRefine((v, ctx) => {
    const day = (s: string) => /^\d{1,2}$/.test(s) && Number(s) >= 1 && Number(s) <= 31;
    if ((v.payFrequency === 'monthly' || v.payFrequency === 'semimonthly') && !day(v.payDay1)) {
      ctx.addIssue({ code: 'custom', path: ['payDay1'], message: 'Día entre 1 y 31' });
    }
    if (v.payFrequency === 'semimonthly' && (!day(v.payDay2) || v.payDay2 === v.payDay1)) {
      ctx.addIssue({ code: 'custom', path: ['payDay2'], message: 'Segundo día distinto, entre 1 y 31' });
    }
    if ((v.payFrequency === 'weekly' || v.payFrequency === 'biweekly') && !isValidYMD(v.payAnchorDate)) {
      ctx.addIssue({ code: 'custom', path: ['payAnchorDate'], message: 'Indica una fecha de cobro' });
    }
  });
type FormValues = z.infer<typeof schema>;

export function toCentsSigned(v: string): number {
  const t = v.trim();
  if (t === '') return 0;
  const neg = t.startsWith('-');
  const c = parseAmountToCents(neg ? t.slice(1) : t) ?? 0;
  return neg ? -c : c;
}

export function OnboardingPage() {
  useApplyTheme(undefined);
  const auth = useAppAuth();
  const qc = useQueryClient();
  const { toast } = useFeedback();
  const online = useOnline();
  const today = todayInTimeZone(DEFAULT_TIME_ZONE);

  const {
    register,
    handleSubmit,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      displayName: auth.firstName ?? '',
      accountName: 'Cuenta principal',
      accountType: 'payroll',
      openingBalance: '',
      payFrequency: 'semimonthly',
      payDay1: '15',
      payDay2: '30',
      payAnchorDate: today,
      savingsTargetPercent: '10',
      timeZone: DEFAULT_TIME_ZONE,
    },
  });
  const freq = watch('payFrequency');

  const onSubmit = handleSubmit(async (v) => {
    const payDays =
      v.payFrequency === 'semimonthly'
        ? [Number(v.payDay1), Number(v.payDay2)].sort((a, b) => a - b)
        : v.payFrequency === 'monthly'
          ? [Number(v.payDay1)]
          : [];
    const anchor =
      v.payFrequency === 'weekly' || v.payFrequency === 'biweekly'
        ? v.payAnchorDate
        : `${today.slice(0, 8)}${String(Math.min(payDays[0] ?? 1, 28)).padStart(2, '0')}`;
    try {
      const res = await api.put<{ profile: ProfileDTO }>('/profile', {
        displayName: v.displayName,
        timeZone: v.timeZone,
        payFrequency: v.payFrequency,
        payDays,
        payAnchorDate: anchor,
        savingsTargetPercent: v.savingsTargetPercent === '' ? 0 : Number(v.savingsTargetPercent),
        initialAccount: { name: v.accountName, type: v.accountType, openingBalanceCents: toCentsSigned(v.openingBalance) },
      });
      qc.setQueryData(qk.profile, res.profile);
      await qc.invalidateQueries({ predicate: (q) => q.queryKey[0] !== 'profile' });
      toast('¡Listo! Tu cuenta está configurada');
    } catch (err) {
      toast(errorMessage(err), { tone: 'error' });
    }
  });

  return (
    <div className="mx-auto max-w-lg px-4 py-8">
      <h1 className="text-2xl font-bold">Bienvenido a Mis Finanzas</h1>
      <p className="mt-1 text-muted-foreground">Configura lo básico. Podrás cambiarlo después en Ajustes.</p>
      <form onSubmit={onSubmit} noValidate className="mt-6 flex flex-col gap-5">
        <Card>
          <CardContent className="flex flex-col gap-4">
            <Field label="Tu nombre" htmlFor="ob-name" error={errors.displayName?.message}>
              <Input id="ob-name" autoComplete="given-name" {...register('displayName')} />
            </Field>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="flex flex-col gap-4">
            <h2 className="font-semibold">Cuenta principal</h2>
            <Field label="Nombre" htmlFor="ob-acc" error={errors.accountName?.message}>
              <Input id="ob-acc" {...register('accountName')} />
            </Field>
            <Field label="Tipo" htmlFor="ob-acc-type">
              <Select id="ob-acc-type" {...register('accountType')}>
                {ACCOUNT_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {ACCOUNT_TYPE_LABELS[t]}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Saldo actual" htmlFor="ob-bal" error={errors.openingBalance?.message} hint="Lo que tienes hoy en esta cuenta.">
              <AmountInput id="ob-bal" {...register('openingBalance')} />
            </Field>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="flex flex-col gap-4">
            <h2 className="font-semibold">Ingresos</h2>
            <p className="-mt-2 text-xs text-muted-foreground">
              Es una previsión para calcular periodos: no se registra ningún ingreso automáticamente.
            </p>
            <Field label="Frecuencia de cobro" htmlFor="ob-freq">
              <Select id="ob-freq" {...register('payFrequency')}>
                {PAY_FREQUENCIES.map((f) => (
                  <option key={f} value={f}>
                    {PAY_FREQUENCY_LABELS[f]}
                  </option>
                ))}
              </Select>
            </Field>
            {(freq === 'monthly' || freq === 'semimonthly') && (
              <div className="grid grid-cols-2 gap-3">
                <Field label={freq === 'semimonthly' ? 'Primer día de cobro' : 'Día de cobro'} htmlFor="ob-d1" error={errors.payDay1?.message}>
                  <Input id="ob-d1" inputMode="numeric" {...register('payDay1')} />
                </Field>
                {freq === 'semimonthly' && (
                  <Field label="Segundo día de cobro" htmlFor="ob-d2" error={errors.payDay2?.message}>
                    <Input id="ob-d2" inputMode="numeric" {...register('payDay2')} />
                  </Field>
                )}
              </div>
            )}
            {(freq === 'weekly' || freq === 'biweekly') && (
              <Field label="Una fecha en la que cobraste (o cobrarás)" htmlFor="ob-anchor" error={errors.payAnchorDate?.message}>
                <Input id="ob-anchor" type="date" {...register('payAnchorDate')} />
              </Field>
            )}
            <Field label="Porcentaje objetivo de ahorro" htmlFor="ob-pct" error={errors.savingsTargetPercent?.message}>
              <Input id="ob-pct" inputMode="decimal" {...register('savingsTargetPercent')} />
            </Field>
            <Field label="Zona horaria" htmlFor="ob-tz">
              <Select id="ob-tz" {...register('timeZone')}>
                {TIME_ZONES.map((z) => (
                  <option key={z.value} value={z.value}>
                    {z.label}
                  </option>
                ))}
              </Select>
            </Field>
          </CardContent>
        </Card>

        <Button type="submit" size="lg" disabled={isSubmitting || !online}>
          {isSubmitting ? 'Guardando…' : 'Comenzar'}
        </Button>
      </form>
    </div>
  );
}
