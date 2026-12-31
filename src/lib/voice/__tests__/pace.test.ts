import AsyncStorage from '@react-native-async-storage/async-storage';
import { DEFAULT_PACE, draftAfter, FINISHED_CHOICES, getPace, LONG_TALK_MS, setPace, waitFor } from '../pace';

it('one second after a finished sentence, unless he picks another', async () => {
  expect(await getPace()).toEqual({ finished: 1000, open: 2500 });
  await setPace({ finished: 800, open: 3500 });
  expect(await getPace()).toEqual({ finished: 800, open: 3500 });
  await AsyncStorage.setItem('voice-pace', '{"finished":5,"open":"x"}');
  expect(await getPace()).toEqual(DEFAULT_PACE);
  await AsyncStorage.setItem('voice-pace', 'broken');
  expect(await getPace()).toEqual(DEFAULT_PACE);
});

it('the early text always has time before the words go out', () => {
  for (const finished of FINISHED_CHOICES) {
    const after = draftAfter({ finished, open: 2500 });
    expect(after).toBeGreaterThanOrEqual(300);
    expect(finished - after).toBeGreaterThanOrEqual(500);
  }
});

it('only a short, finished turn goes out after the short wait', () => {
  expect(waitFor(DEFAULT_PACE, { finished: true, talkedMs: 4000 })).toBe(1000);
  expect(waitFor(DEFAULT_PACE, { finished: false, talkedMs: 4000 })).toBe(2500);
  // December 30, 2026: cut off after 36 s, at a full stop, while he thought.
  expect(waitFor(DEFAULT_PACE, { finished: true, talkedMs: LONG_TALK_MS })).toBe(2500);
  expect(waitFor(DEFAULT_PACE, { finished: true, talkedMs: 4000, over: true })).toBe(2500);
  expect(waitFor({ finished: 2000, open: 1500 }, { finished: false, talkedMs: 0 })).toBe(2000);
});
