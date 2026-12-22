import { Delete } from 'lucide-react-native';
import { Pressable, Text, View } from 'react-native';

import { tap } from '.';
import { useColors } from './theme';

const ROWS = [
  ['1', '2', '3'],
  ['4', '5', '6'],
  ['7', '8', '9'],
  ['.', '0', 'del'],
];

export function pressKey(value: string, key: string): string {
  if (key === 'del') return value.slice(0, -1);
  if (key === '.') return value.includes('.') ? value : `${value || '0'}.`;
  const next = value === '0' ? key : value + key;
  const [int = '', dec = ''] = next.split('.');
  return int.length > 8 || dec.length > 2 ? value : next;
}

export function prettyAmount(value: string): string {
  if (!value) return '0';
  const [int = '', dec] = value.split('.');
  const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return dec === undefined ? grouped : `${grouped}.${dec}`;
}

export function Keypad({ onKey }: { onKey: (key: string) => void }) {
  const colors = useColors();
  return (
    <View>
      {ROWS.map((row) => (
        <View key={row[0]} className="flex-row">
          {row.map((key) => (
            <Pressable
              key={key}
              accessibilityRole="button"
              accessibilityLabel={key === 'del' ? 'Borrar' : key}
              onPress={() => {
                tap();
                onKey(key);
              }}
              className="h-14 flex-1 items-center justify-center rounded-2xl active:bg-soft">
              {key === 'del' ? <Delete color={colors.foreground} size={26} /> : <Text className="text-3xl font-semibold text-foreground">{key}</Text>}
            </Pressable>
          ))}
        </View>
      ))}
    </View>
  );
}
