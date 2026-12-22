import { Wallet } from 'lucide-react-native';
import { useState } from 'react';
import { Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { errorMessage } from '@/lib/api';
import { AUTH_CONFIGURED, DEMO, useSession } from '@/lib/auth';
import { Button } from '@/ui';
import { HolidayGreeting, SantaHat, Snowfall, isHolidaySeason } from '@/ui/navidad';
import { useColors } from '@/ui/theme';

export default function SignInScreen() {
  const insets = useSafeAreaInsets();
  const colors = useColors();
  const { signIn } = useSession();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const enter = async () => {
    setBusy(true);
    setError(null);
    try {
      await signIn();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const festive = isHolidaySeason();

  return (
    <View className="flex-1 justify-between bg-background px-6" style={{ paddingTop: insets.top + 48, paddingBottom: insets.bottom + 24 }}>
      {festive && <Snowfall />}
      <View className="gap-4">
        <View className="size-16 items-center justify-center rounded-2xl bg-primary">
          <Wallet color={colors.onPrimary} size={32} />
          {festive && <SantaHat />}
        </View>
        {festive && <HolidayGreeting />}
        <Text className="text-4xl font-extrabold text-foreground">Mis Finanzas</Text>
        <Text className="text-xl text-muted">Sabe cuánto puedes gastar hoy, sin hacer cuentas.</Text>
      </View>
      <View className="gap-3">
        {!AUTH_CONFIGURED && (
          <Text className="text-center text-danger">
            Falta EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY en .env.local. Revisa el readme.
          </Text>
        )}
        {error && <Text className="text-center text-danger">{error}</Text>}
        {DEMO && <Text className="text-center text-muted">Modo de prueba: datos ficticios en tu computadora.</Text>}
        <Button label={DEMO ? 'Entrar en modo prueba' : 'Entrar o crear cuenta'} onPress={enter} loading={busy} disabled={!AUTH_CONFIGURED} />
      </View>
    </View>
  );
}
