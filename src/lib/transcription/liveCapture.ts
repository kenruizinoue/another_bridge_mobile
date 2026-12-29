// Talk mode's mic with the words written while Ken talks (1.20.0), through
// Apple's recognizer on the phone. It also records the turn to a file, so a
// turn it couldn't write down goes to the normal transcription.
import {
  AVAudioSessionCategory,
  AVAudioSessionCategoryOptions,
  AVAudioSessionMode,
  ExpoSpeechRecognitionModule,
} from 'expo-speech-recognition';
import { ensureApplePermission } from './appleTranscriber';
import { createLiveText } from './liveText';
import { checkWriting } from '../voice/engineStatus';

/** The mic has to be open within this long. */
export const START_WAIT_MS = 2500;
/** The last words are waited for this long after Ken stops. */
export const FINAL_WAIT_MS = 1000;
const CLOSE_WAIT_MS = 600;

export type LiveCapture = {
  /** Mic level in dBFS, undefined until the first reading. */
  level: () => number | undefined;
  /** End the turn: the words, and the recording for when there are none. */
  stop: () => Promise<{ text: string; uri: string | null }>;
  abort: () => Promise<void>;
};
export type LiveHandlers = {
  onText: (text: string) => void;
  /** It ended by itself (a call, no speech, an error). */
  onEnded: (reason: string) => void;
};
/** overVoice: the phone may be talking, so Apple's echo cancelling takes its
 *  voice out. Nothing is recorded: this mic can be open for a long time. */
export type LiveOptions = { overVoice?: boolean };
export type StartLive = (language: string, on: LiveHandlers, options?: LiveOptions) => Promise<LiveCapture>;

/** Whenever the words stay on the phone. With Whisper or OpenAI chosen they
 *  are a preview, and that engine writes the final text (1.26.0). */
export async function liveAvailable(): Promise<boolean> {
  try {
    if (!ExpoSpeechRecognitionModule.supportsOnDeviceRecognition()) return false;
    return await ensureApplePermission();
  } catch {
    return false;
  }
}

/** Are the live words what gets sent? Also when the chosen engine can't run:
 *  Apple would only write the same again. */
export const liveIsFinal = async () => (await checkWriting()).name === 'Apple';

/** The library sends -2..10 for -60..0 dBFS. */
export const dbFromVolume = (value: number) => (value + 2) * 5 - 60;

export const startLive: StartLive = (language, on, { overVoice = false } = {}) =>
  new Promise((resolve, reject) => {
    const live = createLiveText();
    let level: number | undefined;
    let uri: string | null = null;
    let phase: 'opening' | 'open' | 'closing' | 'closed' = 'opening';
    let problem = '';
    let closed: () => void = () => {};
    const ended = new Promise<void>((r) => (closed = r));
    const subs: { remove: () => void }[] = [];

    const finish = () => {
      const was = phase;
      if (was === 'closed') return;
      phase = 'closed';
      clearTimeout(opening);
      subs.forEach((s) => s.remove());
      closed();
      if (was === 'opening') reject(new Error(problem || 'speech recognition did not start'));
      else if (was === 'open') on.onEnded(problem || 'ended');
    };
    const close = async (how: 'stop' | 'abort', waitMs: number) => {
      if (phase === 'open') {
        phase = 'closing';
        if (how === 'stop') ExpoSpeechRecognitionModule.stop();
        else ExpoSpeechRecognitionModule.abort();
      }
      let timer: ReturnType<typeof setTimeout> | undefined;
      await Promise.race([ended, new Promise<void>((r) => (timer = setTimeout(r, waitMs)))]);
      clearTimeout(timer);
      if (phase !== 'closed') {
        if (how === 'stop') ExpoSpeechRecognitionModule.abort();
        finish();
      }
    };
    const capture: LiveCapture = {
      level: () => level,
      stop: async () => {
        await close('stop', FINAL_WAIT_MS);
        return { text: live.text(), uri };
      },
      abort: () => close('abort', CLOSE_WAIT_MS),
    };

    const opening = setTimeout(() => {
      problem = 'the microphone took too long to open';
      ExpoSpeechRecognitionModule.abort();
      finish();
    }, START_WAIT_MS);

    subs.push(
      ExpoSpeechRecognitionModule.addListener('start', () => {
        if (phase !== 'opening') return;
        phase = 'open';
        clearTimeout(opening);
        resolve(capture);
      }),
      ExpoSpeechRecognitionModule.addListener('audiostart', (e) => {
        uri = e?.uri ?? null;
      }),
      ExpoSpeechRecognitionModule.addListener('volumechange', (e) => {
        level = dbFromVolume(e.value);
      }),
      ExpoSpeechRecognitionModule.addListener('result', (e) => {
        if (phase === 'opening') return; // a late one from the turn before
        const said = live.push(e?.results?.[0]?.transcript ?? '', !!e?.isFinal);
        if (phase === 'open') on.onText(said);
      }),
      ExpoSpeechRecognitionModule.addListener('error', (e) => {
        // The mic before this one, closing late. Taken for this one's own
        // error it shut Apple out for the whole talk (1.28.3).
        if (phase === 'opening' && e?.error === 'aborted') return;
        problem = e?.error ?? 'error';
        if (phase === 'opening') finish();
      }),
      ExpoSpeechRecognitionModule.addListener('end', () => {
        if (phase !== 'opening') finish(); // else the turn before, closing late
      }),
    );

    try {
      ExpoSpeechRecognitionModule.start({
        lang: language,
        interimResults: true,
        continuous: true,
        addsPunctuation: true,
        requiresOnDeviceRecognition: true,
        iosTaskHint: 'dictation',
        // The same session talk mode already set, so nothing switches.
        iosCategory: {
          category: AVAudioSessionCategory.playAndRecord,
          categoryOptions: [
            AVAudioSessionCategoryOptions.defaultToSpeaker,
            AVAudioSessionCategoryOptions.allowBluetooth,
          ],
          mode: AVAudioSessionMode.default,
        },
        volumeChangeEventOptions: { enabled: true, intervalMillis: 100 },
        ...(overVoice && { iosVoiceProcessingEnabled: true }),
        // One name, so recordings never pile up.
        recordingOptions: overVoice ? undefined : {
          persist: true,
          outputFileName: 'talk-live.wav',
          outputSampleRate: 16000,
          outputEncoding: 'pcmFormatInt16',
        },
      });
    } catch (e) {
      problem = e instanceof Error ? e.message : String(e);
      finish();
    }
  });
