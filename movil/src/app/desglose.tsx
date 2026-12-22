import { router } from 'expo-router';
import { Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useDashboard } from '@/lib/queries';
import { formatYMDShort } from '@/shared/dates';
import { formatMXN } from '@/shared/money';
import { Button, Loading } from '@/ui';

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <View className="flex-row items-center justify-between gap-3 py-2">
      <Text className={`flex-1 text-base ${strong ? 'font-bold text-foreground' : 'text-muted'}`}>{label}</Text>
      <Text className={`text-base text-foreground ${strong ? 'font-extrabold' : 'font-semibold'}`}>{value}</Text>
    </View>
  );
}

export default function BreakdownSheet() {
  const insets = useSafeAreaInsets();
  const { data } = useDashboard();
  if (!data) return <Loading />;
  return (
    <View className="bg-card px-6 pt-6" style={{ paddingBottom: insets.bottom + 16 }}>
      <Text className="mb-3 text-2xl font-extrabold text-foreground">¿De dónde sale?</Text>
      <Row label="Dinero que tienes" value={formatMXN(data.realBalanceCents)} />
      <Row label="Apartado para ahorro" value={`− ${formatMXN(data.reservedSavingsCents)}`} />
      <Row label={`Por pagar antes del ${formatYMDShort(data.pay.nextPayDate, false)}`} value={`− ${formatMXN(data.pendingCommitmentsCents)}`} />
      <View className="my-2 h-px bg-border" />
      <Row label="Puedes gastar" value={formatMXN(data.availableCents)} strong />
      <View className="mt-4">
        <Button label="Entendido" onPress={() => router.back()} />
      </View>
    </View>
  );
}
