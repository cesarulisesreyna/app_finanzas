import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { X } from 'lucide-react-native';
import type { ReactNode } from 'react';
import { ActivityIndicator, Pressable, Text, TextInput, View, type TextInputProps } from 'react-native';

import { useColors } from './theme';

export const tap = () => void Haptics.selectionAsync();
export const success = () => void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <View className={`rounded-3xl bg-card p-5 ${className}`}>{children}</View>;
}

export function Title({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <View className="mb-3 flex-row items-center justify-between">
      <Text className="text-lg font-bold text-foreground">{children}</Text>
      {action}
    </View>
  );
}

export function Button({
  label,
  onPress,
  variant = 'primary',
  disabled,
  loading,
}: {
  label: string;
  onPress: () => void;
  variant?: 'primary' | 'soft' | 'ghost';
  disabled?: boolean;
  loading?: boolean;
}) {
  const colors = useColors();
  const bg = variant === 'primary' ? 'bg-primary' : variant === 'soft' ? 'bg-soft' : '';
  const fg = variant === 'primary' ? 'text-on-primary' : variant === 'soft' ? 'text-foreground' : 'text-primary';
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled || loading}
      onPress={() => {
        tap();
        onPress();
      }}
      className={`h-14 items-center justify-center rounded-full px-6 active:opacity-70 ${bg} ${disabled ? 'opacity-40' : ''}`}>
      {loading ? (
        <ActivityIndicator color={variant === 'primary' ? colors.onPrimary : colors.primary} />
      ) : (
        <Text className={`text-base font-bold ${fg}`}>{label}</Text>
      )}
    </Pressable>
  );
}

export function Chip({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={() => {
        tap();
        onPress();
      }}
      className={`h-11 justify-center rounded-full px-4 ${selected ? 'bg-foreground' : 'bg-soft'}`}>
      <Text className={`font-semibold ${selected ? 'text-background' : 'text-foreground'}`}>{label}</Text>
    </Pressable>
  );
}

export function Field({ label, ...props }: { label: string } & TextInputProps) {
  const colors = useColors();
  return (
    <View className="gap-2">
      <Text className="font-semibold text-muted">{label}</Text>
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor={colors.muted}
        selectionColor={colors.primary}
        className="h-14 rounded-2xl bg-soft px-4 text-lg text-foreground"
        {...props}
      />
    </View>
  );
}

export function Progress({ value }: { value: number }) {
  return (
    <View className="h-2 overflow-hidden rounded-full bg-soft">
      <View className="h-2 rounded-full bg-primary" style={{ width: `${Math.max(0, Math.min(100, value))}%` }} />
    </View>
  );
}

export function Empty({ title, text }: { title: string; text: string }) {
  return (
    <View className="items-center gap-1 py-6">
      <Text className="text-base font-bold text-foreground">{title}</Text>
      <Text className="text-center text-muted">{text}</Text>
    </View>
  );
}

export function Loading() {
  const colors = useColors();
  return (
    <View className="flex-1 items-center justify-center bg-background py-10">
      <ActivityIndicator size="large" color={colors.primary} />
    </View>
  );
}

export function ErrorView({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <View className="flex-1 items-center justify-center gap-4 bg-background p-8">
      <Text className="text-center text-base text-foreground">{message}</Text>
      <Button label="Reintentar" onPress={onRetry} />
    </View>
  );
}

export function CloseHeader({ title }: { title: string }) {
  const colors = useColors();
  return (
    <View className="flex-row items-center gap-3 px-4 py-2">
      <Pressable accessibilityLabel="Cerrar" onPress={() => router.back()} className="size-11 items-center justify-center rounded-full bg-soft">
        <X color={colors.foreground} size={22} />
      </Pressable>
      <Text className="text-xl font-bold text-foreground">{title}</Text>
    </View>
  );
}
