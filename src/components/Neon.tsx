import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { NeonNativeView, type NeonNativeProps } from '../../modules/neon';
import { colors, glowOf, neon } from '../theme';

// Anothertask's circling light and still rings, over the view they sit in
// (modules/neon draws them). Without the native part (Jest, an old build)
// nothing shows, so a card keeps its own border color under it.
export function NeonRing({
  light = 'none',
  frame = 'faint',
  tint,
  corner,
  line = 2,
  seconds = 2.6,
  halo = 0,
  inset = -1, // over a 1 point border
}: Partial<Omit<NeonNativeProps, 'style'>> & { corner: number; inset?: number }) {
  if (!NeonNativeView) return null;
  return (
    <NeonNativeView
      pointerEvents="none"
      light={light}
      frame={frame}
      tint={tint}
      corner={corner}
      line={line}
      seconds={seconds}
      halo={halo}
      style={[StyleSheet.absoluteFill, { top: inset, left: inset, right: inset, bottom: inset }]}
    />
  );
}

// The bright line that runs along the top of a bar while something works.
export function NeonLine() {
  if (!NeonNativeView) return null;
  return (
    <NeonNativeView
      pointerEvents="none"
      light="line"
      frame="none"
      corner={0}
      line={2}
      seconds={1.4}
      halo={0}
      style={styles.line}
    />
  );
}

// Anothertask's loader: a light on a faint ring. Pink into blue, or in
// `color` when it says something else than "loading".
export function NeonSpinner({
  size = 'large',
  color = colors.accent,
  style,
}: {
  size?: 'small' | 'large';
  color?: string;
  style?: StyleProp<ViewStyle>;
}) {
  if (!NeonNativeView) return <ActivityIndicator size={size} color={color} style={style} />;
  const side = size === 'small' ? 18 : 30;
  const own = color !== colors.accent;
  return (
    <View
      accessibilityRole="progressbar"
      style={[{ width: side, height: side, borderRadius: side / 2 }, own ? null : neon.lit, own && color.length === 7 ? glowOf(color) : null, style]}
    >
      <NeonRing light={own ? 'track' : 'loader'} tint={color} corner={side / 2} line={size === 'small' ? 2 : 3} seconds={0.8} inset={0} />
    </View>
  );
}

const LINGER_MS = 700;

// The phone's "hover": on while a finger is down and a moment after, so a
// quick tap still shows the light.
export function useTouchGlow() {
  const [on, setOn] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clear = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  };
  useEffect(() => clear, []);
  const onPressIn = useCallback(() => {
    clear();
    setOn(true);
  }, []);
  const onPressOut = useCallback(() => {
    clear();
    timer.current = setTimeout(() => setOn(false), LINGER_MS);
  }, []);
  return { on, touch: { onPressIn, onPressOut } };
}

const styles = StyleSheet.create({
  line: { position: 'absolute', top: -1, left: 0, right: 0, height: 2 },
});
