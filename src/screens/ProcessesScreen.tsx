import { Ionicons } from '@expo/vector-icons';
import {
  ActionSheetIOS,
  Alert,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { ClaudeProcess, RunningCommand } from '../api/processes';
import { describeStop, stopSession } from '../api/sessions';
import GlassIconButton from '../components/GlassIconButton';
import useProcesses from '../hooks/useProcesses';
import { formatDuration } from '../lib/time';
import { NeonRing, NeonSpinner } from '../components/Neon';
import { colors, font, glowOf, mono, neon, space, textGlowOf } from '../theme';

const ORIGIN_LABEL: Record<ClaudeProcess['origin'], string> = {
  phone: 'Phone turn',
  mac_tab: 'Mac tab',
  headless: 'Headless',
};

const ORIGIN_ICON: Record<ClaudeProcess['origin'], React.ComponentProps<typeof Ionicons>['name']> = {
  phone: 'phone-portrait-outline',
  mac_tab: 'desktop-outline',
  headless: 'terminal-outline',
};

// "On the Mac": the Bash commands Claude is running right now, grouped by
// session, each with Stop, then the other open Claude processes (Mac tabs
// and phone turns). Refreshes every 3 s while open. Opens as a
// full-screen sheet from the conversation list.
export default function ProcessesScreen({ onClose }: { onClose: () => void }) {
  // A Modal gets no SafeAreaView insets on iOS, so pad with the app's.
  const insets = useSafeAreaInsets();
  const procs = useProcesses(true);
  const list = procs.data?.claude ?? [];
  // Sessions with something to stop: a command running, or Claude working.
  const busy = list.filter((p) => p.commands.length > 0 || p.status === 'busy');
  const quiet = list.filter((p) => !busy.includes(p));
  const total = procs.data?.commands ?? 0;

  // Stop a whole session: its turn (a phone turn, or Esc in its Mac tab),
  // or its turn and every command it runs.
  const stopWhole = async (proc: ClaudeProcess, commands: boolean) => {
    if (!proc.session_id) return;
    try {
      Alert.alert(proc.title, describeStop(await stopSession(proc.session_id, commands)));
    } catch (e) {
      Alert.alert("Couldn't stop it", e instanceof Error ? e.message : String(e));
    } finally {
      void procs.refresh();
    }
  };
  const askStopSession = (proc: ClaudeProcess) => {
    const choose = (i: number) => {
      if (i === 0) void stopWhole(proc, false);
      else if (i === 1) void stopWhole(proc, true);
    };
    const options = ["Stop Claude's turn", 'Stop the turn and all its commands', 'Cancel'];
    if (Platform.OS === 'ios') {
      ActionSheetIOS.showActionSheetWithOptions(
        { title: proc.title, options, destructiveButtonIndex: 1, cancelButtonIndex: 2 },
        choose,
      );
    } else {
      Alert.alert(proc.title, undefined, [
        { text: options[0], onPress: () => choose(0) },
        { text: options[1], style: 'destructive', onPress: () => choose(1) },
        { text: 'Cancel', style: 'cancel' },
      ]);
    }
  };

  const confirmStop = (proc: ClaudeProcess, cmd: RunningCommand) =>
    Alert.alert(
      'Stop this command?',
      `${cmd.command.slice(0, 200)}\n\nIn "${proc.title}". Claude sees that it was stopped and goes on.`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Stop', style: 'destructive', onPress: () => void procs.stop(cmd.pid) },
      ],
    );

  return (
    <View
      testID="processes-screen"
      style={[styles.screen, { paddingTop: insets.top, paddingBottom: insets.bottom }]}
    >
      <View style={styles.header}>
        <GlassIconButton name="close" onPress={onClose} size={40} testID="processes-close" label="Close" />
        <View style={styles.headerText}>
          <Text style={[styles.title, neon.room]}>On the Mac</Text>
          <Text style={styles.subtitle} testID="processes-summary">
            {procs.data
              ? total === 0
                ? `Nothing running. ${list.length} Claude ${list.length === 1 ? 'session is' : 'sessions are'} open.`
                : `${total} ${total === 1 ? 'command' : 'commands'} running in ${busy.length} ${
                    busy.length === 1 ? 'session' : 'sessions'
                  }`
              : 'Loading…'}
          </Text>
        </View>
        <GlassIconButton
          name="refresh"
          onPress={() => void procs.refresh()}
          busy={procs.refreshing}
          size={40}
          testID="processes-refresh"
          label="Refresh"
        />
      </View>

      {!procs.data && !procs.error ? (
        <View style={styles.center}>
          <NeonSpinner color={colors.accent} />
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={styles.body}
          refreshControl={
            <RefreshControl refreshing={procs.refreshing} onRefresh={() => void procs.refresh()} tintColor={colors.accent} />
          }
        >
          {procs.error ? (
            <Text style={styles.error} testID="processes-error">
              {procs.error}
            </Text>
          ) : null}

          {procs.data ? (
            <View style={styles.tiles}>
              <Tile count={busy.length} label="working" color={colors.accent} />
              <Tile count={total} label={total === 1 ? 'command' : 'commands'} color={colors.pink} />
              <Tile count={list.length} label="open" color={colors.user} />
            </View>
          ) : null}

          {busy.length > 0 ? <SectionLabel text="Working now" count={busy.length} /> : null}
          {busy.map((proc) => (
            <View key={proc.pid} style={styles.group} testID={`processes-group-${proc.pid}`}>
              <NeonRing light="card" corner={14} halo={0.6} />
              <View style={styles.groupHeader}>
                <OriginBadge origin={proc.origin} working />
                <Session proc={proc} working />
                {proc.session_id ? (
                  <StopButton
                    testID={`session-stop-${proc.pid}`}
                    label="Stop this session"
                    onPress={() => askStopSession(proc)}
                  />
                ) : null}
              </View>
              {proc.commands.length === 0 ? (
                <Text style={styles.commandMeta}>Claude is working (no command running)</Text>
              ) : null}
              {proc.commands.map((cmd) => (
                <View key={cmd.pid} style={styles.command} testID={`command-${cmd.pid}`}>
                  <View style={styles.commandMain}>
                    <Text style={styles.commandText} numberOfLines={4}>
                      {cmd.command}
                    </Text>
                    <Text style={styles.commandMeta}>
                      {formatDuration(cmd.elapsed)} · {cmd.cpu}% CPU
                      {cmd.processes > 1 ? ` · ${cmd.processes} processes` : ''}
                    </Text>
                  </View>
                  <StopButton
                    testID={`command-stop-${cmd.pid}`}
                    label="Stop command"
                    onPress={() => confirmStop(proc, cmd)}
                    busy={procs.stopping === cmd.pid}
                  />
                </View>
              ))}
            </View>
          ))}

          {quiet.length > 0 ? <SectionLabel text="Open, not working" count={quiet.length} /> : null}
          {quiet.map((proc) => (
            <View key={proc.pid} style={styles.quiet} testID={`claude-${proc.pid}`}>
              <NeonRing corner={14} line={1} />
              <OriginBadge origin={proc.origin} />
              <Session proc={proc} />
            </View>
          ))}

          <View style={styles.note}>
            <Ionicons name="information-circle-outline" size={14} color={colors.textFaint} />
            <Text style={styles.noteText}>
              Shows the Bash commands Claude runs, with keys and passwords hidden. Stop ends one command and what it
              started; the Claude session keeps going.
            </Text>
          </View>
        </ScrollView>
      )}
    </View>
  );
}

function Tile({ count, label, color }: { count: number; label: string; color: string }) {
  const on = count > 0;
  return (
    <View style={[styles.tile, on && { borderColor: `${color}66` }, on && glowOf(color)]} testID={`tile-${label}`}>
      <Text style={[styles.tileCount, on && textGlowOf(color), on && { color }]}>{count}</Text>
      <Text style={styles.tileLabel}>{label}</Text>
    </View>
  );
}

function SectionLabel({ text, count }: { text: string; count: number }) {
  return (
    <Text style={styles.sectionLabel}>
      {text} ({count})
    </Text>
  );
}

// Where it runs, as an icon. A light circles it while Claude works.
function OriginBadge({ origin, working = false }: { origin: ClaudeProcess['origin']; working?: boolean }) {
  return (
    <View style={[styles.origin, working && neon.lit]}>
      <NeonRing light={working ? 'button' : 'none'} corner={19} line={working ? 2 : 1} seconds={1.6} />
      <Ionicons name={ORIGIN_ICON[origin]} size={18} color={working ? colors.accent : colors.textDim} />
    </View>
  );
}

function Session({ proc, working = false }: { proc: ClaudeProcess; working?: boolean }) {
  const status = proc.status === 'busy' ? 'working' : proc.status;
  return (
    <View style={styles.session}>
      <Text style={[styles.sessionTitle, working && neon.text, working && neon.room]} numberOfLines={2}>
        {proc.title}
      </Text>
      <Text style={styles.sessionMeta}>
        {ORIGIN_LABEL[proc.origin]} · {status} · open {formatDuration(proc.elapsed)}
      </Text>
    </View>
  );
}

function StopButton({
  testID,
  label,
  onPress,
  busy = false,
}: {
  testID: string;
  label: string;
  onPress: () => void;
  busy?: boolean;
}) {
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      disabled={busy}
      hitSlop={6}
      style={({ pressed }) => [styles.stop, pressed && glowOf(colors.error)]}
    >
      {busy ? <NeonSpinner size="small" color={colors.error} /> : <Text style={styles.stopText}>Stop</Text>}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    paddingHorizontal: space.md,
    paddingTop: space.xs,
    paddingBottom: space.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.divider,
  },
  headerText: { flex: 1 },
  title: { ...neon.text, color: colors.textPrimary, fontSize: font.title, fontWeight: '600' },
  subtitle: { color: colors.textDim, fontSize: font.small, marginTop: 2 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  body: { padding: space.lg, gap: space.md, paddingBottom: space.xl * 2 },
  error: { color: colors.error, fontSize: font.meta },
  tiles: { flexDirection: 'row', gap: space.md, marginBottom: space.xs },
  tile: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: space.md,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  tileCount: { color: colors.textFaint, fontSize: 26, fontWeight: '700', fontVariant: ['tabular-nums'], paddingHorizontal: space.lg },
  tileLabel: { color: colors.textDim, fontSize: font.small },
  group: {
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    padding: space.md,
    gap: space.md,
    marginBottom: space.sm,
  },
  groupHeader: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  quiet: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    padding: space.md,
  },
  origin: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.bg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  session: { flex: 1, gap: 3 },
  sessionTitle: { color: colors.textPrimary, fontSize: font.h3, fontWeight: '600' },
  sessionMeta: { color: colors.textDim, fontSize: font.small },
  command: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    paddingTop: space.sm,
    borderTopWidth: 1,
    borderTopColor: colors.divider,
  },
  commandMain: { flex: 1, gap: 4 },
  commandText: { color: colors.codeText, fontSize: font.small, fontFamily: mono, lineHeight: 17 },
  commandMeta: { color: colors.textFaint, fontSize: font.tiny, fontFamily: mono },
  stop: {
    minWidth: 56,
    height: 30,
    paddingHorizontal: space.md,
    borderRadius: 15,
    borderWidth: 1,
    borderColor: colors.errorLine,
    backgroundColor: colors.errorFill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stopText: { color: colors.error, fontSize: font.small, fontWeight: '700' },
  sectionLabel: { color: colors.textDim, fontSize: font.small, fontWeight: '600', marginTop: space.sm },
  note: { flexDirection: 'row', gap: space.sm, marginTop: space.md },
  noteText: { flex: 1, color: colors.textFaint, fontSize: font.tiny, lineHeight: 16 },
});
