// On-device neural voice (Piper via sherpa-onnx), the "higher model" for
// speaking. Ported from another_interviewer's player: synthesis is
// decoupled from playback — a producer generates WAV segments as fast as
// it can while a consumer plays them in order, so generation stays ahead
// of speech and there are no mid-reply gaps once it starts.
import * as FileSystem from 'expo-file-system/legacy';
import TTSManager from 'react-native-sherpa-onnx-offline-tts';
import { expoFilePlayer } from './filePlayer';
import { getNeuralVoiceId } from './preference';
import { getVoicePaths, isVoiceReady } from './neural/neuralModel';
import type { PlayFile } from './remoteSpeaker';
import type { SpeakOptions, Speaker, SpeakResult } from './types';

type TtsEngineNative = {
  initialize(config: string): Promise<unknown>;
  deinitialize(): void;
  generateAndSave(text: string, path: string, format: string): Promise<string>;
};

export type NeuralSpeakerDeps = {
  tts?: TtsEngineNative;
  play?: PlayFile;
  isReady?: (voiceId: string) => Promise<boolean>;
  paths?: (voiceId: string) => { modelPath: string; tokensPath: string; dataDirPath: string };
  getVoiceId?: () => Promise<string>;
  ensureCacheDir?: () => Promise<string>;
};

const CACHE = `${FileSystem.cacheDirectory ?? ''}tts-seg/`;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const toUri = (p: string) => (p.startsWith('file://') ? p : `file://${p}`);
const toPath = (p: string) => p.replace(/^file:\/\//, '');

async function defaultEnsureCacheDir(): Promise<string> {
  const info = await FileSystem.getInfoAsync(CACHE);
  if (!info.exists) {
    await FileSystem.makeDirectoryAsync(CACHE, { intermediates: true });
  }
  return CACHE;
}

/** The engine cuts anything longer in the middle of a phrase. */
export const SEGMENT_MAX_WORDS = 15;
/** "Yes," alone is over before the next piece is ready. */
export const SEGMENT_MIN_WORDS = 4;

const count = (text: string) => text.split(/\s+/).filter(Boolean).length;

/** Pieces to make one by one: whole sentences where they fit, long ones cut
 *  at a comma, very short ones joined to the next. */
export function segmentize(text: string): string[] {
  const sentences = text.match(/[^.!?]+(?:[.!?]+(?=\s|$)|[.!?]+|$)/g) ?? [text];
  const parts: string[] = [];
  let sentence = '';
  for (const piece of sentences) {
    sentence += piece;
    // "3.5" and "app.json" have no space after the point: not an end.
    const next = text[text.indexOf(sentence) + sentence.length];
    if (next !== undefined && !/\s/.test(next)) continue;
    const whole = sentence.trim();
    sentence = '';
    if (!whole) continue;
    if (count(whole) <= SEGMENT_MAX_WORDS) parts.push(whole);
    else parts.push(...joined(whole.split(/(?<=[,;:])\s+/)));
  }
  if (sentence.trim()) parts.push(sentence.trim());
  return joined(parts, SEGMENT_MIN_WORDS);
}

/** Join neighbours up to the limit; with `below`, only pieces shorter than
 *  that are joined. */
function joined(parts: string[], below = Infinity): string[] {
  const out: string[] = [];
  for (const part of parts) {
    const last = out[out.length - 1];
    const small = last !== undefined && (count(last) < below || count(part) < below);
    if (small && count(last) + count(part) <= SEGMENT_MAX_WORDS) out[out.length - 1] = `${last} ${part}`;
    else out.push(part);
  }
  return out;
}

/** Speech runs at about this pace; the fast side, to be safe. */
const SPOKEN_MS_PER_CHAR = 58;
const SAFETY = 1.25;

/** Can it start now and never run out? `ready` pieces are made, the next one
 *  has been in the making for `elapsedMs`. */
export function canStart(lengths: number[], ready: number, makeMsPerChar: number, elapsedMs: number): boolean {
  if (ready === 0) return false;
  let made = -elapsedMs;
  let played = lengths.slice(0, ready).reduce((n, l) => n + l * SPOKEN_MS_PER_CHAR, 0);
  for (let i = ready; i < lengths.length; i += 1) {
    made += lengths[i] * makeMsPerChar * SAFETY;
    if (made > played) return false;
    played += lengths[i] * SPOKEN_MS_PER_CHAR;
  }
  return true;
}

export function createNeuralSpeaker(deps: NeuralSpeakerDeps = {}): Speaker {
  const tts = deps.tts ?? (TTSManager as TtsEngineNative);
  const play = deps.play ?? expoFilePlayer;
  const isReady = deps.isReady ?? isVoiceReady;
  const paths = deps.paths ?? getVoicePaths;
  const getVoiceId = deps.getVoiceId ?? getNeuralVoiceId;
  const ensureCacheDir = deps.ensureCacheDir ?? defaultEnsureCacheDir;

  let initedVoiceId: string | null = null;
  let stopFlag = false;
  let runSeq = 0;
  let currentStop: (() => void) | null = null;

  // (Re)initialize the engine when nothing is loaded or the voice changed.
  const ensureEngine = async (voiceId: string): Promise<void> => {
    if (initedVoiceId === voiceId) return;
    if (initedVoiceId !== null) {
      try {
        tts.deinitialize();
      } catch {
        // nothing to tear down
      }
    }
    await tts.initialize(JSON.stringify(paths(voiceId)));
    initedVoiceId = voiceId;
  };

  return {
    /** Load the voice model ahead of the first reply (entering
     *  conversation mode) so the first speak skips the init cost. */
    async prewarm(): Promise<void> {
      try {
        const voiceId = await getVoiceId();
        if (!(await isReady(voiceId))) return;
        await ensureEngine(voiceId);
      } catch {
        initedVoiceId = null; // a failed warmup must not poison speak()
      }
    },

    async speak(text: string, options?: SpeakOptions): Promise<SpeakResult> {
      if (!text.trim()) return 'done';
      const voiceId = await getVoiceId();
      // Not downloaded yet → error so the router falls back to the
      // device voice instead of leaving the conversation silent.
      if (!(await isReady(voiceId))) return 'error';

      stopFlag = false;
      const runId = ++runSeq;
      try {
        await ensureEngine(voiceId);
        const cache = await ensureCacheDir();

        const segs = segmentize(text);
        const ready: (string | undefined)[] = new Array(segs.length);
        const lengths = segs.map((x) => x.length);
        let genError = false;
        let made = 0; // pieces ready, and what they took
        let madeChars = 0;
        let madeMs = 0;
        let makingSince = Date.now();

        // Producer: synthesize every segment to its own WAV, running
        // ahead of playback (generateAndSave runs off-thread natively).
        const producer = (async () => {
          for (let i = 0; i < segs.length; i += 1) {
            if (stopFlag) return;
            makingSince = Date.now();
            try {
              const path = await tts.generateAndSave(
                segs[i],
                `${toPath(cache)}r${runId}-${i}.wav`,
                'wav',
              );
              madeMs += Date.now() - makingSince;
              madeChars += lengths[i];
              made = i + 1;
              makingSince = Date.now();
              ready[i] = toUri(path);
            } catch {
              genError = true;
              return;
            }
          }
        })();

        // Once it talks it must not stop halfway, so it starts when what is
        // left will be made in time.
        while (
          !stopFlag &&
          !genError &&
          !canStart(lengths, made, madeMs / Math.max(1, madeChars), Date.now() - makingSince)
        ) {
          await sleep(40);
        }

        // Consumer: play buffered segments in order.
        let started = false;
        const total = segs.reduce((n, s) => n + s.length, 0);
        let before = 0; // letters in the segments already played
        for (let i = 0; i < segs.length; i += 1) {
          while (!stopFlag && ready[i] === undefined && !genError) {
            await sleep(80);
          }
          if (stopFlag) break;
          const uri = ready[i];
          if (uri === undefined) break;
          started = true;
          const finished = await new Promise<SpeakResult>((resolve) => {
            const handle = play(uri, resolve, (fraction) =>
              options?.onWord?.(Math.floor(((before + fraction * segs[i].length) / total) * text.length)),
            );
            currentStop = () => handle.stop();
          });
          currentStop = null;
          before += segs[i].length;
          if (finished === 'stopped' || stopFlag) {
            await producer.catch(() => {});
            return 'stopped';
          }
        }
        await producer.catch(() => {});

        if (stopFlag) return 'stopped';
        // Nothing spoken at all → let the router fall back; a partial
        // read still counts as done (falling back would repeat it).
        return started ? 'done' : 'error';
      } catch {
        initedVoiceId = null;
        return 'error';
      }
    },

    stop(): void {
      stopFlag = true;
      currentStop?.();
    },
  };
}
