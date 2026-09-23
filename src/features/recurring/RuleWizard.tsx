import { useState } from 'react';
import { Sheet } from '@/components/ui/sheet';
import { Field, Input, Select } from '@/components/ui/input';
import { AmountInput, CategoryIcon, Money, withFormData } from '@/components/common';
import { Choices, DateQuickPick, Summary, Wizard, type WizardStep } from '@/components/wizard';
import { useFeedback } from '@/components/feedback';
import { api, errorMessage } from '@/lib/api-client';
import { useAccounts, useCategories, useFinanceMutation, useProfile } from '@/lib/queries';
import { useOnline } from '@/lib/online';
import { cn } from '@/lib/utils';
import { formatYMDShort, todayInTimeZone } from '@shared/dates';
import { nextOccurrenceOnOrAfter, type Frequency } from '@shared/recurrence';
import { parseAmountToCents } from '@shared/money';

const EVERY: { value: Frequency; label: string }[] = [
  { value: 'monthly', label: 'Cada mes' },
  { value: 'semimonthly', label: 'Cada quincena' },
  { value: 'biweekly', label: 'Cada 14 días' },
  { value: 'weekly', label: 'Cada semana' },
  { value: 'yearly', label: 'Cada año' },
];

/** Sugerencias frecuentes: ponen el nombre y eligen la categoría. */
const SUGGESTIONS: { name: string; category: string }[] = [
  { name: 'Renta', category: 'Vivienda' },
  { name: 'Internet', category: 'Servicios' },
  { name: 'Celular', category: 'Servicios' },
  { name: 'Luz', category: 'Servicios' },
  { name: 'Agua', category: 'Servicios' },
  { name: 'Gas', category: 'Servicios' },
  { name: 'Streaming', category: 'Entretenimiento' },
  { name: 'Gimnasio', category: 'Salud' },
  { name: 'Colegiatura', category: 'Educación' },
];

function RuleWizardSheetForm({ onClose }: { onClose: () => void }) {
  const profile = useProfile();
  const accounts = useAccounts();
  const categories = useCategories();
  const { toast } = useFeedback();
  const online = useOnline();
  const today = todayInTimeZone(profile.data?.timeZone);
  const active = (accounts.data ?? []).filter((a) => !a.archivedAt);
  const expenseCats = (categories.data?.items ?? []).filter((c) => c.type === 'expense' && !c.archivedAt);

  const [step, setStep] = useState(0);
  const [name, setName] = useState('');
  const [amount, setAmount] = useState('');
  const [estimate, setEstimate] = useState(false);
  const [every, setEvery] = useState<Frequency | ''>('monthly');
  const [nextDate, setNextDate] = useState(today);
  const [days, setDays] = useState({ d1: '15', d2: '30' });
  const [categoryId, setCategoryId] = useState('');
  const [accountId, setAccountId] = useState(active.find((a) => a.isDefault)?.id ?? active[0]?.id ?? '');
  const [error, setError] = useState<string | null>(null);

  const amountCents = parseAmountToCents(amount) ?? 0;
  const validDay = (s: string) => /^\d{1,2}$/.test(s) && +s >= 1 && +s <= 31;
  const semi = every === 'semimonthly';
  const firstDue =
    semi && validDay(days.d1) && validDay(days.d2)
      ? nextOccurrenceOnOrAfter({ frequency: 'semimonthly', startDate: today, daysOfMonth: [+days.d1, +days.d2] }, today)
      : nextDate;
  const category = expenseCats.find((c) => c.id === categoryId);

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

  const save = useFinanceMutation(() =>
    api.post('/recurring', {
      name: name.trim(),
      expectedAmountCents: amountCents,
      amountIsEstimate: estimate,
      categoryId,
      accountId,
      frequency: every,
      startDate: firstDue,
      daysOfMonth: semi ? [+days.d1, +days.d2].sort((a, b) => a - b) : null,
    }),
  );

  const steps: WizardStep[] = [
    {
      id: 'what',
      question: '¿Qué pagas?',
      validate: () => (name.trim() ? ok() : fail('Escribe o elige qué pagas')),
      content: (
        <>
          <Input id="rw-name" aria-label="Nombre del pago" placeholder="Renta, internet, Netflix…" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
          <div className="flex flex-wrap gap-2" aria-label="Sugerencias">
            {SUGGESTIONS.map((s) => (
              <button
                key={s.name}
                type="button"
                onClick={() => {
                  setName(s.name);
                  const cat = expenseCats.find((c) => c.name === s.category);
                  if (cat) setCategoryId(cat.id);
                  setError(null);
                }}
                className={cn(
                  'min-h-10 rounded-full border px-3 text-sm font-medium',
                  name === s.name ? 'border-primary bg-accent text-accent-foreground' : 'border-border bg-card',
                )}
              >
                {s.name}
              </button>
            ))}
          </div>
          {errorLine}
        </>
      ),
    },
    {
      id: 'amount',
      question: `¿Cuánto pagas de ${name.trim() || 'esto'}?`,
      validate: () => (amountCents > 0 ? ok() : fail('Escribe cuánto pagas')),
      content: (
        <>
          <AmountInput id="rw-amount" aria-label="Importe" large value={amount} onChange={(e) => setAmount(e.target.value)} />
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" className="h-5 w-5" checked={estimate} onChange={(e) => setEstimate(e.target.checked)} />
            Cambia cada vez (es un aproximado)
          </label>
          {errorLine}
        </>
      ),
    },
    {
      id: 'every',
      question: '¿Cada cuándo lo pagas?',
      validate: () => (every ? ok() : fail('Elige una opción')),
      content: (
        <>
          <Choices<Frequency> label="Frecuencia" value={every} onChange={setEvery} options={EVERY} />
          {errorLine}
        </>
      ),
    },
    {
      id: 'when',
      question: semi ? '¿Qué días del mes lo pagas?' : '¿Cuándo es el próximo pago?',
      hint: every === 'monthly' ? 'Si el día no existe en algún mes (como el 31), se usa el último día.' : undefined,
      validate: () => {
        if (semi && (!validDay(days.d1) || !validDay(days.d2) || days.d1 === days.d2)) return fail('Indica dos días distintos, entre 1 y 31');
        return firstDue ? ok() : fail('Elige una fecha');
      },
      content: (
        <>
          {semi ? (
            <div className="grid grid-cols-2 gap-3">
              <Field label="Primer día" htmlFor="rw-d1">
                <Input id="rw-d1" inputMode="numeric" value={days.d1} onChange={(e) => setDays((d) => ({ ...d, d1: e.target.value }))} />
              </Field>
              <Field label="Segundo día" htmlFor="rw-d2">
                <Input id="rw-d2" inputMode="numeric" value={days.d2} onChange={(e) => setDays((d) => ({ ...d, d2: e.target.value }))} />
              </Field>
            </div>
          ) : (
            <DateQuickPick label="Próximo pago" today={today} value={nextDate} onChange={setNextDate} shortcuts={['today', 'tomorrow', 'week', 'month']} />
          )}
          {errorLine}
        </>
      ),
    },
    {
      id: 'category',
      question: '¿En qué categoría va?',
      validate: () => (categoryId ? ok() : fail('Elige una categoría')),
      content: (
        <>
          <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Categoría">
            {expenseCats.map((c) => (
              <button
                key={c.id}
                type="button"
                role="radio"
                aria-checked={categoryId === c.id}
                onClick={() => setCategoryId(c.id)}
                className={cn(
                  'flex min-h-[68px] flex-col items-center justify-center gap-1 rounded-xl border p-2 text-xs font-semibold',
                  categoryId === c.id ? 'border-primary bg-accent text-accent-foreground ring-1 ring-primary' : 'border-border bg-card',
                )}
              >
                <CategoryIcon icon={c.icon} color={c.color} className="h-7 w-7" />
                <span className="line-clamp-1">{c.name}</span>
              </button>
            ))}
          </div>
          {active.length > 1 && (
            <Field label="¿De qué cuenta sale?" htmlFor="rw-acc">
              <Select id="rw-acc" value={accountId} onChange={(e) => setAccountId(e.target.value)}>
                {active.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </Select>
            </Field>
          )}
          {errorLine}
        </>
      ),
    },
    {
      id: 'summary',
      question: 'Revisa tu pago',
      hint: 'No se descuenta nada hasta que lo marques como pagado. Mientras tanto se aparta de tu disponible.',
      content: (
        <Summary
          rows={[
            { label: 'Pago', value: name, onEdit: () => setStep(0) },
            {
              label: 'Importe',
              value: (
                <span>
                  <Money cents={amountCents} />
                  {estimate ? ' aprox.' : ''}
                </span>
              ),
              onEdit: () => setStep(1),
            },
            { label: 'Frecuencia', value: EVERY.find((e) => e.value === every)?.label ?? '', onEdit: () => setStep(2) },
            { label: 'Próximo pago', value: firstDue ? formatYMDShort(firstDue) : '', onEdit: () => setStep(3) },
            { label: 'Categoría', value: category?.name ?? '', onEdit: () => setStep(4) },
          ]}
        />
      ),
    },
  ];

  return (
    <Sheet open onOpenChange={(o) => !o && onClose()} title="Nuevo pago recurrente">
      <Wizard
        steps={steps}
        index={step}
        onIndexChange={(n) => {
          setError(null);
          setStep(n);
        }}
        finishLabel="Guardar pago"
        pending={save.isPending}
        disabled={!online}
        onFinish={async () => {
          try {
            await save.mutateAsync(undefined);
            toast(`${name.trim()} guardado`);
            onClose();
          } catch (err) {
            toast(errorMessage(err), { tone: 'error' });
          }
        }}
      />
    </Sheet>
  );
}

export const RuleWizardSheet = withFormData(RuleWizardSheetForm);
