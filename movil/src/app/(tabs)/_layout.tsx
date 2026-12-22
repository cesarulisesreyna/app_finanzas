import { router } from 'expo-router';
import { TabList, TabSlot, TabTrigger, Tabs, type TabTriggerSlotProps } from 'expo-router/ui';
import { CalendarClock, House, List, PiggyBank, Plus, type LucideIcon } from 'lucide-react-native';
import { Pressable, Text, View, type PressableProps } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { tap } from '@/ui';
import { useColors } from '@/ui/theme';

function TabButton({ icon: Icon, label, isFocused, ...props }: TabTriggerSlotProps & { icon: LucideIcon; label: string }) {
  const colors = useColors();
  return (
    <Pressable
      {...(props as PressableProps)}
      accessibilityRole="tab"
      accessibilityState={{ selected: !!isFocused }}
      style={{ flexDirection: 'column', justifyContent: 'center', alignItems: 'center', gap: 4 }}
      className="h-16 flex-1">
      <Icon color={isFocused ? colors.primary : colors.muted} size={24} strokeWidth={isFocused ? 2.5 : 2} />
      <Text className={`text-xs font-semibold ${isFocused ? 'text-primary' : 'text-muted'}`}>{label}</Text>
    </Pressable>
  );
}

export default function TabsLayout() {
  const insets = useSafeAreaInsets();
  const colors = useColors();
  return (
    <Tabs>
      <TabSlot />
      <View className="flex-row items-center border-t border-border bg-card px-2" style={{ paddingBottom: insets.bottom }}>
        <TabTrigger name="index" asChild>
          <TabButton icon={House} label="Inicio" />
        </TabTrigger>
        <TabTrigger name="movimientos" asChild>
          <TabButton icon={List} label="Movimientos" />
        </TabTrigger>
        <View className="w-20 items-center">
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Registrar gasto"
            onPress={() => {
              tap();
              router.push('/registrar');
            }}
            className="-mt-6 size-16 items-center justify-center rounded-full bg-primary active:opacity-80">
            <Plus color={colors.onPrimary} size={30} strokeWidth={2.5} />
          </Pressable>
        </View>
        <TabTrigger name="pagos" asChild>
          <TabButton icon={CalendarClock} label="Por pagar" />
        </TabTrigger>
        <TabTrigger name="ahorro" asChild>
          <TabButton icon={PiggyBank} label="Ahorro" />
        </TabTrigger>
      </View>
      <TabList style={{ display: 'none' }}>
        <TabTrigger name="index" href="/" />
        <TabTrigger name="movimientos" href="/movimientos" />
        <TabTrigger name="pagos" href="/pagos" />
        <TabTrigger name="ahorro" href="/ahorro" />
      </TabList>
    </Tabs>
  );
}
