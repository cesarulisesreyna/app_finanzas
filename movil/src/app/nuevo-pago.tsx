import { router } from 'expo-router';
import { useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { api, errorMessage } from '@/lib/api';
import { dayLabel } from '@/lib/format';
import { useAccounts, useAction, useCategories, useToday } from '@/lib/queries';
import { addDays } from '@/shared/dates';
import { parseAmountToCents } from '@/shared/money';
import type { Frequency } from '@/shared/recurrence';
import { Button, Chip, CloseHeader, Field, success } from '@/ui';

const EVERY: { value: Frequency; label: string }[] = [
  { value: 'monthly', label: 'Cada mes' },
  { value: 'biweekly', label: 'Cada 14 días' },
  { value: 'weekly', label: 'Cada semana' },
  { value: 'yearly', label: 'Cada año' },
];

const SUGGESTIONS = [
  ['Renta', 'Vivienda'],
  ['Internet', 'Servicios'],
  ['Celular', 'Servicios'],
  ['Luz', 'Servicios'],
  ['Streaming', 'Entretenimiento'],
  ['Gimnasio', 'Salud'],
] as const;

export default function NewBillScreen() {
  const insets = useSafeAreaInsets();
  const today = useToday();
  const accounts = useAccounts();
  const categories = useCategories();

  const [isDebt, setIsDebt] = useState(false);
  const [name, setName] = useState('');
  const [amount, setAmount] = useState('');
  const [installment, setInstallment] = useState('');
  const [every, setEvery] = useState<Frequency>('monthly');
  const [date, setDate] = useState(today);
  const [categoryId, setCategoryId] = useState('');

  const cents = parseAmountToCents(amount) ?? 0;
  const installmentCents = installment.trim() ? (parseAmountToCents(installment) ?? 0) : 0;
  const account = accounts.data?.find((a) => a.isDefault) ?? accounts.data?.[0];
  const expense = (categories.data?.items ?? []).filter((c) => c.type === 'expense' && !c.archivedAt);
  const valid = !!name.trim() && cents > 0 && !!account && (isDebt ? !installment.trim() || installmentCents > 0 : !!categoryId);

  const accountId = account?.id;

  const save = useAction(() =>
    isDebt
      ? api.post('/debts', {
          name: name.trim(),
          originalAmountCents: cents,
          openingOutstandingCents: cents,
          startDate: today,
          ...(installmentCents
            ? { expectedPaymentCents: installmentCents, frequency: 'monthly', recurring: { accountId, firstDueDate: date } }
            : {}),
        })
      : api.post('/recurring', {
          name: name.trim(),
          expectedAmountCents: cents,
          categoryId,
          accountId,
          frequency: every,
          startDate: date,
        }),
  );

  return (
    <View className="flex-1 bg-background" style={{ paddingTop: insets.top, paddingBottom: insets.bottom + 12 }}>
      <CloseHeader title="Agregar" />
      <ScrollView contentContainerClassName="gap-5 px-4 py-4" keyboardShouldPersistTaps="handled">
        <View className="flex-row gap-2">
          <Chip label="Pago fijo" selected={!isDebt} onPress={() => setIsDebt(false)} />
          <Chip label="Deuda" selected={isDebt} onPress={() => setIsDebt(true)} />
        </View>

        {!isDebt && (
          <View className="flex-row flex-wrap gap-2">
            {SUGGESTIONS.map(([label, category]) => (
              <Chip
                key={label}
                label={label}
                selected={name === label}
                onPress={() => {
                  setName(label);
                  setCategoryId(expense.find((c) => c.name === category)?.id ?? '');
                }}
              />
            ))}
          </View>
        )}
        <Field label={isDebt ? '¿A quién le debes?' : '¿Qué pagas?'} value={name} onChangeText={setName} maxLength={60} />
        <Field label={isDebt ? '¿Cuánto debes hoy?' : '¿Cuánto pagas?'} value={amount} onChangeText={setAmount} keyboardType="decimal-pad" placeholder="0" />

        {isDebt ? (
          <Field label="¿Cuánto abonas al mes? (opcional)" value={installment} onChangeText={setInstallment} keyboardType="decimal-pad" placeholder="0" />
        ) : (
          <>
            <View className="gap-2">
              <Text className="font-semibold text-muted">Categoría</Text>
              <ScrollView horizontal className="grow-0" showsHorizontalScrollIndicator={false} contentContainerClassName="gap-2">
                {expense.map((c) => (
                  <Chip key={c.id} label={c.name} selected={c.id === categoryId} onPress={() => setCategoryId(c.id)} />
                ))}
              </ScrollView>
            </View>
            <View className="flex-row flex-wrap gap-2">
              {EVERY.map((f) => (
                <Chip key={f.value} label={f.label} selected={every === f.value} onPress={() => setEvery(f.value)} />
              ))}
            </View>
          </>
        )}

        {(!isDebt || installmentCents > 0) && (
          <View className="gap-2">
            <Text className="font-semibold text-muted">Próximo pago</Text>
            <ScrollView horizontal className="grow-0" showsHorizontalScrollIndicator={false} contentContainerClassName="gap-2">
              {Array.from({ length: 32 }, (_, i) => addDays(today, i)).map((d) => (
                <Chip key={d} label={dayLabel(d, today)} selected={d === date} onPress={() => setDate(d)} />
              ))}
            </ScrollView>
          </View>
        )}
        {save.isError && <Text className="text-danger">{errorMessage(save.error)}</Text>}
      </ScrollView>
      <View className="px-4">
        <Button
          label="Guardar"
          disabled={!valid}
          loading={save.isPending}
          onPress={() =>
            save.mutate(undefined, {
              onSuccess: () => {
                success();
                router.back();
              },
            })
          }
        />
      </View>
    </View>
  );
}
