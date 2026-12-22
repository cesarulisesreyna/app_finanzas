import { useEffect, useMemo } from 'react';
import { StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withDelay, withRepeat, withTiming } from 'react-native-reanimated';
import Svg, { Circle, Path } from 'react-native-svg';

import { useColors } from '@/ui/theme';

/** Festive season: December 1st through January 6th. */
export function isHolidaySeason(date = new Date()) {
  const month = date.getMonth();
  return month === 11 || (month === 0 && date.getDate() <= 6);
}

const FLAKES = Array.from({ length: 22 }, (_, i) => ({
  left: ((i * 47) % 100) / 100,
  size: 3 + ((i * 5) % 4),
  opacity: 0.22 + ((i * 7) % 5) * 0.07,
  duration: 9000 + ((i * 1300) % 6000),
  delay: (i * 700) % 6000,
  sway: 8 + ((i * 3) % 14),
  phase: (i % 4) * 0.25,
}));

type Flake = (typeof FLAKES)[number];

function Snowflake({ flake, height, color }: { flake: Flake; height: number; color: string }) {
  const progress = useSharedValue(0);

  useEffect(() => {
    progress.value = withDelay(flake.delay, withRepeat(withTiming(1, { duration: flake.duration, easing: Easing.linear }), -1, false));
  }, [flake, progress]);

  const style = useAnimatedStyle(() => ({
    transform: [
      { translateY: -20 + progress.value * (height + 40) },
      { translateX: Math.sin((progress.value + flake.phase) * Math.PI * 2) * flake.sway },
    ],
    opacity: progress.value < 0.08 ? (progress.value / 0.08) * flake.opacity : progress.value > 0.9 ? ((1 - progress.value) / 0.1) * flake.opacity : flake.opacity,
  }));

  return (
    <Animated.View
      style={[
        {
          position: 'absolute',
          top: 0,
          left: `${flake.left * 100}%`,
          width: flake.size,
          height: flake.size,
          borderRadius: flake.size,
          backgroundColor: color,
        },
        style,
      ]}
    />
  );
}

/** Soft snowfall behind the content. It ignores touches and does not block anything. */
export function Snowfall() {
  const { height } = useWindowDimensions();
  const colors = useColors();
  const flakes = useMemo(() => FLAKES, []);

  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      {flakes.map((flake, i) => (
        <Snowflake key={i} flake={flake} height={height} color={colors.primary} />
      ))}
    </View>
  );
}

/** Small Santa hat to place over the corner of the logo. */
export function SantaHat() {
  return (
    <Svg width={42} height={38} viewBox="0 0 42 38" style={{ position: 'absolute', top: -17, right: -13, transform: [{ rotate: '14deg' }] }}>
      <Path d="M6 28 C8 12 18 4 30 6 C27 10 28 16 34 20 L36 28 Z" fill="#D64550" />
      <Path d="M30 6 C34 5 37 8 36 12 C35 9 33 8 30 6 Z" fill="#B8323D" />
      <Path d="M4 27 Q21 33 38 27 Q39 32 36 34 Q21 38 6 34 Q3 32 4 27 Z" fill="#FFFFFF" />
      <Circle cx={34} cy={8} r={4.5} fill="#FFFFFF" />
    </Svg>
  );
}

/** Subtle seasonal greeting. */
export function HolidayGreeting() {
  const colors = useColors();
  return (
    <View className="flex-row items-center gap-2 self-start rounded-full bg-accent px-3 py-1.5">
      <Svg width={14} height={14} viewBox="0 0 24 24">
        <Path d="M12 2 L14.4 9.6 L22 12 L14.4 14.4 L12 22 L9.6 14.4 L2 12 L9.6 9.6 Z" fill={colors.primary} />
      </Svg>
      <Text className="text-sm font-semibold text-foreground">Felices fiestas</Text>
    </View>
  );
}
