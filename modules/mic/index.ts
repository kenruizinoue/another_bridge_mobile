// The app's own native module with talk mode's one mic, open from the start
// of the talk to its end, also behind another app (modules/mic/ios). Null in Jest, in Expo Go and on a build made before it
// was added.
import { requireOptionalNativeModule } from 'expo';

export type MicNative = {
  /** Talk mode starts or ends: open the mic, or close it. */
  arm(on: boolean): Promise<void>;
  /** Is it open right now? */
  held(): boolean;
  /** Does it take the phone's own voice out? Not in builds before 1.40.2. */
  clean?(): boolean;
  /** A turn on the held mic. Same events as expo-speech-recognition. */
  start(language: string, record: boolean): void;
  stop(): void;
  abort(): void;
  addListener(
    name: 'change',
    listener: (event: { what: string; otherAudio: boolean; detail: string; route: string; echoCancelling: boolean; why: string }) => void,
  ): { remove: () => void };
  addListener(name: string, listener: (event: never) => void): { remove: () => void };
};

export const micNative = requireOptionalNativeModule<MicNative>('Mic');
