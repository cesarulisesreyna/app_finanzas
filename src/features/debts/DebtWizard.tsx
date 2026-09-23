import { useState } from 'react';
import { Sheet } from '@/components/ui/sheet';
import { Field, Input, Select } from '@/components/ui/input';
import { AmountInput, Money, withFormData } from '@/components/common';
import { Choices, DateQuickPick, Summary, Wizard, type WizardStep } from '@/components/wizard';
import { useFeedback } from '@/components/feedback';
import { api, errorMessage } from '@/lib/api-client';
import { useAccounts, useFinanceMutation, useProfile } from '@/lib/queries';
import { useOnline } from '@/lib/online';
import { addMonthsClamped, formatYMDShort, todayInTimeZone } from '@shared/dates';
import { nextOccurrenceOnOrAfter } from '@shared/recurrence';
import { parseAmountToCents } from '@shared/money';

type Plan = 'fixed' | 'flexible';
type Every = 'weekly' | 'biweekly' | 'semimonthly' | 'monthly';

const EVERY_LABELS: Record<Every, string> = {
  weekly: 'Cada semana',
  biweekly: 'Cada 14 días',
  semimonthly: 'Cada quincena',
  monthly: 'Cada mes',
};

/**
 * Alta de deuda en pasos cortos. Solo son obligatorios el nombre y cuánto se
 * debe hoy; el plan de pagos y la fecha límite son opcionales.
 */
function DebtWizardSheetForm({ onClose }: { onClose: () => void }) {
  const profile = useProfile();
  const accounts = useAccounts();
  const { toast } = useFeedback();
  const online = useOnline();
  const today = todayInTimeZone(profile.data?.timeZone);
  const active = (accounts.data ?? []).filter((a) => !a.archivedAt);

  const [step, setStep] = useState(0);
  const [name, setName] = useState('');
  const [creditor, setCreditor] = useState('');
  const [owed, setOwed] = useState('');
  const [original, setOriginal] = useState('');
  const [plan, setPlan] = useState<Plan | ''>('');
  const [payment, setPayment] = useState('');
  const [every, setEvery] = useState<Every | ''>('monthly');
  const [nextDate, setNextDate] = useState(addMonthsClamped(today, 1));
  const [days, setDays] = useState({ d1: '15', d2: '30' });
  const [accountId, setAccountId] = useState(active.find((a) => a.isDefault)?.id ?? active[0]?.id ?? '');
  const [deadline, setDeadline] = useState('');
  const [interest, setInterest] = useState('');
  const [error, setError] = useState<string | null>(null);

  const owedCents = parseAmountToCents(owed) ?? 0;
  const originalCents = parseAmountToCents(original) ?? 0;
  const paymentCents = parseAmountToCents(payment) ?? 0;
  const fixed = plan === 'fixed';
  const validDay = (s: string) => /^\d{1,2}$/.test(s) && +s >= 1 && +s <= 31;
  const firstDue =
    every === 'semimonthly' && validDay(days.d1) && validDay(days.d2)
      ? nextOccurrenceOnOrAfter({ frequency: 'semimonthly', startDate: today, daysOfMonth: [+days.d1, +days.d2] }, today)
      : nextDate;

  const fail = (msg: string) => {
    setError(msg);
    return false;
  };
  const ok = () => {
    setError(null);
    return true;
  };

  const save = useFinanceMutation(() =>
    api.post('/debts', {
      name: name.trim(),
      creditor: creditor.trim() || null,
      originalAmountCents: Math.max(originalCents, owedCents),
      openingOutstandingCents: owedCents,
      startDate: today,
      dueDate: deadline || null,
      expectedPaymentCents: fixed ? paymentCents : null,
      frequency: fixed ? every || null : null,
      interestNote: interest.trim() || null,
      recurring:
        fixed && accountId && firstDue
          ? {
              accountId,
              firstDueDate: firstDue,
              daysOfMonth: every === 'semimonthly' ? [+days.d1, +days.d2].sort((a, b) => a - b) : null,
            }
          : null,
    }),
  );

  const errorLine = error && (
    <p className="text-sm text-danger" role="alert">
      {error}
    </p>
  );

  const steps: WizardStep[] = [
    {
      id: 'name',
      question: '¿A quién o qué le debes?',
      hint: 'Por ejemplo: tarjeta de crédito, préstamo de un familiar, crédito del coche.',
      validate: () => (name.trim() ? ok() : fail('Escribe un nombre para reconocerla')),
      content: (
        <>
          <Input id="dw-name" aria-label="Nombre de la deuda" placeholder="Tarjeta Oro" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
          <Field label="¿Con quién? (opcional)" htmlFor="dw-cred">
            <Input id="dw-cred" placeholder="Banco, persona o tienda" value={creditor} maxLength={80} onChange={(e) => setCreditor(e.target.value)} />
          </Field>
          {errorLine}
        </>
      ),
    },
    {
      id: 'owed',
      question: '¿Cuánto debes hoy?',
      hint: 'Lo que te falta pagar. Registrarla no resta dinero de tus cuentas.',
      validate: () => {
        if (owedCents <= 0) return fail('Escribe cuánto debes');
        if (original && originalCents < owedCents) return fail('Lo que debías al inicio no puede ser menor a lo que debes hoy');
        return ok();
      },
      content: (
        <>
          <AmountInput id="dw-owed" aria-label="Cuánto debes hoy" large value={owed} onChange={(e) => setOwed(e.target.value)} />
          <Field label="¿Cuánto era al principio? (opcional)" htmlFor="dw-orig" hint="Sirve para ver cuánto llevas pagado.">
            <AmountInput id="dw-orig" value={original} onChange={(e) => setOriginal(e.target.value)} />
          </Field>
          {errorLine}
        </>
      ),
    },
    {
      id: 'plan',
      question: '¿Cómo la vas pagando?',
      validate: () => (plan ? ok() : fail('Elige una opción')),
      content: (
        <>
          <Choices<Plan>
            label="Forma de pago"
            columns={1}
            value={plan}
            onChange={(v) => {
              setPlan(v);
              setError(null);
            }}
            options={[
              { value: 'fixed', label: 'Pago una cantidad fija', description: 'Te recordamos cada pago y lo apartamos de tu disponible.' },
              { value: 'flexible', label: 'Pago cuando puedo', description: 'Registras abonos cuando quieras.' },
            ]}
          />
          {errorLine}
        </>
      ),
    },
  ];

  if (fixed) {
    steps.push({
      id: 'payment',
      question: '¿Cuánto pagas y cada cuándo?',
      validate: () => {
        if (paymentCents <= 0) return fail('Escribe cuánto pagas cada vez');
        if (paymentCents > owedCents) return fail('El pago no puede ser mayor a lo que debes');
        if (!every) return fail('Elige cada cuándo pagas');
        return ok();
      },
      content: (
        <>
          <AmountInput id="dw-pay" aria-label="Cuánto pagas cada vez" large value={payment} onChange={(e) => setPayment(e.target.value)} />
          <Choices<Every>
            label="Frecuencia"
            value={every}
            onChange={setEvery}
            options={(Object.keys(EVERY_LABELS) as Every[]).map((k) => ({ value: k, label: EVERY_LABELS[k] }))}
          />
          {errorLine}
        </>
      ),
    });
    steps.push({
      id: 'next',
      question: every === 'semimonthly' ? '¿Qué días del mes pagas?' : '¿Cuándo es tu próximo pago?',
      validate: () => {
        if (every === 'semimonthly' && (!validDay(days.d1) || !validDay(days.d2) || days.d1 === days.d2)) {
          return fail('Indica dos días distintos del mes, entre 1 y 31');
        }
        return firstDue ? ok() : fail('Elige una fecha');
      },
      content: (
        <>
          {every === 'semimonthly' ? (
            <div className="grid grid-cols-2 gap-3">
              <Field label="Primer día" htmlFor="dw-d1">
                <Input id="dw-d1" inputMode="numeric" value={days.d1} onChange={(e) => setDays((d) => ({ ...d, d1: e.target.value }))} />
              </Field>
              <Field label="Segundo día" htmlFor="dw-d2">
                <Input id="dw-d2" inputMode="numeric" value={days.d2} onChange={(e) => setDays((d) => ({ ...d, d2: e.target.value }))} />
              </Field>
            </div>
          ) : (
            <DateQuickPick label="Próximo pago" today={today} value={nextDate} onChange={setNextDate} shortcuts={['today', 'week', 'twoWeeks', 'month']} />
          )}
          {active.length > 1 && (
            <Field label="¿De qué cuenta sale el pago?" htmlFor="dw-acc">
              <Select id="dw-acc" value={accountId} onChange={(e) => setAccountId(e.target.value)}>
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
    });
  }

  steps.push(
    {
      id: 'deadline',
      question: '¿Tiene fecha límite o interés?',
      hint: 'Opcional. El interés es solo una nota; no se calcula.',
      optional: true,
      onSkip: () => {
        setDeadline('');
        setInterest('');
      },
      content: (
        <>
          <Field label="Fecha límite para liquidarla" htmlFor="dw-deadline">
            <Input id="dw-deadline" type="date" min={today} value={deadline} onChange={(e) => setDeadline(e.target.value)} />
          </Field>
          <Field label="Interés" htmlFor="dw-int">
            <Input id="dw-int" placeholder="3% mensual" value={interest} maxLength={120} onChange={(e) => setInterest(e.target.value)} />
          </Field>
        </>
      ),
    },
    {
      id: 'summary',
      question: 'Revisa tu deuda',
      content: (
        <Summary
          rows={[
            { label: 'Deuda', value: creditor.trim() ? `${name} (${creditor})` : name, onEdit: () => setStep(0) },
            { label: 'Debes hoy', value: <Money cents={owedCents} />, onEdit: () => setStep(1) },
            ...(originalCents > owedCents ? [{ label: 'Llevas pagado', value: <Money cents={originalCents - owedCents} /> }] : []),
            {
              label: 'Pagos',
              value: fixed ? (
                <span>
                  <Money cents={paymentCents} /> {every ? EVERY_LABELS[every].toLowerCase() : ''}
                </span>
              ) : (
                'Cuando puedas'
              ),
              onEdit: () => setStep(2),
            },
            ...(fixed && firstDue ? [{ label: 'Próximo pago', value: formatYMDShort(firstDue) }] : []),
            ...(deadline ? [{ label: 'Fecha límite', value: formatYMDShort(deadline) }] : []),
          ]}
        />
      ),
    },
  );

  return (
    <Sheet open onOpenChange={(o) => !o && onClose()} title="Nueva deuda">
      <Wizard
        steps={steps}
        index={step}
        onIndexChange={(n) => {
          setError(null);
          setStep(n);
        }}
        finishLabel="Guardar deuda"
        pending={save.isPending}
        disabled={!online}
        onFinish={async () => {
          try {
            await save.mutateAsync(undefined);
            toast('Deuda guardada');
            onClose();
          } catch (err) {
            toast(errorMessage(err), { tone: 'error' });
          }
        }}
      />
    </Sheet>
  );
}

export const DebtWizardSheet = withFormData(DebtWizardSheetForm);
