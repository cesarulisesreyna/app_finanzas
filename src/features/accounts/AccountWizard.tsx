import { useState } from 'react';
import { Sheet } from '@/components/ui/sheet';
import { Input } from '@/components/ui/input';
import { AmountInput } from '@/components/common';
import { Choices, Wizard, type WizardStep } from '@/components/wizard';
import { useFeedback } from '@/components/feedback';
import { api, errorMessage } from '@/lib/api-client';
import { useFinanceMutation } from '@/lib/queries';
import { useOnline } from '@/lib/online';
import { toCentsSigned } from '@/features/onboarding/OnboardingPage';
import { ACCOUNT_TYPE_LABELS, type AccountType } from '@shared/domain';
import { parseAmountToCents } from '@shared/money';

const TYPE_HINTS: Record<AccountType, string> = {
  cash: 'Lo que traes en la cartera',
  debit: 'Tarjeta de débito',
  payroll: 'Donde te depositan',
  savings: 'Cuenta de ahorro o inversión',
};

export function AccountWizardSheet({ onClose }: { onClose: () => void }) {
  const { toast } = useFeedback();
  const online = useOnline();
  const [step, setStep] = useState(0);
  const [type, setType] = useState<AccountType | ''>('');
  const [name, setName] = useState('');
  const [balance, setBalance] = useState('');
  const [makeDefault, setMakeDefault] = useState(false);
  const [error, setError] = useState<string | null>(null);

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
    api.post('/accounts', { name: name.trim(), type, openingBalanceCents: toCentsSigned(balance), isDefault: makeDefault }),
  );

  const steps: WizardStep[] = [
    {
      id: 'type',
      question: '¿Qué tipo de cuenta es?',
      validate: () => (type ? ok() : fail('Elige un tipo')),
      content: (
        <>
          <Choices<AccountType>
            label="Tipo de cuenta"
            value={type}
            onChange={(t) => {
              setType(t);
              if (!name.trim()) setName(t === 'cash' ? 'Efectivo' : '');
            }}
            options={(Object.keys(ACCOUNT_TYPE_LABELS) as AccountType[]).map((t) => ({ value: t, label: ACCOUNT_TYPE_LABELS[t], description: TYPE_HINTS[t] }))}
          />
          {errorLine}
        </>
      ),
    },
    {
      id: 'name',
      question: '¿Cómo la quieres llamar?',
      validate: () => (name.trim() ? ok() : fail('Escribe un nombre')),
      content: (
        <>
          <Input id="aw-name" aria-label="Nombre de la cuenta" placeholder="BBVA débito, Cartera…" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} />
          {errorLine}
        </>
      ),
    },
    {
      id: 'balance',
      question: `¿Cuánto hay hoy en ${name.trim() || 'esta cuenta'}?`,
      validate: () => {
        const t = balance.trim().replace(/^-/, '');
        return t === '' || parseAmountToCents(t) !== null ? ok() : fail('Importe inválido (máximo dos decimales)');
      },
      content: (
        <>
          <AmountInput id="aw-balance" aria-label="Saldo actual" large value={balance} onChange={(e) => setBalance(e.target.value)} />
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" className="h-5 w-5" checked={makeDefault} onChange={(e) => setMakeDefault(e.target.checked)} />
            Usarla por defecto al registrar gastos
          </label>
          {errorLine}
        </>
      ),
    },
  ];

  return (
    <Sheet open onOpenChange={(o) => !o && onClose()} title="Nueva cuenta">
      <Wizard
        steps={steps}
        index={step}
        onIndexChange={(n) => {
          setError(null);
          setStep(n);
        }}
        finishLabel="Crear cuenta"
        pending={save.isPending}
        disabled={!online}
        onFinish={async () => {
          try {
            await save.mutateAsync(undefined);
            toast(`Cuenta «${name.trim()}» creada`);
            onClose();
          } catch (err) {
            toast(errorMessage(err), { tone: 'error' });
          }
        }}
      />
    </Sheet>
  );
}
