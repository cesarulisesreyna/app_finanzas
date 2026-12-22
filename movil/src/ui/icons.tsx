import {
  Briefcase,
  Bus,
  CircleEllipsis,
  Film,
  Fuel,
  GraduationCap,
  HeartPulse,
  House,
  Plug,
  ShoppingBag,
  Sparkles,
  Store,
  Undo2,
  Utensils,
  type LucideIcon,
} from 'lucide-react-native';
import { View } from 'react-native';

const CATEGORY_ICONS: Record<string, LucideIcon> = {
  utensils: Utensils,
  bus: Bus,
  fuel: Fuel,
  home: House,
  plug: Plug,
  'shopping-bag': ShoppingBag,
  film: Film,
  'heart-pulse': HeartPulse,
  'graduation-cap': GraduationCap,
  briefcase: Briefcase,
  sparkles: Sparkles,
  store: Store,
  'undo-2': Undo2,
};

export function Bubble({ icon: Icon, color, size = 44 }: { icon: LucideIcon; color: string; size?: number }) {
  return (
    <View
      className="items-center justify-center"
      style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: `${color}26` }}>
      <Icon color={color} size={size * 0.48} />
    </View>
  );
}

export const categoryIcon = (name?: string): LucideIcon => CATEGORY_ICONS[name ?? ''] ?? CircleEllipsis;
