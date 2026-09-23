import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useAppAuth } from '@/lib/auth';
import { Field, Input, Select } from '@/components/ui/input';
import { AmountInput, Money } from '@/components/common';
import { Choices, Wizard, type WizardStep } from '@/components/wizard';
import { useFeedback } from '@/components/feedback';
import { api, errorMessage } from '@/lib/api-client';
import { useOnline } from '@/lib/online';
import { qk } from '@/lib/queries';
import { useApplyTheme } from '@/app/theme';
import type { ProfileDTO } from '@shared/domain';
import { currentPayPeriod, type PayFrequency, type PaySchedule } from '@shared/periods';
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

export function toCentsSigned(v: string): number {
  const t = v.trim();
  if (t === '') return 0;
  const neg = t.startsWith('-');
  const c = parseAmountToCents(neg ? t.slice(1) : t) ?? 0;
  return neg ? -c : c;
}

const FREQ_OPTIONS: { value: PayFrequency; label: string; description: string }[] = [
  { value: 'semimonthly', label: 'Cada quincena', description: 'Dos días fijos del mes' },
  { value: 'monthly', label: 'Cada mes', description: 'Un día fijo' },
  { value: 'biweekly', label: 'Cada 14 días', description: 'Cada dos semanas' },
  { value: 'weekly', label: 'Cada semana', description: 'El mismo día' },
];

const SAVE_OPTIONS = ['0', '5', '10', '15', '20', '25'] as const;

export function OnboardingPage() {
  useApplyTheme(undefined);
  const auth = useAppAuth();
  const qc = useQueryClient();
  const { toast } = useFeedback();
  const online = useOnline();
  const today = todayInTimeZone(DEFAULT_TIME_ZONE);

  const [step, setStep] = useState(0);
  const [name, setName] = useState(auth.firstName ?? '');
  const [freq, setFreq] = useState<PayFrequency>('semimonthly');
  const [days, setDays] = useState({ d1: '15', d2: '30' });
  const [anchor, setAnchor] = useState(today);
  const [pay, setPay] = useState('');
  const [autoSalary, setAutoSalary] = useState(true);
  const [haveAll, setHaveAll] = useState<'all' | 'other' | ''>('');
  const [balance, setBalance] = useState('');
  const [accountName, setAccountName] = useState('Cuenta principal');
  const [savePct, setSavePct] = useState<(typeof SAVE_OPTIONS)[number]>('10');
  const [timeZone, setTimeZone] = useState(DEFAULT_TIME_ZONE);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const payCents = parseAmountToCents(pay) ?? 0;
  const validDay = (s: string) => /^\d{1,2}$/.test(s) && +s >= 1 && +s <= 31;
  const schedule = (): PaySchedule => {
    const payDays = freq === 'semimonthly' ? [+days.d1, +days.d2].sort((a, b) => a - b) : freq === 'monthly' ? [+days.d1] : [];
    const payAnchorDate =
      freq === 'weekly' || freq === 'biweekly' ? anchor : `${today.slice(0, 8)}${String(Math.min(payDays[0] ?? 1, 28)).padStart(2, '0')}`;
    return { payFrequency: freq, payDays, payAnchorDate };
  };
  const scheduleValid =
    freq === 'weekly' || freq === 'biweekly' ? isValidYMD(anchor) : validDay(days.d1) && (freq !== 'semimonthly' || (validDay(days.d2) && days.d1 !== days.d2));
  const lastPayDate = scheduleValid ? currentPayPeriod(schedule(), today).from : null;

  const fail = (m: string) => {
    setError(m);
    return false;
  };
  const ok = () => {
    setError(null);
    return true;
  };
  const errorLine = error && (
    <p className="text-sm text-danger" role="alert">
      {error}
    </p>
  );

  const finish = async () => {
    setSaving(true);
    try {
      const res = await api.put<{ profile: ProfileDTO }>('/profile', {
        displayName: name.trim(),
        timeZone,
        ...schedule(),
        payAmountCents: payCents > 0 ? payCents : null,
        autoSalary: payCents > 0 && autoSalary,
        savingsTargetPercent: Number(savePct),
        initialAccount: {
          name: accountName.trim() || 'Cuenta principal',
          type: 'payroll',
          openingBalanceCents: haveAll === 'all' ? payCents : toCentsSigned(balance),
        },
      });
      qc.setQueryData(qk.profile, res.profile);
      await qc.invalidateQueries({ predicate: (q) => q.queryKey[0] !== 'profile' });
      toast(`¡Listo, ${name.trim()}! Ya puedes registrar tus gastos`);
    } catch (err) {
      toast(errorMessage(err), { tone: 'error' });
    } finally {
      setSaving(false);
    }
  };

  const steps: WizardStep[] = [
    {
      id: 'name',
      question: '¿Cómo te llamas?',
      hint: 'Vamos a preparar tu app en menos de un minuto.',
      validate: () => (name.trim() ? ok() : fail('Escribe tu nombre')),
      content: (
        <>
          <Input id="ob-name" aria-label="Tu nombre" autoComplete="given-name" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
          {errorLine}
        </>
      ),
    },
    {
      id: 'freq',
      question: '¿Cada cuándo te pagan?',
      validate: () => (scheduleValid ? ok() : fail(freq === 'semimonthly' ? 'Indica dos días distintos, entre 1 y 31' : 'Revisa el día de pago')),
      content: (
        <>
          <Choices<PayFrequency> label="Frecuencia de pago" value={freq} onChange={setFreq} options={FREQ_OPTIONS} />
          {(freq === 'semimonthly' || freq === 'monthly') && (
            <div className="grid grid-cols-2 gap-3">
              <Field label={freq === 'semimonthly' ? 'Primer día' : 'Día de pago'} htmlFor="ob-d1">
                <Input id="ob-d1" inputMode="numeric" value={days.d1} onChange={(e) => setDays((d) => ({ ...d, d1: e.target.value }))} />
              </Field>
              {freq === 'semimonthly' && (
                <Field label="Segundo día" htmlFor="ob-d2">
                  <Input id="ob-d2" inputMode="numeric" value={days.d2} onChange={(e) => setDays((d) => ({ ...d, d2: e.target.value }))} />
                </Field>
              )}
            </div>
          )}
          {(freq === 'weekly' || freq === 'biweekly') && (
            <Field label="Una fecha en la que te pagaron" htmlFor="ob-anchor">
              <Input id="ob-anchor" type="date" value={anchor} onChange={(e) => setAnchor(e.target.value)} />
            </Field>
          )}
          {errorLine}
        </>
      ),
    },
    {
      id: 'pay',
      question: '¿Cuánto te pagan cada vez?',
      hint: 'Lo que te llega a la cuenta. Si varía, pon un promedio; puedes omitirlo.',
      optional: true,
      onSkip: () => {
        setPay('');
        if (haveAll === 'all') setHaveAll('');
      },
      validate: () => (payCents > 0 ? ok() : fail('Escribe cuánto te pagan o pulsa «Omitir»')),
      content: (
        <>
          <AmountInput id="ob-pay" aria-label="Cuánto te pagan" large value={pay} onChange={(e) => setPay(e.target.value)} />
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0" checked={autoSalary} onChange={(e) => setAutoSalary(e.target.checked)} />
            <span>Sumarlo solo cada día de pago. Si un día cambia, lo ajustas en Movimientos.</span>
          </label>
          {errorLine}
        </>
      ),
    },
    {
      id: 'balance',
      question: '¿Cuánto tienes hoy?',
      hint: lastPayDate ? `Tu último pago fue el ${formatYMDShort(lastPayDate)}.` : undefined,
      validate: () => {
        if (payCents > 0 && !haveAll) return fail('Elige una opción');
        if (haveAll !== 'all' && balance.trim() !== '' && parseAmountToCents(balance.trim().replace(/^-/, '')) === null) {
          return fail('Importe inválido (máximo dos decimales)');
        }
        return ok();
      },
      content: (
        <>
          {payCents > 0 && (
            <Choices<'all' | 'other'>
              label="¿Cuánto te queda?"
              value={haveAll}
              onChange={setHaveAll}
              options={[
                { value: 'all', label: 'Todo mi pago', description: `Empiezo con ${formatShort(payCents)}` },
                { value: 'other', label: 'Otra cantidad', description: 'Ya gasté algo, o tengo más' },
              ]}
            />
          )}
          {(payCents === 0 || haveAll === 'other') && (
            <Field label="Dinero en tu cuenta ahora" htmlFor="ob-bal">
              <AmountInput id="ob-bal" large value={balance} onChange={(e) => setBalance(e.target.value)} />
            </Field>
          )}
          <Field label="Nombre de tu cuenta" htmlFor="ob-acc" hint="Luego puedes agregar efectivo u otras cuentas.">
            <Input id="ob-acc" value={accountName} maxLength={60} onChange={(e) => setAccountName(e.target.value)} />
          </Field>
          {errorLine}
        </>
      ),
    },
    {
      id: 'save',
      question: '¿Cuánto quieres ahorrar de cada pago?',
      hint: 'Cuando entre tu sueldo te sugeriremos apartarlo. Nunca se aparta sin tu confirmación.',
      content: (
        <>
          <Choices<(typeof SAVE_OPTIONS)[number]>
            label="Porcentaje de ahorro"
            columns={3}
            value={savePct}
            onChange={setSavePct}
            options={SAVE_OPTIONS.map((p) => ({
              value: p,
              label: p === '0' ? 'Nada' : `${p}%`,
              description: payCents > 0 && p !== '0' ? formatShort(Math.floor((payCents * +p) / 100)) : undefined,
            }))}
          />
          <Field label="Zona horaria" htmlFor="ob-tz">
            <Select id="ob-tz" value={timeZone} onChange={(e) => setTimeZone(e.target.value)}>
              {TIME_ZONES.map((z) => (
                <option key={z.value} value={z.value}>
                  {z.label}
                </option>
              ))}
            </Select>
          </Field>
          {payCents > 0 && haveAll && (
            <p className="rounded-xl bg-accent px-3 py-2 text-sm text-accent-foreground">
              Empiezas con <Money cents={haveAll === 'all' ? payCents : toCentsSigned(balance)} className="font-bold" /> y cobras{' '}
              <Money cents={payCents} className="font-bold" /> {FREQ_OPTIONS.find((f) => f.value === freq)?.label.toLowerCase()}.
            </p>
          )}
        </>
      ),
    },
  ];

  return (
    <div className="mx-auto flex min-h-dvh max-w-md flex-col px-4 py-8">
      <div className="mb-8 flex items-center gap-2 font-bold">
        <img src="/icons/favicon.svg" alt="" className="h-8 w-8" /> Mis Finanzas
      </div>
      <Wizard
        steps={steps}
        index={step}
        onIndexChange={(n) => {
          setError(null);
          setStep(n);
        }}
        finishLabel="Comenzar"
        pending={saving}
        disabled={!online}
        onFinish={finish}
      />
    </div>
  );
}

function formatShort(cents: number): string {
  return new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN', maximumFractionDigits: 0 }).format(Math.floor(cents / 100));
}
