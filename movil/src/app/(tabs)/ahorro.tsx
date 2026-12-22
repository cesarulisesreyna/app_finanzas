import { router } from 'expo-router';
import { ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { errorMessage } from '@/lib/api';
import { useGoals } from '@/lib/queries';
import type { SavingsGoalDTO } from '@/shared/domain';
import { formatMXN } from '@/shared/money';
import { Button, Card, Empty, ErrorView, Loading, Progress } from '@/ui';

export default function SavingsScreen() {
  const insets = useSafeAreaInsets();
  const goals = useGoals();

  if (!goals.data) {
    if (goals.isError) return <ErrorView message={errorMessage(goals.error)} onRetry={() => void goals.refetch()} />;
    return <Loading />;
  }

  const total = goals.data.reduce((sum, g) => sum + g.reservedCents, 0);
  const move = (mode: 'apartar' | 'sacar', g: SavingsGoalDTO) =>
    router.push({
      pathname: '/registrar',
      params: {
        mode,
        id: g.id,
        name: g.name,
        account: mode === 'sacar' ? g.reservedByAccount[0]?.accountId : (g.accountId ?? undefined),
      },
    });

  return (
    <ScrollView className="flex-1 bg-background" contentContainerClassName="gap-4 px-4 pb-8" contentContainerStyle={{ paddingTop: insets.top + 8 }}>
      <View className="px-1">
        <Text className="text-3xl font-extrabold text-foreground">Ahorro</Text>
        <Text className="text-muted">Has apartado {formatMXN(total)}. Sigue en tu cuenta, pero no lo contamos como gastable.</Text>
      </View>

      {goals.data.length === 0 && (
        <Card>
          <Empty title="¿Para qué quieres ahorrar?" text="Un viaje, un fondo de emergencia, un celular…" />
        </Card>
      )}

      {goals.data.map((g) => (
        <Card key={g.id} className="gap-3">
          <Text className="text-lg font-bold text-foreground">{g.name}</Text>
          <Text className="text-3xl font-extrabold text-foreground">{formatMXN(g.reservedCents)}</Text>
          <Progress value={g.percent} />
          <Text className="text-muted">
            {g.percent}% de {formatMXN(g.targetCents)}
          </Text>
          <View className="flex-row gap-3">
            <View className="flex-1">
              <Button label="Apartar" onPress={() => move('apartar', g)} />
            </View>
            <View className="flex-1">
              <Button label="Sacar" variant="soft" disabled={g.reservedCents <= 0} onPress={() => move('sacar', g)} />
            </View>
          </View>
        </Card>
      ))}

      <Button label="Nueva meta" variant="soft" onPress={() => router.push('/nueva-meta')} />
    </ScrollView>
  );
}
