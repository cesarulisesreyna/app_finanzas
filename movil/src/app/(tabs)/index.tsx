import { router } from 'expo-router';
import { ArrowDownLeft, ArrowUpRight, CalendarClock, ChevronRight, PiggyBank, Settings, type LucideIcon } from 'lucide-react-native';
import { Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { errorMessage } from '@/lib/api';
import { dayLabel } from '@/lib/format';
import { useDashboard, useProfile } from '@/lib/queries';
import { formatMXN } from '@/shared/money';
import { Card, Empty, ErrorView, Loading, tap, Title } from '@/ui';
import { useColors } from '@/ui/theme';

function Action({ icon: Icon, label, onPress }: { icon: LucideIcon; label: string; onPress: () => void }) {
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => {
        tap();
        onPress();
      }}
      className="flex-1 items-center gap-2 active:opacity-60">
      <View className="size-16 items-center justify-center rounded-full bg-card">
        <Icon color={colors.foreground} size={24} />
      </View>
      <Text className="text-sm font-semibold text-foreground">{label}</Text>
    </Pressable>
  );
}

export default function HomeScreen() {
  const insets = useSafeAreaInsets();
  const colors = useColors();
  const profile = useProfile();
  const dash = useDashboard();
  const data = dash.data;

  if (!data) {
    if (dash.isError) return <ErrorView message={errorMessage(dash.error)} onRetry={() => void dash.refetch()} />;
    return <Loading />;
  }

  const short = data.availableCents < 0;
  return (
    <ScrollView
      className="flex-1 bg-background"
      contentContainerClassName="gap-5 px-4 pb-8"
      contentContainerStyle={{ paddingTop: insets.top + 8 }}
      refreshControl={<RefreshControl refreshing={dash.isRefetching} onRefresh={() => void dash.refetch()} />}>
      <View className="flex-row items-center justify-between px-1">
        <Text className="text-2xl font-extrabold text-foreground">Hola, {profile.data?.displayName}</Text>
        <Pressable accessibilityLabel="Ajustes" onPress={() => router.push('/ajustes')} className="size-11 items-center justify-center rounded-full bg-card">
          <Settings color={colors.foreground} size={22} />
        </Pressable>
      </View>

      <Pressable accessibilityRole="button" onPress={() => router.push('/desglose')} className="gap-2 rounded-3xl bg-primary p-6 active:opacity-90">
        <View className="flex-row items-center justify-between">
          <Text className="text-base font-semibold text-on-primary">{short ? 'Te falta' : 'Puedes gastar'}</Text>
          <ChevronRight color={colors.onPrimary} size={22} />
        </View>
        <Text className="text-5xl font-extrabold text-on-primary" numberOfLines={1} adjustsFontSizeToFit>
          {formatMXN(Math.abs(data.availableCents))}
        </Text>
        <Text className="text-base text-on-primary">
          {short
            ? 'No alcanza para tus pagos y tu ahorro.'
            : `${formatMXN(data.pay.dailyAllowanceCents)} por día hasta tu pago ${data.pay.daysUntilPay === 1 ? 'de mañana' : `en ${data.pay.daysUntilPay} días`}`}
        </Text>
      </Pressable>

      <View className="flex-row">
        <Action icon={ArrowUpRight} label="Gasto" onPress={() => router.push('/registrar')} />
        <Action icon={ArrowDownLeft} label="Ingreso" onPress={() => router.push('/registrar?mode=ingreso')} />
        <Action icon={CalendarClock} label="Pago fijo" onPress={() => router.push('/nuevo-pago')} />
        <Action icon={PiggyBank} label="Ahorrar" onPress={() => router.navigate('/ahorro')} />
      </View>

      <Card>
        <Title>Lo que sigue por pagar</Title>
        {data.upcoming.length === 0 && <Empty title="Nada pendiente" text="Agrega tu renta, internet o celular." />}
        {data.upcoming.slice(0, 3).map((o) => (
          <Pressable key={o.key} onPress={() => router.navigate('/pagos')} className="flex-row items-center justify-between py-3">
            <View>
              <Text className="text-base font-semibold text-foreground">{o.ruleName}</Text>
              <Text className={o.status === 'overdue' ? 'text-danger' : 'text-muted'}>
                {o.status === 'overdue' ? 'Atrasado · ' : ''}
                {dayLabel(o.dueDate, data.today)}
              </Text>
            </View>
            <Text className="text-base font-bold text-foreground">{formatMXN(o.amountCents)}</Text>
          </Pressable>
        ))}
      </Card>

      <Card className="gap-1">
        <Text className="text-muted">Has gastado en este periodo</Text>
        <Text className="text-3xl font-extrabold text-foreground">{formatMXN(data.periodExpenseCents)}</Text>
        <Text className="text-success">Entraron {formatMXN(data.periodIncomeCents)}</Text>
      </Card>
    </ScrollView>
  );
}
