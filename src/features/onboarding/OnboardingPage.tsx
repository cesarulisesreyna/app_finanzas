import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useAppAuth } from '@/lib/auth';
import { useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Field, Input, Select } from '@/components/ui/input';
import { Card, CardContent, Segmented } from '@/components/ui/misc';
import { AmountInput, Money } from '@/components/common';
import { useFeedback } from '@/components/feedback';
import { api, errorMessage } from '@/lib/api-client';
import { useOnline } from '@/lib/online';
import { qk } from '@/lib/queries';
import { useApplyTheme } from '@/app/theme';
import { ACCOUNT_TYPES, ACCOUNT_TYPE_LABELS, type ProfileDTO } from '@shared/domain';
import { PAY_FREQUENCIES, PAY_FREQUENCY_LABELS, currentPayPeriod, type PaySchedule } from '@shared/periods';
import { DEFAULT_TIME_ZONE, formatYMDShort, isValidYMD, todayInTimeZone } from '@shared/dates';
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
  return t === '' || parseAmountToCents(neg ? t.slice(1) : t) !== null;
}, { error: 'Importe inválido (máximo dos decimales)' });

const optionalAmount = z.string().refine((v) => v.trim() === '' || parseAmountToCents(v) !== null, {
  error: 'Importe inválido (máximo dos decimales)',
});

const schema = z
  .object({
    displayName: z.string().trim().min(1, { error: 'Escribe tu nombre' }).max(60),
    payFrequency: z.enum(PAY_FREQUENCIES),
    payDay1: z.string(),
    payDay2: z.string(),
    payAnchorDate: z.string(),
    payAmount: optionalAmount,
    accountName: z.string().trim().min(1, { error: 'Nombre de la cuenta' }).max(60),
    accountType: z.enum(ACCOUNT_TYPES),
    haveAll: z.enum(['all', 'other']),
    autoSalary: z.boolean(),
    openingBalance: signedAmount,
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
    if (v.haveAll === 'all' && !(parseAmountToCents(v.payAmount) ?? 0)) {
      ctx.addIssue({ code: 'custom', path: ['payAmount'], message: 'Escribe cuánto te pagan' });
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

function paySchedule(v: Pick<FormValues, 'payFrequency' | 'payDay1' | 'payDay2' | 'payAnchorDate'>, today: string): PaySchedule {
  const payDays =
    v.payFrequency === 'semimonthly'
      ? [Number(v.payDay1), Number(v.payDay2)].sort((a, b) => a - b)
      : v.payFrequency === 'monthly'
        ? [Number(v.payDay1)]
        : [];
  const payAnchorDate =
    v.payFrequency === 'weekly' || v.payFrequency === 'biweekly'
      ? v.payAnchorDate
      : `${today.slice(0, 8)}${String(Math.min(payDays[0] ?? 1, 28)).padStart(2, '0')}`;
  return { payFrequency: v.payFrequency, payDays, payAnchorDate };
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
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      displayName: auth.firstName ?? '',
      payFrequency: 'semimonthly',
      payDay1: '15',
      payDay2: '30',
      payAnchorDate: today,
      payAmount: '',
      accountName: 'Cuenta principal',
      accountType: 'payroll',
      haveAll: 'other',
      autoSalary: true,
      openingBalance: '',
      savingsTargetPercent: '10',
      timeZone: DEFAULT_TIME_ZONE,
    },
  });
  const freq = watch('payFrequency');
  const haveAll = watch('haveAll');
  const payAmountCents = parseAmountToCents(watch('payAmount')) ?? 0;

  // Fecha del último cobro según lo capturado, para preguntar "¿cuánto te queda de ese pago?".
  const values = watch();
  const validSchedule =
    freq === 'weekly' || freq === 'biweekly'
      ? isValidYMD(values.payAnchorDate)
      : /^\d{1,2}$/.test(values.payDay1) && (freq !== 'semimonthly' || /^\d{1,2}$/.test(values.payDay2));
  const lastPayDate = validSchedule ? currentPayPeriod(paySchedule(values, today), today).from : null;

  const onSubmit = handleSubmit(async (v) => {
    const schedule = paySchedule(v, today);
    const payAmount = parseAmountToCents(v.payAmount);
    const opening = v.haveAll === 'all' ? (payAmount ?? 0) : toCentsSigned(v.openingBalance);
    try {
      const res = await api.put<{ profile: ProfileDTO }>('/profile', {
        displayName: v.displayName,
        timeZone: v.timeZone,
        ...schedule,
        payAmountCents: payAmount && payAmount > 0 ? payAmount : null,
        autoSalary: !!payAmount && v.autoSalary,
        savingsTargetPercent: v.savingsTargetPercent === '' ? 0 : Number(v.savingsTargetPercent),
        initialAccount: { name: v.accountName, type: v.accountType, openingBalanceCents: opening },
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
      <p className="mt-1 text-muted-foreground">Partimos de tu sueldo. Podrás cambiar todo después en Ajustes.</p>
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
            <h2 className="font-semibold">1. Tu sueldo</h2>
            <Field label="¿Cada cuándo te pagan?" htmlFor="ob-freq">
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
                <Field label={freq === 'semimonthly' ? 'Primer día de pago' : 'Día de pago'} htmlFor="ob-d1" error={errors.payDay1?.message}>
                  <Input id="ob-d1" inputMode="numeric" {...register('payDay1')} />
                </Field>
                {freq === 'semimonthly' && (
                  <Field label="Segundo día de pago" htmlFor="ob-d2" error={errors.payDay2?.message}>
                    <Input id="ob-d2" inputMode="numeric" {...register('payDay2')} />
                  </Field>
                )}
              </div>
            )}
            {(freq === 'weekly' || freq === 'biweekly') && (
              <Field label="Una fecha en la que te pagaron (o te pagarán)" htmlFor="ob-anchor" error={errors.payAnchorDate?.message}>
                <Input id="ob-anchor" type="date" {...register('payAnchorDate')} />
              </Field>
            )}
            <Field
              label="¿Cuánto te pagan cada vez? (neto)"
              htmlFor="ob-pay"
              error={errors.payAmount?.message}
              hint="Lo que te llega a la cuenta."
            >
              <AmountInput id="ob-pay" {...register('payAmount')} />
            </Field>
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0" {...register('autoSalary')} />
              <span>
                <strong>Sumar mi sueldo automáticamente</strong> cada día de pago. Si un día te pagan distinto o no te pagan, lo
                corriges en Movimientos.
              </span>
            </label>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="flex flex-col gap-4">
            <h2 className="font-semibold">2. ¿Cuánto tienes hoy?</h2>
            {lastPayDate && (
              <p className="-mt-2 text-sm text-muted-foreground">
                Tu último pago fue el <strong>{formatYMDShort(lastPayDate)}</strong>. ¿Te queda todo o ya gastaste algo?
              </p>
            )}
            <Segmented
              label="¿Cuánto te queda?"
              value={haveAll}
              onChange={(v) => {
                setValue('haveAll', v, { shouldValidate: false });
                if (v === 'all' && payAmountCents > 0) setValue('openingBalance', '');
              }}
              options={[
                { value: 'all', label: 'Tengo todo mi pago' },
                { value: 'other', label: 'Tengo otra cantidad' },
              ]}
            />
            {haveAll === 'all' ? (
              <p className="rounded-xl bg-accent px-3 py-2 text-sm text-accent-foreground">
                {payAmountCents > 0 ? (
                  <>
                    Empezarás con <Money cents={payAmountCents} className="font-bold" /> en tu cuenta.
                  </>
                ) : (
                  'Escribe arriba cuánto te pagan.'
                )}
              </p>
            ) : (
              <Field label="¿Cuánto tienes ahora en tu cuenta?" htmlFor="ob-bal" error={errors.openingBalance?.message} hint="Si ya gastaste parte de tu pago, escribe lo que te queda.">
                <AmountInput id="ob-bal" {...register('openingBalance')} />
              </Field>
            )}
            <div className="grid grid-cols-2 gap-3">
              <Field label="Nombre de la cuenta" htmlFor="ob-acc" error={errors.accountName?.message}>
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
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="flex flex-col gap-4">
            <h2 className="font-semibold">3. Ahorro y zona horaria</h2>
            <Field label="¿Qué porcentaje de cada pago quieres ahorrar?" htmlFor="ob-pct" error={errors.savingsTargetPercent?.message}>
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
