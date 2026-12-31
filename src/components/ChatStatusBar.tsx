import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { HoldReason, SyncedHold, TabQuestion } from '../api/sessions';
import type { TerminalInfo } from '../api/types';
import QuestionCard from './QuestionCard';
import { NeonLine, NeonSpinner } from './Neon';
import { colors, font, mono, space } from '../theme';

// The strip above the composer: queued messages waiting on the Mac, the
// working indicator while a turn runs, a terminal tab working on this
// session, or the last send error.
export function workingLabel({
  queued,
  sending,
  live,
  streaming,
  offline,
  held = null,
  heldBy = [],
}: {
  queued: number;
  sending: boolean;
  live: boolean;
  streaming: boolean;
  offline: boolean;
  held?: HoldReason | null;
  heldBy?: string[];
}): string {
  if (offline) return 'reconnecting to the Mac…';
  if (streaming) return 'streaming…';
  // Queued messages waiting for the turn ahead of them to start, for the
  // terminal tab to finish, or for a free slot under the bridge's cap.
  if (queued > 0 && !sending && !live) {
    if (held === 'paused') return `stopped, ${queued} queued`;
    if (held === 'terminal') return `${queued} queued until the Mac terminal is done…`;
    if (held === 'limit') {
      return heldBy.length > 0
        ? `${queued} queued, waiting for ${joinNames(heldBy)} to finish…`
        : `${queued} queued, other phone turns are running…`;
    }
    return `${queued} queued, waiting to start…`;
  }
  return 'claude is working on the Mac…';
}

// Synced mode: why a message is not in the Mac tab yet, and what to do.
export function syncedHoldLabel(held: SyncedHold): string {
  switch (held) {
    case 'opening':
      return 'opening the chat in iTerm…';
    case 'trust':
      return 'The new Mac tab asks if you trust the folder. Answer it at the Mac, or switch to Phone.';
    case 'question':
      return 'Claude is waiting for an answer in the Mac tab. Answer it there, or switch to Phone.';
    case 'tab_busy':
      return 'Claude is working in the Mac tab. Your message goes in when it finishes.';
    case 'background':
      return 'The Mac tab has to reload this chat first, and a job it started is still running. It waits for the job; Send now reloads anyway.';
    case 'draft':
      return 'The Mac tab has unsent text, so nothing is typed over it. Send or clear it there, or switch to Phone.';
    case 'no_tab':
      return "This chat isn't in an iTerm tab the Mac can type into. Switch to Phone to send it.";
    case 'unconfirmed':
      return 'Typed into the Mac tab, but it never showed up in the chat. Check the tab before you tap Send now.';
  }
}

const SYNCED_HOLDS: readonly string[] = [
  'opening', 'trust', 'question', 'tab_busy', 'background', 'draft', 'no_tab', 'unconfirmed',
];
const isSyncedHold = (held: HoldReason | null): held is SyncedHold => !!held && SYNCED_HOLDS.includes(held);
// These clear by themselves; the others need Ken.
const MOVES_ALONE: readonly string[] = ['opening', 'tab_busy'];

// "A", "A and B", "A, B and C"
function joinNames(names: string[]): string {
  return names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

// "working in the Mac terminal, 2 agents running"
export function terminalLabel(terminal: TerminalInfo): string {
  const agents = terminal.agents === 1 ? '1 agent running' : `${terminal.agents} agents running`;
  if (typeof terminal.compacting === 'string') {
    return `compacting the conversation…${terminal.compacting ? ` ${terminal.compacting}` : ''}`;
  }
  if (terminal.waiting) return 'Claude is waiting for an answer in the Mac tab';
  if (!terminal.active && terminal.shells) {
    return `${terminal.shells === 1 ? '1 command' : `${terminal.shells} commands`} running in the background`;
  }
  return terminal.agents > 0 ? `working in the Mac terminal, ${agents}` : 'working in the Mac terminal';
}

export default function ChatStatusBar({
  queued,
  sending,
  syncing,
  live = false,
  offline = false,
  streaming,
  sendError,
  held = null,
  heldBy = [],
  terminal = null,
  onSendAnyway,
  showQueueList = true,
  typing = false,
  tabScreen = null,
  question = null,
  onAnswer,
  auto = false,
}: {
  queued: string[];
  sending: boolean;
  syncing: boolean;
  live?: boolean;
  offline?: boolean;
  streaming: boolean;
  sendError: string | null;
  held?: HoldReason | null;
  heldBy?: string[];
  terminal?: TerminalInfo | null;
  onSendAnyway?: () => void;
  showQueueList?: boolean; // false when QueueTray shows the queue (1.9.0)
  typing?: boolean; // a message is being typed into the Mac tab (Synced)
  tabScreen?: string | null; // what the Mac tab shows while it waits on Ken
  question?: TabQuestion | null; // the same, with its choices (1.18.0)
  onAnswer?: (choice: number, text?: string, instead?: string) => Promise<string | null>;
  auto?: boolean; // automatic mode answers in a moment (1.19.0)
}) {
  const asked = !offline && !typing && onAnswer ? question : null;
  const syncedHold = !asked && !offline && !typing && queued.length > 0 && isSyncedHold(held) ? held : null;
  const compacting = typeof terminal?.compacting === 'string';
  const waiting = queued.length > 0 && !!held && !sending && !live;
  return (
    <>
      {showQueueList && queued.length > 0 ? (
        <View style={styles.queueList}>
          {queued.map((m, i) => (
            <Text key={i} style={styles.queueItem} numberOfLines={1}>
              ⋯ {m}
            </Text>
          ))}
        </View>
      ) : null}

      {asked && onAnswer ? <QuestionCard question={asked} onAnswer={onAnswer} auto={auto} /> : null}

      {asked ? null : (typing || syncedHold) && !sending && !live ? (
        <View style={styles.syncedBar} testID="synced-hold">
          {tabScreen && syncedHold ? (
            <Text style={styles.tabScreen} testID="synced-screen">
              {tabScreen}
            </Text>
          ) : null}
          <View style={styles.syncedRow}>
            {!syncedHold || MOVES_ALONE.includes(syncedHold) ? (
              <NeonSpinner size="small" color={colors.accent} />
            ) : (
              <Ionicons name="alert-circle-outline" size={16} color={colors.accent} />
            )}
            <Text style={styles.workingText}>
              {syncedHold ? syncedHoldLabel(syncedHold) : 'typing it into the Mac tab…'}
            </Text>
          </View>
        </View>
      ) : sending || syncing ? (
        // Persists until the run truly finishes (the `done` event, or
        // catch-up seeing running=false AND the queue empty).
        <View style={styles.bar}>
          <NeonLine />
          <NeonSpinner size="small" color={colors.accent} />
          <Text style={styles.workingText}>
            {compacting && !offline
              ? terminalLabel(terminal)
              : workingLabel({ queued: queued.length, sending, live, streaming, offline, held, heldBy })}
          </Text>
          {waiting && onSendAnyway ? (
            <Pressable
              testID="send-anyway"
              accessibilityRole="button"
              onPress={onSendAnyway}
              style={styles.sendAnyway}
            >
              <Text style={styles.sendAnywayText}>Send anyway</Text>
            </Pressable>
          ) : null}
        </View>
      ) : terminal?.active || terminal?.waiting || terminal?.shells ? (
        // A terminal tab is working on this session. New messages wait in
        // the bridge's queue until it's done, and its replies show here.
        <View style={styles.bar}>
          <NeonLine />
          <NeonSpinner size="small" />
          <Text style={styles.workingText}>
            {offline ? 'can’t reach the Mac, checking again…' : terminalLabel(terminal)}
          </Text>
        </View>
      ) : sendError ? (
        <View style={styles.bar}>
          <Text style={styles.errorText} numberOfLines={2}>
            ✕ {sendError}
          </Text>
        </View>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    backgroundColor: colors.inputBg,
    borderTopWidth: 1,
    borderTopColor: colors.divider,
  },
  syncedBar: {
    gap: space.sm,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    backgroundColor: colors.inputBg,
    borderTopWidth: 1,
    borderTopColor: colors.divider,
  },
  syncedRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  tabScreen: {
    color: colors.textBody,
    fontSize: font.tiny,
    lineHeight: 15,
    fontFamily: mono,
    padding: space.sm,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.bg,
  },
  workingText: { color: colors.textDim, fontSize: font.small, fontFamily: mono, flexShrink: 1 },
  sendAnyway: {
    marginLeft: 'auto',
    paddingHorizontal: space.md,
    paddingVertical: 4,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.accentLine,
  },
  sendAnywayText: { color: colors.accent, fontSize: font.small, fontFamily: mono },
  errorText: { color: colors.error, fontSize: font.small, fontFamily: mono, flex: 1 },
  queueList: {
    paddingHorizontal: space.md,
    paddingTop: space.sm,
    gap: 2,
    backgroundColor: colors.inputBg,
    borderTopWidth: 1,
    borderTopColor: colors.divider,
  },
  queueItem: { color: colors.textFaint, fontSize: font.small, fontFamily: mono },
});
