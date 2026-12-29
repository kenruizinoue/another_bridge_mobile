// Short sounds and taps that tell Ken where talk mode is without looking
// (ticket 38): a rising chime when it's his turn, a soft note when his
// message goes out, a faint tick while Claude works, a falling pair on an
// error. The only voice file touching the native player and haptics, so
// the hook's tests inject a fake.
import { createAudioPlayer } from 'expo-audio';
import * as Haptics from 'expo-haptics';

export type Cue = 'listen' | 'sent' | 'working' | 'error';

const SOUNDS: Record<Cue, number> = {
  listen: require('../../../assets/earcons/listen.wav'),
  sent: require('../../../assets/earcons/sent.wav'),
  working: require('../../../assets/earcons/working.wav'),
  error: require('../../../assets/earcons/error.wav'),
};

// Longest cue is under 400 ms; a stuck player never blocks the loop.
const MAX_CUE_MS = 700;

function haptic(cue: Cue): void {
  const tap =
    cue === 'listen'
      ? Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)
      : cue === 'sent'
        ? Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
        : cue === 'error'
          ? Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error)
          : null;
  tap?.catch(() => {});
}

/** Play a cue and resolve when it has finished (or failed). */
export function playCue(cue: Cue): Promise<void> {
  haptic(cue);
  return new Promise((resolve) => {
    let player: ReturnType<typeof createAudioPlayer> | null = null;
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      try {
        player?.remove();
      } catch {
        // already released
      }
      resolve();
    };
    const timer = setTimeout(finish, MAX_CUE_MS);
    try {
      player = createAudioPlayer(SOUNDS[cue], { keepAudioSessionActive: true });
      player.addListener('playbackStatusUpdate', (status) => {
        if (status.didJustFinish) finish();
      });
      player.play();
    } catch {
      finish();
    }
  });
}

export type CuePlayer = (cue: Cue) => Promise<void>;
