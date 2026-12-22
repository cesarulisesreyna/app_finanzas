import { router } from 'expo-router';
import { useState } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { api, errorMessage } from '@/lib/api';
import { useAction } from '@/lib/queries';
import { parseAmountToCents } from '@/shared/money';
import { Button, Chip, CloseHeader, Field, success } from '@/ui';

export default function NewGoalScreen() {
  const insets = useSafeAreaInsets();
  const [name, setName] = useState('');
  const [target, setTarget] = useState('');
  const cents = parseAmountToCents(target) ?? 0;
  const save = useAction(() => api.post('/savings/goals', { name: name.trim(), targetCents: cents }));

  return (
    <View className="flex-1 bg-background" style={{ paddingTop: insets.top, paddingBottom: insets.bottom + 12 }}>
      <CloseHeader title="Nueva meta" />
      <ScrollView contentContainerClassName="gap-5 px-4 py-4" keyboardShouldPersistTaps="handled">
        <Field label="¿Para qué ahorras?" value={name} onChangeText={setName} maxLength={60} autoFocus />
        <View className="flex-row flex-wrap gap-2">
          {['Emergencias', 'Viaje', 'Celular', 'Auto'].map((s) => (
            <Chip key={s} label={s} selected={name === s} onPress={() => setName(s)} />
          ))}
        </View>
        <Field label="¿Cuánto quieres juntar?" value={target} onChangeText={setTarget} keyboardType="decimal-pad" placeholder="0" />
        {save.isError && <Text className="text-danger">{errorMessage(save.error)}</Text>}
      </ScrollView>
      <View className="px-4">
        <Button
          label="Crear meta"
          disabled={!name.trim() || !cents}
          loading={save.isPending}
          onPress={() =>
            save.mutate(undefined, {
              onSuccess: () => {
                success();
                router.back();
              },
            })
          }
        />
      </View>
    </View>
  );
}
