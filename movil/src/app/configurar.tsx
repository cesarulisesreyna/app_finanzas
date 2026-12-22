import { useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { api, errorMessage } from '@/lib/api';
import { useAction } from '@/lib/queries';
import { addDays, DEFAULT_TIME_ZONE, formatYMDShort, isValidTimeZone, todayInTimeZone } from '@/shared/dates';
import { parseAmountToCents } from '@/shared/money';
import type { PayFrequency } from '@/shared/periods';
import { Button, Chip, Field, success } from '@/ui';

const FREQUENCIES: { value: PayFrequency; label: string }[] = [
  { value: 'semimonthly', label: 'Quincenal' },
  { value: 'monthly', label: 'Mensual' },
  { value: 'weekly', label: 'Semanal' },
  { value: 'biweekly', label: 'Cada 14 días' },
];
const FORTNIGHTS = [
  [15, 30],
  [1, 15],
  [14, 28],
];

function deviceTimeZone() {
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return tz && isValidTimeZone(tz) ? tz : DEFAULT_TIME_ZONE;
}

export default function SetupScreen() {
  const insets = useSafeAreaInsets();
  const timeZone = deviceTimeZone();
  const today = todayInTimeZone(timeZone);

  const [step, setStep] = useState(0);
  const [name, setName] = useState('');
  const [balance, setBalance] = useState('');
  const [pay, setPay] = useState('');
  const [frequency, setFrequency] = useState<PayFrequency>('semimonthly');
  const [fortnight, setFortnight] = useState(FORTNIGHTS[0]!);
  const [monthDay, setMonthDay] = useState('30');
  const [lastPaid, setLastPaid] = useState(today);

  const balanceCents = balance.trim() === '' ? 0 : parseAmountToCents(balance);
  const payCents = pay.trim() === '' ? 0 : parseAmountToCents(pay);
  const day = Number(monthDay);
  const byDate = frequency === 'weekly' || frequency === 'biweekly';
  const valid = [
    name.trim().length > 0 && balanceCents !== null,
    payCents !== null,
    frequency !== 'monthly' || (Number.isInteger(day) && day >= 1 && day <= 31),
  ][step]!;

  const save = useAction(() =>
    api.put('/profile', {
      displayName: name.trim(),
      timeZone,
      payFrequency: frequency,
      payDays: frequency === 'semimonthly' ? fortnight : frequency === 'monthly' ? [day] : [],
      payAnchorDate: byDate ? lastPaid : today,
      payAmountCents: payCents || null,
      autoSalary: !!payCents,
      savingsTargetPercent: 10,
      initialAccount: { name: 'Mi dinero', type: 'payroll', openingBalanceCents: balanceCents ?? 0 },
    }),
  );

  const next = () => {
    if (step < 2) return setStep(step + 1);
    save.mutate(undefined, { onSuccess: success });
  };

  return (
    <View className="flex-1 bg-background" style={{ paddingTop: insets.top + 16, paddingBottom: insets.bottom + 16 }}>
      <View className="flex-row gap-2 px-6">
        {[0, 1, 2].map((i) => (
          <View key={i} className={`h-1.5 flex-1 rounded-full ${i <= step ? 'bg-primary' : 'bg-soft'}`} />
        ))}
      </View>
      <ScrollView contentContainerClassName="gap-6 px-6 py-8" keyboardShouldPersistTaps="handled">
        <Text className="text-3xl font-extrabold text-foreground">
          {['Empecemos por ti', '¿Cuánto te pagan?', '¿Cuándo te pagan?'][step]}
        </Text>

        {step === 0 && (
          <>
            <Field label="Tu nombre" value={name} onChangeText={setName} maxLength={60} autoFocus />
            <Field label="¿Cuánto dinero tienes hoy?" value={balance} onChangeText={setBalance} keyboardType="decimal-pad" placeholder="0" />
          </>
        )}

        {step === 1 && (
          <>
            <Text className="text-base text-muted">
              Lo que te depositan cada vez. Lo sumaremos solo en cada pago. Si prefieres no decirlo, déjalo vacío.
            </Text>
            <Field label="Sueldo por pago" value={pay} onChangeText={setPay} keyboardType="decimal-pad" placeholder="0" autoFocus />
          </>
        )}

        {step === 2 && (
          <>
            <View className="flex-row flex-wrap gap-2">
              {FREQUENCIES.map((f) => (
                <Chip key={f.value} label={f.label} selected={frequency === f.value} onPress={() => setFrequency(f.value)} />
              ))}
            </View>
            {frequency === 'semimonthly' && (
              <View className="flex-row flex-wrap gap-2">
                {FORTNIGHTS.map((f) => (
                  <Chip key={f[0]} label={`Días ${f[0]} y ${f[1]}`} selected={fortnight === f} onPress={() => setFortnight(f)} />
                ))}
              </View>
            )}
            {frequency === 'monthly' && <Field label="Día del mes" value={monthDay} onChangeText={setMonthDay} keyboardType="number-pad" />}
            {byDate && (
              <View className="gap-2">
                <Text className="font-semibold text-muted">¿Cuándo te pagaron la última vez?</Text>
                <View className="flex-row flex-wrap gap-2">
                  {Array.from({ length: frequency === 'weekly' ? 7 : 14 }, (_, i) => addDays(today, -i)).map((date, i) => (
                    <Chip key={date} label={i === 0 ? 'Hoy' : formatYMDShort(date, false)} selected={lastPaid === date} onPress={() => setLastPaid(date)} />
                  ))}
                </View>
              </View>
            )}
          </>
        )}
        {save.isError && <Text className="text-danger">{errorMessage(save.error)}</Text>}
      </ScrollView>
      <View className="gap-1 px-6">
        <Button label={step === 2 ? 'Listo' : 'Continuar'} onPress={next} disabled={!valid} loading={save.isPending} />
        {step > 0 && <Button label="Atrás" variant="ghost" onPress={() => setStep(step - 1)} />}
      </View>
    </View>
  );
}
