import { router } from 'expo-router';
import { Alert, Pressable, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { api, errorMessage } from '@/lib/api';
import { dayLabel } from '@/lib/format';
import { useAction, useDashboard, useDebts, useOccurrences, useToday } from '@/lib/queries';
import type { DebtDTO, OccurrenceDTO } from '@/shared/domain';
import { formatMXN } from '@/shared/money';
import { Button, Card, Empty, ErrorView, Loading, Progress, tap, Title } from '@/ui';

export default function BillsScreen() {
  const insets = useSafeAreaInsets();
  const today = useToday();
  const occurrences = useOccurrences();
  const debts = useDebts();
  const dashboard = useDashboard();
  const skip = useAction((o: OccurrenceDTO) => api.post(`/recurring/${o.ruleId}/skip`, { dueDate: o.dueDate }));
  const stop = useAction((o: OccurrenceDTO) => api.patch(`/recurring/${o.ruleId}`, { archived: true }));

  const onError = (err: unknown) => Alert.alert('No se pudo guardar', errorMessage(err));

  const pay = (o: OccurrenceDTO) =>
    router.push({
      pathname: '/registrar',
      params: { mode: 'pagar', id: o.ruleId, name: o.ruleName, due: o.dueDate, amount: o.amountCents, account: o.accountId },
    });

  const options = (o: OccurrenceDTO) => {
    tap();
    Alert.alert(
      o.ruleName,
      `${formatMXN(o.amountCents)} · ${dayLabel(o.dueDate, today)}`,
      [
        { text: 'Ya no lo pago', style: 'destructive', onPress: () => stop.mutate(o, { onError }) },
        { text: 'Este mes no', onPress: () => skip.mutate(o, { onError }) },
        { text: 'Pagar', onPress: () => pay(o) },
      ],
      { cancelable: true },
    );
  };

  const items = occurrences.data ?? [];
  const nextPay = dashboard.data?.pay.nextPayDate ?? today;
  const installment = (d: DebtDTO) => items.find((o) => o.debtId === d.id && (o.status === 'overdue' || o.status === 'pending') && o.dueDate < nextPay);
  const payExtra = (d: DebtDTO) =>
    router.push({
      pathname: '/registrar',
      params: { mode: 'abonar', id: d.id, name: d.name, amount: Math.min(d.expectedPaymentCents ?? 0, d.outstandingCents) || undefined },
    });
  const groups = [
    { title: 'Atrasados', list: items.filter((o) => o.status === 'overdue') },
    { title: 'Próximos', list: items.filter((o) => o.status === 'pending') },
    { title: 'Ya pagados', list: items.filter((o) => o.status === 'paid').slice(-4) },
  ].filter((g) => g.list.length > 0);
  const openDebts = (debts.data ?? []).filter((d) => !d.isSettled);

  if (!occurrences.data || !debts.data) {
    const failed = occurrences.isError ? occurrences : debts.isError ? debts : null;
    if (failed) return <ErrorView message={errorMessage(failed.error)} onRetry={() => void failed.refetch()} />;
    return <Loading />;
  }

  return (
    <ScrollView className="flex-1 bg-background" contentContainerClassName="gap-4 px-4 pb-8" contentContainerStyle={{ paddingTop: insets.top + 8 }}>
      <Text className="px-1 text-3xl font-extrabold text-foreground">Por pagar</Text>

      {groups.length === 0 && openDebts.length === 0 && (
        <Card>
          <Empty title="Nada por pagar" text="Agrega lo que pagas cada mes y te lo recordamos aquí." />
        </Card>
      )}

      {groups.map((g) => (
        <Card key={g.title}>
          <Title>{g.title}</Title>
          {g.list.map((o) => {
            const paid = o.status === 'paid';
            return (
              <Pressable
                key={o.key}
                disabled={paid}
                onPress={() => pay(o)}
                onLongPress={() => options(o)}
                className="flex-row items-center justify-between gap-3 py-3 active:opacity-60">
                <View className="flex-1">
                  <Text className="text-base font-semibold text-foreground">{o.ruleName}</Text>
                  <Text className={o.status === 'overdue' ? 'text-danger' : 'text-muted'}>{dayLabel(o.dueDate, today)}</Text>
                </View>
                <View className="items-end">
                  <Text className={`text-base font-bold ${paid ? 'text-muted' : 'text-foreground'}`}>{formatMXN(o.paidAmountCents ?? o.amountCents)}</Text>
                  <Text className={paid ? 'text-success' : 'font-semibold text-primary'}>{paid ? 'Pagado' : 'Pagar'}</Text>
                </View>
              </Pressable>
            );
          })}
        </Card>
      ))}

      {openDebts.map((d) => {
        const due = installment(d);
        return (
          <Card key={d.id} className="gap-3">
            <View className="flex-row items-center justify-between">
              <Text className="text-lg font-bold text-foreground">{d.name}</Text>
              <Text className="text-lg font-extrabold text-foreground">{formatMXN(d.outstandingCents)}</Text>
            </View>
            <Progress value={d.percentPaid} />
            <Text className="text-muted">Llevas {d.percentPaid}% pagado</Text>
            {due && <Button label={`Pagar cuota de ${formatMXN(due.amountCents)}`} onPress={() => pay(due)} />}
            <Button variant="soft" label={due ? 'Abonar otra cantidad' : 'Abonar'} onPress={() => payExtra(d)} />
          </Card>
        );
      })}

      <Button label="Agregar pago o deuda" onPress={() => router.push('/nuevo-pago')} />
      {groups.length > 0 && <Text className="text-center text-muted">Mantén presionado un pago para ver más opciones.</Text>}
    </ScrollView>
  );
}
