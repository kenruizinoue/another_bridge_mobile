import { useEffect, useImperativeHandle, useRef, type ReactNode, type Ref } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  type GestureResponderEvent,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import type { Size } from '../lib/media/rotation';

export const MAX_ZOOM = 6;
const DOUBLE_TAP_ZOOM = 2.5;
const DOUBLE_TAP_MS = 260;

// reset() shows the whole picture again; true when it was zoomed.
export type ZoomHandle = { reset: () => boolean };

// iOS's own pinch zoom and drag around `children`. A double tap zooms in
// on that spot, and back out; a single tap calls onTap.
export default function ZoomArea({
  size,
  onTap,
  testID,
  label,
  children,
  ref,
}: {
  size: Size;
  onTap: () => void;
  testID: string;
  label: string;
  children: ReactNode;
  ref?: Ref<ZoomHandle>;
}) {
  const scroll = useRef<ScrollView>(null);
  const zoomed = useRef(false);
  const waiting = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (waiting.current) clearTimeout(waiting.current);
    },
    [],
  );

  useImperativeHandle(ref, () => ({
    reset: () => {
      if (!zoomed.current) return false;
      zoomed.current = false;
      scroll.current?.scrollResponderZoomTo({ x: 0, y: 0, ...size, animated: false });
      return true;
    },
  }));

  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    zoomed.current = (e.nativeEvent.zoomScale ?? 1) > 1.01;
  };

  const onPress = (e: GestureResponderEvent) => {
    const { locationX, locationY } = e.nativeEvent;
    if (!waiting.current) {
      waiting.current = setTimeout(() => {
        waiting.current = null;
        onTap();
      }, DOUBLE_TAP_MS);
      return;
    }
    clearTimeout(waiting.current);
    waiting.current = null;
    const width = zoomed.current ? size.width : size.width / DOUBLE_TAP_ZOOM;
    const height = zoomed.current ? size.height : size.height / DOUBLE_TAP_ZOOM;
    scroll.current?.scrollResponderZoomTo({
      x: zoomed.current ? 0 : clamp(locationX - width / 2, size.width - width),
      y: zoomed.current ? 0 : clamp(locationY - height / 2, size.height - height),
      width,
      height,
      animated: true,
    });
  };

  return (
    <ScrollView
      ref={scroll}
      testID={`${testID}-zoom`}
      style={StyleSheet.absoluteFill}
      contentContainerStyle={size}
      minimumZoomScale={1}
      maximumZoomScale={MAX_ZOOM}
      centerContent
      showsHorizontalScrollIndicator={false}
      showsVerticalScrollIndicator={false}
      scrollEventThrottle={16}
      onScroll={onScroll}
    >
      <Pressable testID={`${testID}-tap`} accessibilityLabel={label} onPress={onPress} style={size}>
        <View pointerEvents="none" style={StyleSheet.absoluteFill}>
          {children}
        </View>
      </Pressable>
    </ScrollView>
  );
}

function clamp(value: number, max: number): number {
  return Math.min(Math.max(value, 0), max);
}
