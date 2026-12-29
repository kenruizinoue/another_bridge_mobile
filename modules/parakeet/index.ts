// The app's own native module for Parakeet (modules/parakeet/ios). Null in
// Jest, in Expo Go and on a build made before it was added.
import { requireOptionalNativeModule } from 'expo';

export type ParakeetNative = {
  isDownloaded(): boolean;
  download(): Promise<void>;
  transcribe(uri: string): Promise<string>;
  remove(): Promise<void>;
  addListener(name: 'progress', listener: (event: { fraction: number }) => void): { remove: () => void };
};

export const parakeetNative = requireOptionalNativeModule<ParakeetNative>('Parakeet');
