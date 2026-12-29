import { Ionicons } from '@expo/vector-icons';
import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Pressable, StyleSheet, Text, View } from 'react-native';
import type { ConversationState } from '../lib/voice/conversationMachine';
import type { EngineStatus } from '../lib/voice/engineStatus';
import { captionPage } from '../lib/voice/captionPage';
import { NeonRing, NeonSpinner } from './Neon';
import { colors, font, glowOf, mono, space, textGlowOf } from '../theme';
import GlassIconButton from './GlassIconButton';

type IoniconName = React.ComponentProps<typeof Ionicons>['name'];

/** While waiting: is the message queued behind a busy Mac tab, or is
 *  Claude working on it? `activity` is the latest tool step, if any. */
export type TalkWait = { queued: boolean; activity: string | null };

const STEPS = ['You', 'Claude', 'Reply'] as const;

type Look = {
  step: 0 | 1 | 2;
  color: string;
  icon: IoniconName | 'spinner';
  title: string;
  hint: string | null;
};

function viewFor(state: Exclude<ConversationState, 'idle'>, wait: TalkWait): Look {
  switch (state) {
    case 'listening':
      return { step: 0, color: colors.user, icon: 'mic', title: 'Your turn, talk now', hint: null };
    case 'transcribing':
      return { step: 0, color: colors.user, icon: 'spinner', title: 'Writing down what you said', hint: null };
    case 'confirming':
      return { step: 0, color: colors.user, icon: 'arrow-up-circle', title: 'Sending…', hint: null };
    case 'waitingReply':
      return wait.queued
        ? { step: 1, color: colors.textDim, icon: 'time-outline', title: 'Queued, the Mac is busy', hint: 'It runs when the Mac tab is done' }
        : { step: 1, color: colors.accent, icon: 'spinner', title: 'Claude is working', hint: 'Tap to silence' };
    case 'speaking':
      return { step: 2, color: colors.talk, icon: 'volume-high', title: 'Speaking', hint: 'Tap to cut it and talk' };
  }
}

function clock(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${s.toString().padStart(2, '0')}`;
}

// The newest words matter most: about three lines of them.
const HEARD_SHOWN = 90;

// Five bars that follow the mic level while it's Ken's turn.
const BAR_SHAPE = [0.45, 0.75, 1, 0.75, 0.45];
function LevelBars({ level, color }: { level: number; color: string }) {
  return (
    <View style={styles.bars} testID="talk-level">
      {BAR_SHAPE.map((k, i) => (
        <View key={i} style={[styles.bar, { height: 4 + Math.round(level * k * 18), backgroundColor: color }]} />
      ))}
    </View>
  );
}

// The send countdown: a line that empties over the cancel window.
function Countdown({ ms, color }: { ms: number; color: string }) {
  const progress = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    progress.setValue(1);
    const anim = Animated.timing(progress, {
      toValue: 0,
      duration: ms,
      easing: Easing.linear,
      useNativeDriver: false,
    });
    anim.start();
    return () => anim.stop();
  }, [ms, progress]);
  const width = progress.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] });
  return (
    <View style={styles.track}>
      <Animated.View style={[styles.fill, { width, backgroundColor: color }]} />
    </View>
  );
}

// Seconds since Claude got the message.
function useElapsed(running: boolean): number {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    if (!running) {
      setSeconds(0);
      return;
    }
    const started = Date.now();
    const timer = setInterval(() => setSeconds(Math.floor((Date.now() - started) / 1000)), 1000);
    return () => clearInterval(timer);
  }, [running]);
  return seconds;
}

// Talk mode's bar (replaces the composer while it's on). It always says
// where the loop is: a three-step track (You, Claude, Reply), a colored
// icon and title, and the detail for that step: the mic level while Ken
// talks, what he said with a send countdown and Cancel, what Claude is
// doing and for how long, and the words being spoken. Tapping it while
// Claude works or speaks silences the voice. Pure presentation.
export default function ConversationPill({
  state,
  transcript,
  heard = '',
  level = 0,
  caption = null,
  captionAt = null,
  wait = { queued: false, activity: null },
  confirmMs = 2000,
  onCancel,
  onSendNow,
  adding = false,
  watching = false,
  engines = null,
  onAddMore,
  onStopWork,
  onDropAdding,
  onInterrupt,
  onExit,
}: {
  state: ConversationState;
  transcript: string | null;
  heard?: string; // his words so far, while he talks (1.20.0)
  level?: number;
  caption?: string | null;
  captionAt?: number | null; // where the voice is in it (1.27.0)
  wait?: TalkWait;
  confirmMs?: number;
  onCancel: () => void;
  onSendNow: () => void; // send what he said so far, without the wait (1.21.0)
  // Claude is still working on what he said before: he adds to it (1.23.0),
  // or it stops for this (1.24.0)
  adding?: false | 'extra' | 'instead';
  watching?: boolean; // the mic is open, so talking interrupts
  engines?: EngineStatus | null; // what really speaks and writes (1.28.0)
  onAddMore?: () => void;
  onStopWork?: () => void;
  onDropAdding?: () => void;
  onInterrupt: () => void;
  onExit: () => void;
}) {
  const elapsed = useElapsed(state === 'waitingReply');
  if (state === 'idle') return null;
  const v = viewFor(state, wait);
  const title =
    state === 'waitingReply' && !wait.queued
      ? `${v.title} · ${clock(elapsed)}`
      : state === 'listening' && adding
        ? adding === 'extra'
          ? 'Add to it, Claude keeps working'
          : 'Claude stops when you finish'
        : v.title;
  const tappable = state === 'speaking' || state === 'waitingReply';

  let detail: React.ReactNode = null;
  if (state === 'listening') {
    detail = (
      <>
        <LevelBars level={level} color={v.color} />
        {heard ? (
          <Text style={styles.said} numberOfLines={3} testID="talk-heard">
            {heard.length > HEARD_SHOWN ? `…${heard.slice(-HEARD_SHOWN)}` : heard}
          </Text>
        ) : null}
      </>
    );
  }
  if (state === 'confirming' && transcript) {
    detail = (
      <>
        <Text style={styles.said} numberOfLines={3} testID="conversation-transcript">
          “{transcript}”
        </Text>
        <Countdown ms={confirmMs} color={v.color} />
      </>
    );
  } else if (state === 'waitingReply') {
    const line = caption ?? (wait.queued ? v.hint : (wait.activity ?? 'Thinking'));
    detail = (
      <Text style={[styles.detail, caption ? styles.caption : null]} numberOfLines={caption ? 4 : 2} testID="talk-detail">
        {caption ? <Subtitle caption={caption} at={captionAt} /> : line}
      </Text>
    );
  } else if (state === 'speaking' && caption) {
    detail = (
      <Text style={[styles.detail, styles.caption]} numberOfLines={4} testID="talk-caption">
        <Subtitle caption={caption} at={captionAt} />
      </Text>
    );
  }

  return (
    <View style={styles.wrap}>
      <Pressable
        testID="conversation-pill"
        accessibilityRole={tappable ? 'button' : undefined}
        accessibilityLabel={title}
        accessibilityLiveRegion="polite"
        style={[styles.pill, glowOf(v.color), { borderColor: `${v.color}66` }]}
        onPress={tappable ? onInterrupt : undefined}
      >
        <NeonRing light="track" tint={v.color} corner={18} seconds={2.2} inset={-1.5} />
        <View style={styles.steps}>
          {STEPS.map((name, i) => (
            <View key={name} style={styles.step}>
              <View style={[styles.dot, i <= v.step ? { backgroundColor: i === v.step ? v.color : colors.textFaint } : null]} />
              <Text style={[styles.stepText, i === v.step ? { color: v.color } : null]}>{name}</Text>
            </View>
          ))}
          <View style={styles.spacer} />
          <GlassIconButton name="close" onPress={onExit} size={30} testID="conversation-exit" label="Leave talk mode" />
        </View>
        <View style={styles.row}>
          <View style={[styles.badge, { backgroundColor: `${v.color}22` }, glowOf(v.color)]}>
            {v.icon === 'spinner' ? (
              <NeonSpinner size="small" color={v.color} />
            ) : (
              <Ionicons name={v.icon} size={22} color={v.color} />
            )}
          </View>
          <View style={styles.body}>
            <Text style={[styles.title, textGlowOf(v.color), { color: v.color }]} testID="talk-title">
              {title}
            </Text>
            {detail}
            {v.hint && !(wait.queued && state === 'waitingReply') ? (
              <Text style={styles.hint} testID="talk-hint">
                {watching ? 'Mic on: talk to interrupt' : v.hint}
              </Text>
            ) : null}
          </View>
          {state === 'confirming' ? (
            <Pressable testID="conversation-cancel" onPress={onCancel} hitSlop={8} style={styles.cancel}>
              <Text style={styles.cancelText}>Cancel</Text>
            </Pressable>
          ) : null}
          {state === 'listening' && adding && (!heard || adding === 'instead') && onDropAdding ? (
            <Pressable testID="conversation-drop" onPress={onDropAdding} hitSlop={8} style={styles.cancel}>
              <Text style={styles.cancelText}>Never mind</Text>
            </Pressable>
          ) : null}
          {state === 'listening' || state === 'confirming' ? (
            <Pressable
              testID="conversation-send"
              accessibilityRole="button"
              accessibilityLabel="Send now"
              onPress={onSendNow}
              hitSlop={10}
              style={({ pressed }) => [styles.send, glowOf(v.color), { backgroundColor: v.color }, pressed && styles.pressed]}
            >
              <Ionicons name="arrow-up" size={28} color={colors.bg} />
            </Pressable>
          ) : null}
        </View>
        {state === 'waitingReply' && onStopWork && onAddMore ? (
          <View style={styles.actions}>
            <BigButton id="conversation-stop" icon="stop" text="Stop" label="Stop Claude and talk" color={colors.error} onPress={onStopWork} />
            <BigButton id="conversation-add" icon="mic" text="Add" label="Say something more while Claude works" color={colors.user} onPress={onAddMore} />
          </View>
        ) : null}
        {state === 'speaking' ? (
          <View style={styles.actions}>
            <BigButton id="conversation-cut" icon="mic" text="Interrupt" label="Cut the voice and talk" color={colors.user} onPress={onInterrupt} />
          </View>
        ) : null}
        {engines ? <InUseLine {...engines} /> : null}
      </Pressable>
    </View>
  );
}

// Small when all is as chosen; says so when it isn't.
function InUseLine({ voice, writing }: EngineStatus) {
  const problems = [
    writing.problem && `${writing.problem}, so ${writing.name} writes your words.`,
    voice.problem && `${voice.problem}, so you hear ${voice.name}.`,
  ].filter(Boolean);
  return problems.length ? (
    <Text style={styles.problem} testID="talk-engines">
      {problems.join(' ')}
    </Text>
  ) : (
    <Text style={styles.hint} numberOfLines={1} testID="talk-engines">
      {writing.name} writes, {voice.name} speaks
    </Text>
  );
}

// The words said so far fade, the one being said stands out.
function Subtitle({ caption, at }: { caption: string; at: number | null }) {
  const { said, now, rest } = captionPage(caption, at);
  return (
    <>
      {said ? <Text style={styles.wordSaid}>{said} </Text> : null}
      {now ? (
        <Text style={styles.wordNow} testID="talk-word">
          {now}
        </Text>
      ) : null}
      {rest ? `${now ? ' ' : ''}${rest}` : null}
    </>
  );
}

function BigButton({ id, icon, text, label, color, onPress }: { id: string; icon: IoniconName; text: string; label: string; color: string; onPress: () => void }) {
  return (
    <Pressable
      testID={id}
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [styles.big, glowOf(color), { backgroundColor: color }, pressed && styles.pressed]}
    >
      <Ionicons name={icon} size={24} color={colors.bg} />
      <Text style={styles.bigText}>{text}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  wrap: {
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    borderTopWidth: 1,
    borderTopColor: colors.divider,
    backgroundColor: colors.bg,
  },
  pill: {
    borderRadius: 18,
    borderWidth: 1.5,
    backgroundColor: colors.inputBg,
    paddingHorizontal: space.md,
    paddingTop: space.sm,
    paddingBottom: space.md,
    gap: space.sm,
  },
  steps: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  step: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: colors.border },
  stepText: { color: colors.textFaint, fontSize: font.tiny, fontFamily: mono },
  spacer: { flex: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  badge: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  body: { flex: 1, gap: 4 },
  title: { fontSize: font.title, fontFamily: mono, fontWeight: '600' },
  detail: { color: colors.textDim, fontSize: font.body, fontFamily: mono },
  caption: { color: colors.textBody },
  wordSaid: { color: colors.textFaint },
  // Color only: bold would shift the line at every word.
  wordNow: { color: colors.bg, backgroundColor: colors.talk },
  said: { color: colors.textBody, fontSize: font.body, fontFamily: mono },
  hint: { color: colors.textFaint, fontSize: font.tiny, fontFamily: mono },
  problem: { color: colors.warn, fontSize: font.tiny, fontFamily: mono },
  bars: { flexDirection: 'row', alignItems: 'center', gap: 4, height: 24 },
  bar: { width: 5, borderRadius: 3 },
  track: { height: 3, borderRadius: 2, backgroundColor: colors.border, overflow: 'hidden' },
  fill: { height: 3 },
  cancel: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
  // Big on purpose: found without looking.
  send: { width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center' },
  actions: { flexDirection: 'row', gap: space.md },
  big: { flex: 1, height: 56, borderRadius: 16, flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center' },
  bigText: { color: colors.bg, fontSize: font.title, fontFamily: mono, fontWeight: '600' },
  pressed: { opacity: 0.6 },
  cancelText: { color: colors.error, fontSize: font.small, fontFamily: mono },
});
