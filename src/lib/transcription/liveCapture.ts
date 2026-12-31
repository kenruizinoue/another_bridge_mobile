// Talk mode's mic with the words written while Ken talks (1.20.0), through
// Apple's recognizer on the phone. It also records the turn to a file, so a
// turn it couldn't write down goes to the normal transcription.
import { ExpoSpeechRecognitionModule } from 'expo-speech-recognition';
import { ensureApplePermission } from './appleTranscriber';
import { trace } from '../trace';
import { createLiveText } from './liveText';
import { checkWriting } from '../voice/engineStatus';
import { micNative } from '../../../modules/mic';
import { micHeld, micReady } from '../voice/behindApps';
import { getMusicMode, talkSession } from '../voice/music';

/** The mic has to be open within this long. */
export const START_WAIT_MS = 2500;
/** The last words are waited for this long after Ken stops. */
export const FINAL_WAIT_MS = 1000;
const CLOSE_WAIT_MS = 600;

export type LiveCapture = {
  /** Mic level in dBFS, undefined until the first reading. */
  level: () => number | undefined;
  /** The recording while it goes on, null before it starts or without one. */
  recording?: () => string | null;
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

let turns = 0;

export const startLive: StartLive = async (language, on, { overVoice = false } = {}) => {
  const music = await getMusicMode();
  const began = Date.now();
  // Talk mode's one mic, open for the whole talk (1.40.0). Without it, a
  // mic of its own for every turn.
  await micReady();
  const one = micHeld() ? micNative : null;
  const mic = (one ?? ExpoSpeechRecognitionModule) as typeof ExpoSpeechRecognitionModule;
  turns += 1;
  return new Promise((resolve, reject) => {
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
      trace('mic.closed', { overVoice, was, problem });
      clearTimeout(opening);
      subs.forEach((s) => s.remove());
      closed();
      if (was === 'opening') reject(new Error(problem || 'speech recognition did not start'));
      else if (was === 'open') on.onEnded(problem || 'ended');
    };
    const close = async (how: 'stop' | 'abort', waitMs: number) => {
      if (phase === 'open') {
        phase = 'closing';
        if (how === 'stop') mic.stop();
        else mic.abort();
      }
      let timer: ReturnType<typeof setTimeout> | undefined;
      await Promise.race([ended, new Promise<void>((r) => (timer = setTimeout(r, waitMs)))]);
      clearTimeout(timer);
      if (phase !== 'closed') {
        if (how === 'stop') mic.abort();
        finish();
      }
    };
    const capture: LiveCapture = {
      level: () => level,
      recording: () => uri,
      stop: async () => {
        await close('stop', FINAL_WAIT_MS);
        return { text: live.text(), uri };
      },
      abort: () => close('abort', CLOSE_WAIT_MS),
    };

    const opening = setTimeout(() => {
      problem = 'the microphone took too long to open';
      mic.abort();
      finish();
    }, START_WAIT_MS);

    subs.push(
      mic.addListener('start', () => {
        if (phase !== 'opening') return;
        phase = 'open';
        trace('mic.open', { overVoice, music, one: !!one, ms: Date.now() - began });
        clearTimeout(opening);
        resolve(capture);
      }),
      mic.addListener('audiostart', (e) => {
        uri = e?.uri ?? null;
      }),
      mic.addListener('volumechange', (e) => {
        level = dbFromVolume(e.value);
      }),
      mic.addListener('result', (e) => {
        if (phase === 'opening') return; // a late one from the turn before
        const said = live.push(e?.results?.[0]?.transcript ?? '', !!e?.isFinal);
        if (phase === 'open') on.onText(said);
      }),
      mic.addListener('error', (e) => {
        // The mic before this one, closing late. Taken for this one's own
        // error it shut Apple out for the whole talk (1.28.3).
        if (phase === 'opening' && e?.error === 'aborted') return;
        problem = e?.error ?? 'error';
        if (phase === 'opening') finish();
      }),
      mic.addListener('end', () => {
        if (phase !== 'opening') finish(); // else the turn before, closing late
      }),
    );

    try {
      if (one) one.start(language, !overVoice);
      else ExpoSpeechRecognitionModule.start({
        lang: language,
        interimResults: true,
        continuous: true,
        addsPunctuation: true,
        requiresOnDeviceRecognition: true,
        iosTaskHint: 'dictation',
        // The same session talk mode already set, so nothing switches.
        iosCategory: talkSession(music),
        volumeChangeEventOptions: { enabled: true, intervalMillis: 100 },
        // Headphones need no echo cancelling, and it would push the music down.
        ...(overVoice && music === 'off' && { iosVoiceProcessingEnabled: true }),
        // Two names, so recordings never pile up. With one, Parakeet could
        // take a new turn for the one before and keep its words (1.39.1).
        recordingOptions: overVoice ? undefined : {
          persist: true,
          outputFileName: `talk-live-${turns % 2}.wav`,
          outputSampleRate: 16000,
          outputEncoding: 'pcmFormatInt16',
        },
      });
    } catch (e) {
      problem = e instanceof Error ? e.message : String(e);
      finish();
    }
  });
};
