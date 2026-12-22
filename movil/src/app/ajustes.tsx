import { ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useSession } from '@/lib/auth';
import { useAccounts, useProfile } from '@/lib/queries';
import { formatMXN } from '@/shared/money';
import { Button, Card, CloseHeader, Title } from '@/ui';

export default function SettingsScreen() {
  const insets = useSafeAreaInsets();
  const profile = useProfile();
  const accounts = useAccounts();
  const { signOut } = useSession();
  const p = profile.data;

  return (
    <View className="flex-1 bg-background" style={{ paddingTop: insets.top, paddingBottom: insets.bottom + 12 }}>
      <CloseHeader title="Ajustes" />
      <ScrollView contentContainerClassName="gap-4 px-4 py-4">
        <Card className="gap-1">
          <Title>{p?.displayName}</Title>
          <Text className="text-muted">{p?.payAmountCents ? `Te pagan ${formatMXN(p.payAmountCents)}` : 'Sin sueldo registrado'}</Text>
          <Text className="text-muted">{p?.autoSalary ? 'Tu sueldo se suma solo cada día de pago.' : 'Tu sueldo no se suma solo.'}</Text>
        </Card>
        <Card>
          <Title>Tus cuentas</Title>
          {accounts.data?.map((a) => (
            <View key={a.id} className="flex-row justify-between py-2">
              <Text className="text-base text-foreground">{a.name}</Text>
              <Text className="text-base font-bold text-foreground">{formatMXN(a.balanceCents)}</Text>
            </View>
          ))}
        </Card>
        <Button label="Cerrar sesión" variant="soft" onPress={() => void signOut()} />
      </ScrollView>
    </View>
  );
}
