import { FlashList } from '@shopify/flash-list';
import { ArrowDownLeft, ArrowLeftRight, Landmark, PiggyBank } from 'lucide-react-native';
import { useMemo } from 'react';
import { Alert, Pressable, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { api, errorMessage } from '@/lib/api';
import { dayLabel } from '@/lib/format';
import { useAction, useCategories, useDebts, useGoals, useToday, useTransactions } from '@/lib/queries';
import type { LedgerEventDTO } from '@/shared/domain';
import { formatMXN } from '@/shared/money';
import { Empty, ErrorView, Loading } from '@/ui';
import { Bubble, categoryIcon } from '@/ui/icons';
import { useColors } from '@/ui/theme';

type Row = { type: 'day'; date: string } | { type: 'event'; event: LedgerEventDTO };

export default function ActivityScreen() {
  const insets = useSafeAreaInsets();
  const colors = useColors();
  const today = useToday();
  const tx = useTransactions();
  const categories = useCategories();
  const debts = useDebts();
  const goals = useGoals();
  const remove = useAction((id: string) => api.post(`/transactions/${id}/void`, {}));

  const rows = useMemo(() => {
    const out: Row[] = [];
    let last = '';
    for (const event of tx.data?.pages.flatMap((p) => p.items) ?? []) {
      if (event.effectiveDate !== last) {
        last = event.effectiveDate;
        out.push({ type: 'day', date: last });
      }
      out.push({ type: 'event', event });
    }
    return out;
  }, [tx.data]);

  function describe(e: LedgerEventDTO) {
    const goal = goals.data?.find((g) => g.id === e.savingsGoalId)?.name ?? 'ahorro';
    switch (e.kind) {
      case 'transfer':
        return { title: 'Entre tus cuentas', icon: ArrowLeftRight, color: '#64748b', sign: '' };
      case 'debt_payment':
        return { title: `Abono a ${debts.data?.find((d) => d.id === e.debtId)?.name ?? 'deuda'}`, icon: Landmark, color: '#8b5cf6', sign: '−' };
      case 'savings_reserve':
        return { title: `Apartado para ${goal}`, icon: PiggyBank, color: '#0ea5e9', sign: '' };
      case 'savings_release':
        return { title: `Sacado de ${goal}`, icon: PiggyBank, color: '#0ea5e9', sign: '' };
      default: {
        const cat = categories.data?.items.find((c) => c.id === e.categoryId);
        const income = e.kind === 'income';
        return {
          title: cat?.name ?? (income ? 'Ingreso' : 'Gasto'),
          icon: cat ? categoryIcon(cat.icon) : ArrowDownLeft,
          color: cat?.color ?? '#64748b',
          sign: income ? '+' : '−',
        };
      }
    }
  }

  const confirmRemove = (e: LedgerEventDTO, title: string) =>
    Alert.alert(`¿Eliminar ${title}?`, `${formatMXN(e.amountCents)} dejará de contar en tu saldo.`, [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Eliminar',
        style: 'destructive',
        onPress: () => remove.mutate(e.id, { onError: (err) => Alert.alert('No se pudo eliminar', errorMessage(err)) }),
      },
    ]);

  return (
    <View className="flex-1 bg-background" style={{ paddingTop: insets.top + 8 }}>
      <View className="px-5 pb-2">
        <Text className="text-3xl font-extrabold text-foreground">Movimientos</Text>
        <Text className="text-muted">Mantén presionado uno para eliminarlo.</Text>
      </View>
      {!tx.data ? (
        tx.isError ? <ErrorView message={errorMessage(tx.error)} onRetry={() => void tx.refetch()} /> : <Loading />
      ) : (
        <FlashList
          data={rows}
          keyExtractor={(r) => (r.type === 'day' ? r.date : r.event.id)}
          getItemType={(r) => r.type}
          contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 24 }}
          refreshing={tx.isRefetching && !tx.isFetchingNextPage}
          onRefresh={() => void tx.refetch()}
          onEndReached={() => tx.hasNextPage && !tx.isFetchingNextPage && void tx.fetchNextPage()}
          ListEmptyComponent={<Empty title="Aún no hay movimientos" text="Toca el botón + para registrar tu primer gasto." />}
          renderItem={({ item }) => {
            if (item.type === 'day') return <Text className="pt-5 pb-2 font-bold text-muted">{dayLabel(item.date, today)}</Text>;
            const e = item.event;
            const d = describe(e);
            return (
              <Pressable onLongPress={() => confirmRemove(e, d.title)} className="flex-row items-center gap-3 py-2.5 active:opacity-60">
                <Bubble icon={d.icon} color={d.color} />
                <View className="flex-1">
                  <Text className="text-base font-semibold text-foreground" numberOfLines={1}>
                    {d.title}
                  </Text>
                  {e.note && (
                    <Text className="text-sm text-muted" numberOfLines={1}>
                      {e.note}
                    </Text>
                  )}
                </View>
                <Text className="text-base font-bold" style={{ color: d.sign === '+' ? colors.success : colors.foreground }}>
                  {d.sign}
                  {formatMXN(e.amountCents)}
                </Text>
              </Pressable>
            );
          }}
        />
      )}
    </View>
  );
}
