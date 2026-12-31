// Talk mode goes on listening behind another app (Waze, Maps) or a locked
// screen (1.39.0). iOS opens no mic from the background, so the app's own
// native module keeps one open for the whole talk, in front too (1.40.0).
import AsyncStorage from '@react-native-async-storage/async-storage';
import { micNative } from '../../../modules/mic';
import { trace } from '../trace';

const KEY = 'talk-behind-apps';

export async function getBehindApps(): Promise<boolean> {
  return (await AsyncStorage.getItem(KEY)) !== 'false';
}
export async function setBehindApps(enabled: boolean): Promise<void> {
  await AsyncStorage.setItem(KEY, String(enabled));
}

export type BehindApps = {
  /** The mic is held, so new ones open in the background too. */
  held: () => boolean;
  /** The mic takes the phone's own voice out (echo cancelling). */
  clean?: () => boolean;
  /** A phone call is over and the mic is held again. */
  onBack: (then: () => void) => () => void;
};

/** The one mic is open, so it serves the turn. Behind another app iOS
 *  refuses any other one and any change to the audio (1.39.1). */
export const micHeld = () => micNative?.held() ?? false;

export const behindApps: BehindApps = {
  held: micHeld,
  clean: () => micNative?.clean?.() ?? false,
  onBack: (then) => {
    const sub = micNative?.addListener('change', (event) => {
      trace('mic.behind', event);
      if (event.what === 'held' && event.detail === 'after a call') then();
    });
    return () => sub?.remove();
  },
};

let opening: Promise<unknown> = Promise.resolve();
/** Talk mode starts or ends. The first turn waits for the mic. */
export function armMic(on: boolean): Promise<void> {
  const next = Promise.resolve(micNative?.arm(on)).catch(() => {});
  opening = next;
  return next;
}
/** The mic is open, or it won't be (soon). */
export async function micReady(waitMs = 1500): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([opening, new Promise<void>((r) => (timer = setTimeout(r, waitMs)))]);
  clearTimeout(timer);
}
