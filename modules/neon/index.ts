// The app's own native view for the neon light (modules/neon/ios). Null in
// Jest, in Expo Go and on a build made before it was added.
import { requireNativeViewManager, requireOptionalNativeModule } from 'expo-modules-core';
import type { ComponentType } from 'react';
import type { ViewProps } from 'react-native';

export type NeonNativeProps = ViewProps & {
  light: 'none' | 'card' | 'button' | 'track' | 'loader' | 'line'; // which light moves
  frame: 'none' | 'faint' | 'lit'; // the still ring under it
  tint?: string; // the track light's color
  corner: number;
  line: number; // ring width
  seconds: number; // one lap
  halo: number; // 0 to 1, the blurred light around a card
};

export const NeonNativeView: ComponentType<NeonNativeProps> | null = requireOptionalNativeModule('Neon')
  ? requireNativeViewManager<NeonNativeProps>('Neon')
  : null;
