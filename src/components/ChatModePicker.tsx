import { useState } from 'react';
import { Alert, Modal, Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { AutoStatus } from '../api/sessions';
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
  auto = null,
  onAuto,
}: {
  mode: ChatMode;
  connectors: boolean;
  onPick: (mode: ChatMode) => void;
  onConnectors: (on: boolean) => void;
  auto?: AutoStatus | null; // null: the bridge doesn't have it yet
  onAuto?: (on: boolean) => void;
}) {
  const [open, setOpen] = useState(false);
  // Turning it on lets Claude run commands nobody looked at, so say so once.
  const askAuto = (on: boolean) => {
    if (!on) return onAuto?.(false);
    Alert.alert(
      'Turn on automatic mode?',
      'Claude’s questions and permission requests in this chat get answered without you, including commands that delete files. The most dangerous ones, like deleting your home folder, are refused, but no filter catches everything.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Turn on', style: 'destructive', onPress: () => onAuto?.(true) },
      ],
    );
  };
  const current = CHAT_MODES.find((m) => m.id === mode) ?? CHAT_MODES[0];
  return (
    <>
      <Pressable
        testID="mode-chip"
        accessibilityRole="button"
        accessibilityLabel={`Mode: ${current.label}${auto?.on ? ', automatic' : ''}. Change it`}
        hitSlop={8}
        onPress={() => setOpen(true)}
        style={({ pressed }) => [styles.chip, pressed && styles.pressed]}
      >
        <Ionicons name={current.icon} size={11} color={colors.accent} />
        <Text style={styles.chipText}>{current.label}</Text>
        {auto?.on ? (
          <Text style={styles.autoChip} testID="auto-chip">
            Auto
          </Text>
        ) : null}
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
            {auto && onAuto ? (
              <View style={[styles.card, auto.on && styles.cardAuto]}>
                <View style={styles.row}>
                  <View style={styles.rowText}>
                    <Text style={[styles.label, auto.on && styles.autoLabel]}>Automatic mode</Text>
                    <Text style={styles.about}>
                      Answers what the Mac tab asks, so Claude never waits for you. Works with the app closed. Turns off
                      when the bridge restarts.
                    </Text>
                  </View>
                  <Switch
                    testID="mode-auto"
                    accessibilityLabel="Automatic mode"
                    value={auto.on}
                    onValueChange={askAuto}
                    trackColor={{ true: colors.error }}
                  />
                </View>
                {auto.answers.length > 0 ? (
                  <ScrollView style={styles.answers} testID="auto-answers">
                    {[...auto.answers].reverse().map((a, i) => (
                      <Text key={`${a.at}-${i}`} style={styles.answer}>
                        {clockTime(a.at)} {a.refused ? 'Refused' : `“${a.choice}”`}: {a.asked.replace(/\s+/g, ' ')}
                      </Text>
                    ))}
                  </ScrollView>
                ) : null}
              </View>
            ) : null}
            <Text style={styles.note}>Each chat remembers its mode. Talk mode follows it: in Phone the voice starts sooner, in Synced the Mac shows what you say.</Text>
          </View>
        </View>
      </Modal>
    </>
  );
}

function clockTime(seconds: number): string {
  const d = new Date(seconds * 1000);
  return `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`;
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
  autoChip: { color: colors.error, fontSize: font.tiny, fontFamily: mono, fontWeight: '700' },
  cardAuto: { borderColor: colors.error },
  autoLabel: { color: colors.error },
  answers: { maxHeight: 130, padding: space.md, borderTopWidth: 1, borderTopColor: colors.border },
  answer: { color: colors.textDim, fontSize: font.small, lineHeight: 17, paddingBottom: space.sm },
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
