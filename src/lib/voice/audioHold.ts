// Keeps the phone's audio on for as long as talk mode runs. expo-audio
// switches the audio session off 100 ms after any player ends, which hit
// the mic while it was opening ("Could not start listening."), or silenced
// it right after. Outside talk mode the default stays, so music resumes
// after a voice preview.
import { setIsAudioActiveAsync } from 'expo-audio';
import { configureTalkAudioSession } from '../transcription/recording';
import { armMic, getBehindApps } from './behindApps';
import { getMusicMode } from './music';

let held = false;

export const audioHeld = () => held;

export async function holdAudio(on: boolean): Promise<void> {
  held = on;
  if (on) {
    // Before the audio goes on, or iOS stops the music.
    if ((await getMusicMode()) !== 'off') await configureTalkAudioSession().catch(() => {});
    await setIsAudioActiveAsync(true).catch(() => {}); // the mic's own start reports a problem
    if ((await getBehindApps()) && held) {
      await configureTalkAudioSession().catch(() => {});
      if (held) await armMic(true);
    }
    return;
  }
  await armMic(false);
  // Let the recorder and the voice stop first; still recording = refused.
  await new Promise((r) => setTimeout(r, 400));
  if (!held) await setIsAudioActiveAsync(false).catch(() => {});
}
