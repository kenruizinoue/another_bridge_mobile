import { useEventListener } from 'expo';
import type { VideoPlayer } from 'expo-video';
import { Ionicons } from '@expo/vector-icons';
import { useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View, type GestureResponderEvent } from 'react-native';
import { clock } from '../lib/media/rotation';
import { colors, font, mono, space } from '../theme';

const SKIP_SECONDS = 10;
const SEEK_EVERY_MS = 150;

type IoniconName = React.ComponentProps<typeof Ionicons>['name'];

// The video's play bar: play, back and forward 10 seconds, a bar to drag,
// and sound. Ours, not iOS's, because iOS's own bar can't turn with the
// picture and its gestures fight the pinch zoom.
export default function VideoControls({
  player,
  playing,
  hold,
}: {
  player: VideoPlayer;
  playing: boolean;
  hold: (held: boolean) => void; // keep the bar on screen while dragging
}) {
  const [time, setTime] = useState(player.currentTime || 0);
  const [muted, setMuted] = useState(!!player.muted);
  const [dragged, setDragged] = useState<number | null>(null);
  const width = useRef(0);
  const lastSeek = useRef(0);
  const duration = player.duration || 0;

  useEventListener(player, 'timeUpdate', (e) => setTime(e.currentTime));

  const seek = (to: number) => {
    const next = Math.min(Math.max(to, 0), duration);
    player.currentTime = next;
    setTime(next);
  };
  const drag = (e: GestureResponderEvent, done: boolean) => {
    if (!width.current || !duration) return;
    const at = Math.min(Math.max(e.nativeEvent.locationX / width.current, 0), 1) * duration;
    const now = Date.now();
    setDragged(done ? null : at);
    if (done || now - lastSeek.current > SEEK_EVERY_MS) {
      lastSeek.current = now;
      seek(at);
    }
  };

  const at = dragged ?? time;
  const percent = duration ? Math.min(at / duration, 1) * 100 : 0;
  return (
    <View style={styles.bar}>
      <View style={styles.row}>
        <Text style={styles.time} testID="video-time">
          {clock(at)}
        </Text>
        <View
          testID="video-scrubber"
          accessibilityRole="adjustable"
          accessibilityLabel="Position"
          accessibilityValue={{ text: `${clock(at)} of ${clock(duration)}` }}
          accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
          onAccessibilityAction={(e) =>
            seek(player.currentTime + (e.nativeEvent.actionName === 'increment' ? SKIP_SECONDS : -SKIP_SECONDS))
          }
          accessible
          style={styles.scrubber}
          onLayout={(e) => {
            width.current = e.nativeEvent.layout.width;
          }}
          onStartShouldSetResponder={() => true}
          onMoveShouldSetResponder={() => true}
          onResponderTerminationRequest={() => false}
          onResponderGrant={(e) => {
            hold(true);
            drag(e, false);
          }}
          onResponderMove={(e) => drag(e, false)}
          onResponderRelease={(e) => {
            drag(e, true);
            hold(false);
          }}
          onResponderTerminate={() => {
            setDragged(null);
            hold(false);
          }}
        >
          <View pointerEvents="none" style={styles.track}>
            <View style={[styles.done, { width: `${percent}%` }]} />
          </View>
          <View pointerEvents="none" style={[styles.knob, { left: `${percent}%` }]} />
        </View>
        <Text style={styles.time}>{clock(duration)}</Text>
      </View>
      <View style={styles.row}>
        <View style={styles.side} />
        <View style={styles.middle}>
          <Control icon="play-back" label="Back 10 seconds" testID="video-back" onPress={() => seek(player.currentTime - SKIP_SECONDS)} />
          <Control
            icon={playing ? 'pause' : 'play'}
            label={playing ? 'Pause' : 'Play'}
            testID="video-play"
            size={30}
            onPress={() => (playing ? player.pause() : player.play())}
          />
          <Control icon="play-forward" label="Forward 10 seconds" testID="video-forward" onPress={() => seek(player.currentTime + SKIP_SECONDS)} />
        </View>
        <View style={[styles.side, styles.end]}>
          <Control
            icon={muted ? 'volume-mute' : 'volume-high'}
            label={muted ? 'Sound on' : 'Mute'}
            testID="video-mute"
            onPress={() => {
              player.muted = !muted;
              setMuted(!muted);
            }}
          />
        </View>
      </View>
    </View>
  );
}

function Control({
  icon,
  label,
  onPress,
  testID,
  size = 22,
}: {
  icon: IoniconName;
  label: string;
  onPress: () => void;
  testID: string;
  size?: number;
}) {
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [styles.control, pressed && styles.pressed]}
    >
      <Ionicons name={icon} size={size} color={colors.textPrimary} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  bar: {
    borderRadius: 14,
    paddingHorizontal: space.md,
    paddingTop: space.xs,
    backgroundColor: 'rgba(11,15,20,0.65)',
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  time: { color: colors.textPrimary, fontSize: font.small, fontFamily: mono, minWidth: 34, textAlign: 'center' },
  scrubber: { flex: 1, height: 36, justifyContent: 'center' },
  track: { height: 4, borderRadius: 2, backgroundColor: 'rgba(242,245,248,0.3)', overflow: 'hidden' },
  done: { height: 4, backgroundColor: colors.accent },
  knob: { position: 'absolute', width: 14, height: 14, borderRadius: 7, marginLeft: -7, backgroundColor: colors.textPrimary },
  side: { flex: 1 },
  end: { alignItems: 'flex-end' },
  middle: { flexDirection: 'row', gap: space.lg },
  control: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  pressed: { opacity: 0.6 },
});
