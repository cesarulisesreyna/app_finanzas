import * as Crypto from 'expo-crypto';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { api, errorMessage } from '@/lib/api';
import { dayLabel } from '@/lib/format';
import { useAccounts, useAction, useCategories, useToday } from '@/lib/queries';
import { addDays } from '@/shared/dates';
import { centsToDecimalString, formatMXN, parseAmountToCents } from '@/shared/money';
import { Button, Chip, CloseHeader, success, tap } from '@/ui';
import { Bubble, categoryIcon } from '@/ui/icons';
import { Keypad, prettyAmount, pressKey } from '@/ui/keypad';
import { useColors } from '@/ui/theme';

type Mode = 'gasto' | 'ingreso' | 'pagar' | 'abonar' | 'apartar' | 'sacar';

const COPY: Record<Mode, { title: string; button: string }> = {
  gasto: { title: 'Nuevo gasto', button: 'Guardar gasto' },
  ingreso: { title: 'Nuevo ingreso', button: 'Guardar ingreso' },
  pagar: { title: 'Pagar', button: 'Marcar como pagado' },
  abonar: { title: 'Abonar a', button: 'Abonar' },
  apartar: { title: 'Apartar para', button: 'Apartar' },
  sacar: { title: 'Sacar de', button: 'Sacar' },
};

export default function AmountScreen() {
  const params = useLocalSearchParams<{ mode?: Mode; id?: string; name?: string; due?: string; amount?: string; account?: string }>();
  const mode: Mode = params.mode ?? 'gasto';
  const ordinary = mode === 'gasto' || mode === 'ingreso';

  const insets = useSafeAreaInsets();
  const colors = useColors();
  const today = useToday();
  const accounts = useAccounts();
  const categories = useCategories();

  const [amount, setAmount] = useState(params.amount ? centsToDecimalString(Number(params.amount)).replace(/\.00$/, '') : '');
  const [categoryId, setCategoryId] = useState('');
  const [pickedAccount, setPickedAccount] = useState(params.account ?? '');
  const [date, setDate] = useState(today);
  const [note, setNote] = useState('');
  const [idempotencyKey] = useState(() => Crypto.randomUUID());

  const cents = parseAmountToCents(amount.replace(/\.$/, '')) ?? 0;
  const account = accounts.data?.find((a) => a.id === pickedAccount) ?? accounts.data?.find((a) => a.isDefault) ?? accounts.data?.[0];
  const list = (categories.data?.items ?? [])
    .filter((c) => c.type === (mode === 'ingreso' ? 'income' : 'expense') && !c.archivedAt)
    .sort((a, b) => rank(a.id) - rank(b.id));

  function rank(id: string) {
    const i = categories.data?.recentIds.indexOf(id) ?? -1;
    return i === -1 ? 99 : i;
  }

  const accountId = account?.id;

  const save = useAction(() => {
    const base = { amountCents: cents, accountId, idempotencyKey };
    switch (mode) {
      case 'pagar':
        return api.post(`/recurring/${params.id}/pay`, { ...base, dueDate: params.due });
      case 'abonar':
        return api.post(`/debts/${params.id}/payments`, base);
      case 'apartar':
        return api.post(`/savings/goals/${params.id}/reserve`, base);
      case 'sacar':
        return api.post(`/savings/goals/${params.id}/release`, base);
      default:
        return api.post('/transactions', {
          ...base,
          kind: mode === 'ingreso' ? 'income' : 'expense',
          categoryId,
          effectiveDate: date,
          note: note.trim() || undefined,
        });
    }
  });

  const submit = () =>
    save.mutate(undefined, {
      onSuccess: () => {
        success();
        router.back();
      },
    });

  const title = params.name ? `${COPY[mode].title} ${params.name}` : COPY[mode].title;
  return (
    <View className="flex-1 bg-background" style={{ paddingTop: insets.top, paddingBottom: insets.bottom + 8 }}>
      <CloseHeader title={title} />
      <ScrollView contentContainerClassName="grow justify-center gap-4 py-2" keyboardShouldPersistTaps="handled">
        <Text className="px-6 text-center text-6xl font-extrabold text-foreground" numberOfLines={1} adjustsFontSizeToFit>
          ${prettyAmount(amount)}
        </Text>

        {(accounts.data?.length ?? 0) > 1 && (
          <ScrollView horizontal className="grow-0" showsHorizontalScrollIndicator={false} contentContainerClassName="gap-2 px-4">
            {accounts.data!.map((a) => (
              <Chip key={a.id} label={`${a.name} · ${formatMXN(a.balanceCents)}`} selected={a.id === account?.id} onPress={() => setPickedAccount(a.id)} />
            ))}
          </ScrollView>
        )}

        {ordinary && (
          <>
            <ScrollView horizontal className="grow-0" showsHorizontalScrollIndicator={false} contentContainerClassName="gap-3 px-4">
              {list.map((c) => (
                <Pressable
                  key={c.id}
                  accessibilityRole="button"
                  accessibilityState={{ selected: c.id === categoryId }}
                  onPress={() => {
                    tap();
                    setCategoryId(c.id);
                  }}
                  className={`w-24 items-center gap-2 rounded-2xl border-2 py-3 ${c.id === categoryId ? 'border-primary bg-accent' : 'border-transparent bg-card'}`}>
                  <Bubble icon={categoryIcon(c.icon)} color={c.color} />
                  <Text className="text-xs font-semibold text-foreground" numberOfLines={1}>
                    {c.name}
                  </Text>
                </Pressable>
              ))}
            </ScrollView>
            <View className="flex-row items-center gap-2 px-4">
              {[today, addDays(today, -1), addDays(today, -2)].map((d) => (
                <Chip key={d} label={dayLabel(d, today)} selected={d === date} onPress={() => setDate(d)} />
              ))}
            </View>
            <TextInput
              accessibilityLabel="Nota"
              placeholder="Nota (opcional)"
              placeholderTextColor={colors.muted}
              value={note}
              onChangeText={setNote}
              maxLength={280}
              className="mx-4 h-12 rounded-2xl bg-soft px-4 text-base text-foreground"
            />
          </>
        )}
        {save.isError && <Text className="px-6 text-center text-danger">{errorMessage(save.error)}</Text>}
      </ScrollView>

      <View className="gap-2 px-4">
        <Keypad onKey={(k) => setAmount((v) => pressKey(v, k))} />
        <Button label={COPY[mode].button} onPress={submit} loading={save.isPending} disabled={!cents || !account || (ordinary && !categoryId)} />
      </View>
    </View>
  );
}
