import { StatusBar } from 'expo-status-bar';
import { useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';
import {
  fullScreenRotation,
  nextRotation,
  turnedInsets,
  turnedSize,
  type Insets,
  type Rotation,
  type Size,
} from '../lib/media/rotation';
import { space } from '../theme';
import { colors } from '../theme';
import GlassIconButton from './GlassIconButton';
import ZoomArea, { type ZoomHandle } from './ZoomArea';

const NO_INSETS: Insets = { top: 0, right: 0, bottom: 0, left: 0 };
const HIDE_AFTER_MS = 3000;
const ZOOM_OUT_MS = 80;

// A photo or video that zooms, turns, and fills the screen (ticket 40).
// `render` draws the media at the size it is given; `controls` is the
// video's play bar. Full screen turns a wide picture sideways by itself.
// The same view grows to full screen, never a second one: a paused video
// stays black on a new view.
export default function MediaViewer({
  label,
  testID,
  mediaSize,
  full,
  onFull,
  autoHide = false,
  render,
  controls,
}: {
  label: string;
  testID: string;
  mediaSize: Size | null; // null until known
  full: boolean;
  onFull: (full: boolean) => void; // the parent clears the screen around us
  autoHide?: boolean; // hide the buttons after a moment (a playing video)
  render: (size: Size) => ReactNode;
  controls?: (hold: (held: boolean) => void) => ReactNode;
}) {
  const safe = useContext(SafeAreaInsetsContext) ?? NO_INSETS;
  const insets = full ? safe : NO_INSETS;
  const [turned, setTurned] = useState<Rotation>(0);
  // null: follow the picture's shape until Ken turns it himself.
  const [fullTurned, setFullTurned] = useState<Rotation | null>(null);
  const [box, setBox] = useState<Size | null>(null);
  const [shown, setShown] = useState(true);
  const [held, setHeld] = useState(false);
  const [touches, setTouches] = useState(0); // using the buttons keeps them up
  const rotation = !full ? turned : (fullTurned ?? (box ? fullScreenRotation(mediaSize, box) : 0));

  const zoom = useRef<ZoomHandle>(null);
  const pending = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (pending.current) clearTimeout(pending.current);
    },
    [],
  );
  // iOS misplaces a picture whose size changes while it is zoomed, so zoom
  // out first and give that a moment to land.
  const reshape = (change: () => void) => {
    if (pending.current) return;
    if (!zoom.current?.reset()) return change();
    pending.current = setTimeout(() => {
      pending.current = null;
      change();
    }, ZOOM_OUT_MS);
  };
  const turn = () => reshape(() => (full ? setFullTurned : setTurned)(nextRotation(rotation)));
  const toggleFull = () =>
    reshape(() => {
      if (!full) setFullTurned(turned || null);
      onFull(!full);
    });

  useEffect(() => {
    if (!autoHide || !shown || held) return;
    const timer = setTimeout(() => setShown(false), HIDE_AFTER_MS);
    return () => clearTimeout(timer);
  }, [autoHide, shown, held, rotation, touches, full]);

  const size = box ? turnedSize(box, rotation) : null;
  const edge = turnedInsets(insets, rotation);
  return (
    <View
      style={styles.stage}
      testID={`${testID}-stage`}
      onLayout={(e) => {
        const { width, height } = e.nativeEvent.layout;
        setBox((old) => (old && old.width === width && old.height === height ? old : { width, height }));
      }}
    >
      {full ? <StatusBar hidden /> : null}
      {box && size ? (
        <View
          testID={`${testID}-frame`}
          style={{
            position: 'absolute',
            left: (box.width - size.width) / 2,
            top: (box.height - size.height) / 2,
            ...size,
            transform: [{ rotate: `${rotation}deg` }],
          }}
        >
          <ZoomArea
            ref={zoom}
            size={size}
            testID={testID}
            label={label}
            onTap={() => setShown((s) => !s)}
          >
            {render(size)}
          </ZoomArea>
          {shown ? (
            <>
              <View style={[styles.buttons, { top: edge.top + space.md, right: edge.right + space.md }]}>
                <View style={styles.backing}>
                  <GlassIconButton
                    name="refresh"
                    label="Rotate"
                    size={44}
                    testID={`${testID}-rotate`}
                    onPress={turn}
                  />
                </View>
                <View style={styles.backing}>
                  <GlassIconButton
                    name={full ? 'contract' : 'expand'}
                    label={full ? 'Exit full screen' : 'Full screen'}
                    size={44}
                    testID={full ? `${testID}-exit-full` : `${testID}-enter-full`}
                    onPress={toggleFull}
                  />
                </View>
              </View>
              {controls ? (
                <View
                  onTouchEnd={() => setTouches((n) => n + 1)}
                  style={[
                    styles.controls,
                    {
                      left: edge.left + space.md,
                      right: edge.right + space.md,
                      bottom: Math.max(edge.bottom, space.md),
                    },
                  ]}
                >
                  {controls(setHeld)}
                </View>
              ) : null}
            </>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  stage: { flex: 1, overflow: 'hidden', backgroundColor: '#000' },
  buttons: { position: 'absolute', flexDirection: 'row', gap: space.sm },
  backing: { borderRadius: 22, backgroundColor: colors.overMedia },
  controls: { position: 'absolute' },
});
