import {
  AudioQuality,
  IOSOutputFormat,
  RecordingPresets,
  setAudioModeAsync,
  type RecordingOptions,
} from 'expo-audio';
import { ExpoSpeechRecognitionModule } from 'expo-speech-recognition';
import { micHeld } from '../voice/behindApps';
import { getMusicMode, talkSession } from '../voice/music';

/**
 * 16 kHz mono WAV recording options. WAV is required so the on-device
 * Whisper engine can transcribe the file directly, and it also works for
 * Apple Speech and the cloud engine. iOS records linear PCM WAV; other
 * platforms fall back to the high-quality preset.
 */
export const WAV_16K_MONO: RecordingOptions = {
  ...RecordingPresets.HIGH_QUALITY,
  extension: '.wav',
  sampleRate: 16_000,
  numberOfChannels: 1,
  bitRate: 256_000,
  ios: {
    ...RecordingPresets.HIGH_QUALITY.ios,
    extension: '.wav',
    outputFormat: IOSOutputFormat.LINEARPCM,
    audioQuality: AudioQuality.HIGH,
    sampleRate: 16_000,
    linearPCMBitDepth: 16,
    linearPCMIsBigEndian: false,
    linearPCMIsFloat: false,
  },
};

/**
 * Same capture with microphone metering enabled, for conversation mode:
 * the silence detector reads the level to find the end of a spoken turn.
 */
export const WAV_16K_MONO_METERED: RecordingOptions = {
  ...WAV_16K_MONO,
  isMeteringEnabled: true,
};

/** Apply the recording audio session before starting a capture. */
export async function configureRecordingAudioSession(): Promise<void> {
  await setAudioModeAsync({
    allowsRecording: true,
    playsInSilentMode: true,
    interruptionMode: 'doNotMix',
    shouldRouteThroughEarpiece: false,
  });
}

/**
 * Talk mode (ticket 38): like the recording session, but it keeps going
 * when the screen locks, so a reply still plays and the mic still opens
 * with the phone in a pocket.
 */
export function configureTalkAudioSession(): Promise<void> {
  // One at a time: talk mode's start and its mic both ask for it.
  const next = settingUp.then(setUpTalk);
  settingUp = next.catch(() => {});
  return next;
}
let settingUp: Promise<void> = Promise.resolve();

async function setUpTalk(): Promise<void> {
  if (micHeld()) return; // already set up, and iOS refuses changes there
  const music = await getMusicMode();
  const session = talkSession(music);
  if (music !== 'off') {
    // Setting it again would make Bluetooth and the music stutter.
    const now = ExpoSpeechRecognitionModule.getAudioSessionCategoryAndOptionsIOS();
    if (
      now.category === session.category &&
      now.categoryOptions.length === session.categoryOptions.length &&
      session.categoryOptions.every((o) => now.categoryOptions.includes(o))
    ) {
      return;
    }
  }
  await setAudioModeAsync({
    allowsRecording: true,
    playsInSilentMode: true,
    interruptionMode: music === 'off' ? 'doNotMix' : 'duckOthers',
    shouldRouteThroughEarpiece: false,
    shouldPlayInBackground: true,
    allowsBackgroundRecording: true,
  });
  // expo-audio always takes the Bluetooth mic, so the exact one comes last.
  if (music !== 'off') ExpoSpeechRecognitionModule.setCategoryIOS(session);
}
