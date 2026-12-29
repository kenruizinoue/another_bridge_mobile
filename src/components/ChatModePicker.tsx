import { useState } from 'react';
import { Modal, Pressable, StyleSheet, Switch, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { ChatMode } from '../lib/chatMode';
import { colors, font, mono, space } from '../theme';

type Mode = { id: ChatMode; label: string; icon: React.ComponentProps<typeof Ionicons>['name']; about: string };

export const CHAT_MODES: Mode[] = [
  {
    id: 'phone',
    label: 'Phone',
    icon: 'phone-portrait-outline',
    about:
      'Replies appear here word by word. Claude runs apart from the iTerm tab on your Mac, so an open tab does not show these messages.',
  },
  {
    id: 'synced',
    label: 'Synced',
    icon: 'sync-outline',
    about:
      "Your message is typed into this chat's iTerm tab, so the Mac shows the same chat. Replies appear here in blocks, not word by word. If the chat has no tab, one opens.",
  },
];

// The chip in the chat header that names the mode, and its sheet with what
// each one does (ticket 41).
export default function ChatModePicker({
  mode,
  connectors,
  onPick,
  onConnectors,
}: {
  mode: ChatMode;
  connectors: boolean;
  onPick: (mode: ChatMode) => void;
  onConnectors: (on: boolean) => void;
}) {
  const [open, setOpen] = useState(false);
  const current = CHAT_MODES.find((m) => m.id === mode) ?? CHAT_MODES[0];
  return (
    <>
      <Pressable
        testID="mode-chip"
        accessibilityRole="button"
        accessibilityLabel={`Mode: ${current.label}. Change it`}
        hitSlop={8}
        onPress={() => setOpen(true)}
        style={({ pressed }) => [styles.chip, pressed && styles.pressed]}
      >
        <Ionicons name={current.icon} size={11} color={colors.accent} />
        <Text style={styles.chipText}>{current.label}</Text>
      </Pressable>

      <Modal visible={open} animationType="slide" transparent onRequestClose={() => setOpen(false)}>
        <View style={styles.overlay}>
          <Pressable
            style={styles.backdrop}
            testID="mode-close"
            accessibilityLabel="Close"
            onPress={() => setOpen(false)}
          />
          <View style={styles.panel}>
            <Text style={styles.title}>Chat mode</Text>
            {CHAT_MODES.map((m) => {
              const active = m.id === mode;
              return (
                <View key={m.id} style={[styles.card, active && styles.cardActive]}>
                  <Pressable
                    testID={`mode-${m.id}`}
                    accessibilityRole="radio"
                    accessibilityLabel={`${m.label}. ${m.about}`}
                    accessibilityState={{ checked: active }}
                    onPress={() => {
                      if (!active) onPick(m.id);
                      setOpen(false);
                    }}
                    style={({ pressed }) => [styles.row, pressed && styles.pressed]}
                  >
                    <Ionicons name={m.icon} size={20} color={active ? colors.accent : colors.textDim} />
                    <View style={styles.rowText}>
                      <Text style={[styles.label, active && styles.labelActive]}>{m.label}</Text>
                      <Text style={styles.about}>{m.about}</Text>
                    </View>
                    <Ionicons
                      name={active ? 'radio-button-on' : 'radio-button-off'}
                      size={17}
                      color={active ? colors.accent : colors.textDim}
                    />
                  </Pressable>
                  {m.id === 'phone' && active ? (
                    <View style={styles.connectors}>
                      <View style={styles.rowText}>
                        <Text style={styles.connectorsLabel}>Connectors</Text>
                        <Text style={styles.about}>
                          Gmail, Canva and the others. Off uses fewer tokens per message. Turn on when a task needs one.
                        </Text>
                      </View>
                      <Switch
                        testID="mode-connectors"
                        accessibilityLabel="Connectors"
                        value={connectors}
                        onValueChange={onConnectors}
                        trackColor={{ true: colors.accent }}
                      />
                    </View>
                  ) : null}
                </View>
              );
            })}
            <Text style={styles.note}>Each chat remembers its mode. Talk mode always uses Phone.</Text>
          </View>
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: space.sm,
    paddingVertical: 2,
    borderRadius: 9,
    borderWidth: 1,
    borderColor: 'rgba(94,177,255,0.35)',
    backgroundColor: 'rgba(94,177,255,0.12)',
  },
  pressed: { opacity: 0.6 },
  chipText: { color: colors.accent, fontSize: font.tiny, fontFamily: mono },
  overlay: { flex: 1, justifyContent: 'flex-end' },
  backdrop: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(0,0,0,0.55)' },
  panel: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    padding: space.xl,
    paddingBottom: 34,
    gap: space.md,
  },
  title: { color: colors.textPrimary, fontSize: font.h2, fontWeight: '700' },
  card: { borderRadius: 12, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.inputBg },
  cardActive: { borderColor: 'rgba(94,177,255,0.55)', backgroundColor: 'rgba(94,177,255,0.12)' },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.md },
  rowText: { flex: 1, gap: 3 },
  label: { color: colors.textBody, fontSize: font.h3, fontWeight: '600' },
  labelActive: { color: colors.accent },
  about: { color: colors.textDim, fontSize: font.small, lineHeight: 17 },
  connectors: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    padding: space.md,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  connectorsLabel: { color: colors.textBody, fontSize: font.small, fontWeight: '600' },
  note: { color: colors.textFaint, fontSize: font.small, lineHeight: 17 },
});
