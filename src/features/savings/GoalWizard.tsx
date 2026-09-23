import { useState } from 'react';
import { Sheet } from '@/components/ui/sheet';
import { Input } from '@/components/ui/input';
import { AmountInput, Money, withFormData } from '@/components/common';
import { DateQuickPick, Summary, Wizard, type WizardStep } from '@/components/wizard';
import { useFeedback } from '@/components/feedback';
import { api, errorMessage } from '@/lib/api-client';
import { useFinanceMutation, useProfile } from '@/lib/queries';
import { useOnline } from '@/lib/online';
import { cn } from '@/lib/utils';
import { diffDays, formatYMDShort, todayInTimeZone } from '@shared/dates';
import { parseAmountToCents } from '@shared/money';

const IDEAS = ['Fondo de emergencia', 'Vacaciones', 'Auto', 'Enganche de casa', 'Regalos', 'Estudios'];

function GoalWizardSheetForm({ onClose }: { onClose: () => void }) {
  const profile = useProfile();
  const { toast } = useFeedback();
  const online = useOnline();
  const today = todayInTimeZone(profile.data?.timeZone);
  const [step, setStep] = useState(0);
  const [name, setName] = useState('');
  const [target, setTarget] = useState('');
  const [date, setDate] = useState('');
  const [error, setError] = useState<string | null>(null);
  const targetCents = parseAmountToCents(target) ?? 0;

  // Cuánto habría que apartar por mes para llegar a tiempo (solo orientativo).
  const months = date ? Math.max(1, Math.round(diffDays(date, today) / 30.4)) : 0;
  const perMonth = months ? Math.ceil(targetCents / months) : 0;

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

  const save = useFinanceMutation(() => api.post('/savings/goals', { name: name.trim(), targetCents, targetDate: date || null }));

  const steps: WizardStep[] = [
    {
      id: 'name',
      question: '¿Para qué quieres ahorrar?',
      validate: () => (name.trim() ? ok() : fail('Escribe o elige una meta')),
      content: (
        <>
          <Input id="gw-name" aria-label="Nombre de la meta" placeholder="Fondo de emergencia" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
          <div className="flex flex-wrap gap-2" aria-label="Ideas">
            {IDEAS.map((idea) => (
              <button
                key={idea}
                type="button"
                onClick={() => setName(idea)}
                className={cn('min-h-10 rounded-full border px-3 text-sm font-medium', name === idea ? 'border-primary bg-accent text-accent-foreground' : 'border-border bg-card')}
              >
                {idea}
              </button>
            ))}
          </div>
          {errorLine}
        </>
      ),
    },
    {
      id: 'target',
      question: '¿Cuánto quieres juntar?',
      validate: () => (targetCents > 0 ? ok() : fail('Escribe cuánto quieres juntar')),
      content: (
        <>
          <AmountInput id="gw-target" aria-label="Meta" large value={target} onChange={(e) => setTarget(e.target.value)} />
          {errorLine}
        </>
      ),
    },
    {
      id: 'date',
      question: '¿Para cuándo lo quieres?',
      hint: 'Opcional. Te decimos cuánto apartar cada mes.',
      optional: true,
      onSkip: () => setDate(''),
      content: (
        <>
          <DateQuickPick label="Fecha objetivo" today={today} value={date} onChange={setDate} shortcuts={['threeMonths', 'sixMonths', 'year']} />
          {perMonth > 0 && (
            <p className="rounded-xl bg-accent px-3 py-2 text-sm text-accent-foreground">
              Necesitas apartar unos <Money cents={perMonth} className="font-bold" /> al mes.
            </p>
          )}
        </>
      ),
    },
    {
      id: 'summary',
      question: 'Revisa tu meta',
      hint: 'Apartar dinero no lo mueve de tu cuenta: solo deja de contar como disponible para gastar.',
      content: (
        <Summary
          rows={[
            { label: 'Meta', value: name, onEdit: () => setStep(0) },
            { label: 'Juntar', value: <Money cents={targetCents} />, onEdit: () => setStep(1) },
            { label: 'Para', value: date ? formatYMDShort(date) : 'Sin fecha', onEdit: () => setStep(2) },
          ]}
        />
      ),
    },
  ];

  return (
    <Sheet open onOpenChange={(o) => !o && onClose()} title="Nueva meta de ahorro">
      <Wizard
        steps={steps}
        index={step}
        onIndexChange={(n) => {
          setError(null);
          setStep(n);
        }}
        finishLabel="Crear meta"
        pending={save.isPending}
        disabled={!online}
        onFinish={async () => {
          try {
            await save.mutateAsync(undefined);
            toast(`Meta «${name.trim()}» creada`);
            onClose();
          } catch (err) {
            toast(errorMessage(err), { tone: 'error' });
          }
        }}
      />
    </Sheet>
  );
}

export const GoalWizardSheet = withFormData(GoalWizardSheetForm);
