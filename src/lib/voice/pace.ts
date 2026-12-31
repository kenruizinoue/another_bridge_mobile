// How long Ken can be quiet before his words are sent (1.37.0). He picks it
// in Settings: one wait for a finished sentence, one for an open one.
import AsyncStorage from '@react-native-async-storage/async-storage';

export type Pace = {
  /** After a finished sentence (lib/voice/finished). */
  finished: number;
  /** After anything else: he may be thinking. */
  open: number;
};

export const FINISHED_CHOICES = [800, 1000, 1200, 1500, 2000];
export const OPEN_CHOICES = [1500, 2000, 2500, 3500];
export const DEFAULT_PACE: Pace = { finished: 1000, open: 2500 };
const KEY = 'voice-pace';

export async function getPace(): Promise<Pace> {
  try {
    const saved = JSON.parse((await AsyncStorage.getItem(KEY)) ?? '{}') as Partial<Pace>;
    return {
      finished: FINISHED_CHOICES.includes(saved.finished ?? 0) ? saved.finished! : DEFAULT_PACE.finished,
      open: OPEN_CHOICES.includes(saved.open ?? 0) ? saved.open! : DEFAULT_PACE.open,
    };
  } catch {
    return DEFAULT_PACE;
  }
}

export async function setPace(pace: Pace): Promise<void> {
  await AsyncStorage.setItem(KEY, JSON.stringify(pace));
}

/** The early text takes 0.2 to 0.4 s, so it starts this long before. */
export const draftAfter = (pace: Pace) => Math.min(600, pace.finished - 500);

/** He talks this long: he is explaining something, and a full stop is often
 *  just where he thinks about the next sentence (1.37.1). */
export const LONG_TALK_MS = 15_000;

/** The silence that ends his turn. Over Claude's work or voice (`over`) no
 *  early text tells a finished sentence, so it is the longer one too. */
export function waitFor(pace: Pace, turn: { finished: boolean; talkedMs: number; over?: boolean }): number {
  const sure = turn.finished && !turn.over && turn.talkedMs < LONG_TALK_MS;
  return sure ? pace.finished : Math.max(pace.open, pace.finished);
}
