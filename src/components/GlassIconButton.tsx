import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet } from 'react-native';
import { NeonRing, NeonSpinner, useTouchGlow } from './Neon';
import { trace } from '../lib/trace';
import { colors, neon } from '../theme';

type IoniconName = React.ComponentProps<typeof Ionicons>['name'];

// A circular, translucent "glass" icon button using real Ionicons. Used
// for the header refresh, the composer attach, and send. `filled` gives
// the accent-tinted active look; `busy` swaps the icon for a spinner.
export default function GlassIconButton({
  name,
  onPress,
  disabled = false,
  busy = false,
  filled = false,
  size = 40,
  testID,
  label,
}: {
  name: IoniconName;
  onPress?: () => void;
  disabled?: boolean;
  busy?: boolean;
  filled?: boolean;
  size?: number;
  testID?: string;
  label?: string; // VoiceOver label
}) {
  const iconColor = filled ? colors.onAccent : disabled ? colors.textDim : colors.accent;
  const { on, touch } = useTouchGlow();
  return (
    <Pressable
      {...touch}
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={() => {
        trace('tap', { what: testID ?? name });
        onPress?.();
      }}
      disabled={disabled || busy}
      hitSlop={8}
      style={({ pressed }) => [
        styles.base,
        { width: size, height: size, borderRadius: size / 2 },
        filled ? styles.filled : styles.glass,
        filled && !disabled && neon.lit,
        on && neon.button,
        disabled && styles.disabled,
        pressed && styles.pressed,
      ]}
    >
      {disabled ? null : (
        <NeonRing
          light={on ? 'button' : 'none'}
          corner={size / 2 + (on ? 4 : 0)}
          line={on ? 2 : 1}
          seconds={1.6}
          inset={on ? -5 : -1}
        />
      )}
      {busy ? (
        <NeonSpinner size="small" color={filled ? colors.onAccent : colors.accent} />
      ) : (
        <Ionicons name={name} size={Math.round(size * 0.52)} color={iconColor} />
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: { alignItems: 'center', justifyContent: 'center', borderWidth: 1 },
  glass: {
    backgroundColor: colors.accentFill,
    borderColor: colors.accentLine,
  },
  filled: { backgroundColor: colors.accent, borderColor: colors.accent },
  disabled: { backgroundColor: colors.off, borderColor: colors.offLine },
  pressed: { opacity: 0.6 },
});
