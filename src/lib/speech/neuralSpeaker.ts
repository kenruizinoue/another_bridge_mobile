// On-device neural voice (Piper via sherpa-onnx), the "higher model" for
// speaking. Ported from another_interviewer's player: synthesis is
// decoupled from playback — a producer generates WAV segments as fast as
// it can while a consumer plays them in order, so generation stays ahead
// of speech and there are no mid-reply gaps once it starts.
import * as FileSystem from 'expo-file-system/legacy';
import TTSManager from 'react-native-sherpa-onnx-offline-tts';
import { expoFilePlayer } from './filePlayer';
import { trace } from '../trace';
import { fileOpenerStore, openerOf, OPENERS, type OpenerStore } from './openers';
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
  openers?: OpenerStore;
};

const CACHE = `${FileSystem.cacheDirectory ?? ''}tts-seg/`;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const toUri = (p: string) => (p.startsWith('file://') ? p : `file://${p}`);
const toPath = (p: string) => p.replace(/^file:\/\//, '');

let cacheThere = false;
async function defaultEnsureCacheDir(): Promise<string> {
  if (cacheThere) return CACHE;
  const info = await FileSystem.getInfoAsync(CACHE);
  if (!info.exists) {
    await FileSystem.makeDirectoryAsync(CACHE, { intermediates: true });
  }
  cacheThere = true;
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
  const opener = openerOf(text);
  if (opener) {
    const rest = text.trimStart().slice(opener.length).trim();
    return rest ? [opener, ...segmentize(rest)] : [opener];
  }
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
  return quickStart(joined(parts, SEGMENT_MIN_WORDS));
}

/** The voice starts when the first piece is made and the next ones will keep
 *  up, so long pieces near the start are cut at their first good comma. A 94
 *  letter second piece held the first one back for 2 s (1.36.1). */
const QUICK_PIECES = 3;
const LATER_WORDS = 10; // each cut is a small pause, so not in short ones
function quickStart(parts: string[]): string[] {
  const out: string[] = [];
  parts.forEach((part, i) => out.push(...(i < QUICK_PIECES ? cutAtComma(part, i ? LATER_WORDS : 2 * SEGMENT_MIN_WORDS) : [part])));
  return out;
}

function cutAtComma(part: string, from: number): string[] {
  if (count(part) < from) return [part];
  for (const comma of part.matchAll(/[,;:]\s+/g)) {
    const at = comma.index + comma[0].length;
    const head = part.slice(0, at).trim();
    const tail = part.slice(at).trim();
    if (count(tail) < SEGMENT_MIN_WORDS) break;
    if (count(head) >= SEGMENT_MIN_WORDS) return [head, tail];
  }
  return [part];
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
const RATE_CHARS = 40;
const AHEAD_MAX = 6;
/** People pause here too, so a gap this long after a sentence is no gap. */
const SENTENCE_PAUSE_MS = 500;
/** A text prepared while nothing plays yet waits: the one before it is about
 *  to be asked for and goes first. */
const AHEAD_WAIT_MS = 250;

/** Can it start now and never run out? `ready` pieces are made, the next one
 *  has been in the making for `elapsedMs`. */
export function canStart(lengths: number[], ready: number, makeMsPerChar: number, elapsedMs: number, pauseMs = 0): boolean {
  if (ready === 0) return false;
  let made = -elapsedMs;
  let played = lengths.slice(0, ready).reduce((n, l) => n + l * SPOKEN_MS_PER_CHAR, pauseMs);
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
  const store = deps.openers ?? fileOpenerStore;

  let initedVoiceId: string | null = null;
  let usualMs: number | null = null; // per letter, from the reply before
  let stopFlag = false;
  let runSeq = 0;
  let currentStop: (() => void) | null = null;

  // (Re)initialize the engine when nothing is loaded or the voice changed.
  const ensureEngine = async (voiceId: string): Promise<void> => {
    if (initedVoiceId === voiceId) return;
    if (initedVoiceId !== null) {
      await making; // never under a piece in the making
      try {
        tts.deinitialize();
      } catch {
        // nothing to tear down
      }
    }
    await tts.initialize(JSON.stringify(paths(voiceId)));
    initedVoiceId = voiceId;
    usualMs = null;
  };

  /** The pieces of one text. */
  type Job = {
    segs: string[];
    lengths: number[];
    ready: (string | undefined)[];
    run: number;
    voiceId: string;
    cache: string;
    made: number;
    chars: number; // letters that were really made, and the time they took
    ms: number;
    since: number; // when the piece in the making was begun, 0 = none
    failed: boolean;
    stopped: boolean;
  };
  let current: Job | null = null;
  const ahead = new Map<string, Promise<Job | null>>();
  let waiting: Job[] = []; // the ones ahead, in order
  let stops = 0;
  let kept = new Map<string, string>(); // openers with a ready sound
  let keptFor: string | null = null;
  let making: Promise<void> = Promise.resolve();
  let pumping = false;

  const newJob = (text: string, voiceId: string, cache: string): Job => {
    const segs = segmentize(text);
    const job: Job = {
      segs, lengths: segs.map((x) => x.length), ready: new Array(segs.length), run: (runSeq += 1), voiceId, cache,
      made: 0, chars: 0, ms: 0, since: 0, failed: false, stopped: false,
    };
    const sound = keptFor === voiceId ? kept.get(segs[0]) : undefined;
    if (sound) {
      job.ready[0] = sound;
      job.made = 1;
    }
    return job;
  };
  const open = (job: Job | null): job is Job => !!job && !job.stopped && !job.failed && job.made < job.segs.length;

  /** The engine makes one piece at a time: first what is being said, then
   *  what comes next. In a plain line, a text prepared a moment too early
   *  held the first words back for 7 s (December 30, 2026). */
  const pump = async () => {
    if (pumping) return;
    pumping = true;
    try {
      for (;;) {
        await making; // an opener, maybe
        waiting = waiting.filter(open);
        const job = open(current) ? current : waiting[0];
        if (!job) return;
        const i = job.made;
        job.since = Date.now();
        const piece = (async () => {
          try {
            const path = await tts.generateAndSave(job.segs[i], `${toPath(job.cache)}r${job.run}-${i}.wav`, 'wav');
            const ms = Date.now() - job.since;
            trace('speech.made', { piece: i, of: job.segs.length, ms, text: job.segs[i], voice: job.voiceId });
            job.ms += ms;
            job.chars += job.lengths[i];
            job.ready[i] = toUri(path);
            job.made = i + 1;
          } catch {
            job.failed = true;
          }
          job.since = 0;
        })();
        making = piece;
        await piece;
      }
    } finally {
      pumping = false;
    }
  };

  /** Make the missing opener sounds, once per voice, while nothing else
   *  needs the engine. */
  const makeOpeners = async (voiceId: string) => {
    if (keptFor !== voiceId) {
      kept = await store.load(voiceId);
      keptFor = voiceId;
    }
    const cache = await ensureCacheDir();
    for (const opener of OPENERS) {
      if (kept.has(opener)) continue;
      while (pumping || current) await sleep(500);
      if (initedVoiceId !== voiceId || keptFor !== voiceId) return;
      const file = `${toPath(cache)}opener.wav`;
      const piece = tts.generateAndSave(opener, file, 'wav');
      making = piece.then(() => {}, () => {});
      const path = await piece;
      const place = await store.keep(voiceId, opener, toUri(path));
      if (keptFor === voiceId) kept.set(opener, place);
    }
  };
  let openersRun: Promise<void> | null = null;

  return {
    /** Load the voice model ahead of the first reply (entering
     *  conversation mode) so the first speak skips the init cost. */
    async prewarm(): Promise<void> {
      try {
        const voiceId = await getVoiceId();
        if (!(await isReady(voiceId))) return;
        await ensureEngine(voiceId);
        openersRun ??= makeOpeners(voiceId)
          .catch((e: unknown) => trace('speech.openers-failed', { error: String(e) }))
          .finally(() => (openersRun = null));
      } catch {
        initedVoiceId = null; // a failed warmup must not poison speak()
      }
    },

    /** Make this one while another is still playing (1.37.0). */
    prepare(text: string): void {
      if (!text.trim() || ahead.has(text) || ahead.size >= AHEAD_MAX) return;
      const before = stops;
      ahead.set(
        text,
        (async () => {
          try {
            const voiceId = await getVoiceId();
            // Only with the engine that is loaded: another voice would take
            // it away from what is playing.
            if (voiceId !== initedVoiceId) return null;
            const cache = await ensureCacheDir();
            if (before !== stops) return null;
            const job = newJob(text, voiceId, cache);
            waiting.push(job);
            if (current) void pump();
            else setTimeout(() => void pump(), AHEAD_WAIT_MS);
            return job;
          } catch {
            return null;
          }
        })(),
      );
    },

    async speak(text: string, options?: SpeakOptions): Promise<SpeakResult> {
      if (!text.trim()) return 'done';
      const asked = Date.now();
      const voiceId = await getVoiceId();
      // Not downloaded yet → error so the router falls back to the
      // device voice instead of leaving the conversation silent.
      // A loaded one needs no look at its files, which took 0.1 s each time.
      if (voiceId !== initedVoiceId && !(await isReady(voiceId))) return 'error';

      stopFlag = false;
      let mine: Job | null = null;
      try {
        const prepared = ahead.get(text);
        ahead.delete(text);
        const early = prepared && voiceId === initedVoiceId ? await prepared : null;
        await ensureEngine(voiceId);
        const cache = await ensureCacheDir();
        const usable = early && !early.failed && !early.stopped ? early : null;
        const job = usable ?? newJob(text, voiceId, cache);
        current = mine = job;
        if (stopFlag) job.stopped = true;
        void pump();
        const { segs, ready, lengths } = job;

        // Once it talks it must not stop halfway, so it starts when what is
        // left will be made in time.
        while (
          !stopFlag &&
          !job.failed &&
          // A very short piece alone says too little about the speed.
          !canStart(
            lengths,
            job.made,
            job.chars < RATE_CHARS && usualMs !== null ? usualMs : job.ms / Math.max(1, job.chars),
            job.since ? Date.now() - job.since : 0,
            /[.!?]["')]*$/.test(segs[job.made - 1] ?? '') ? SENTENCE_PAUSE_MS : 0,
          )
        ) {
          await sleep(20);
        }

        // Consumer: play buffered segments in order.
        let started = false;
        const total = segs.reduce((n, s) => n + s.length, 0);
        let before = 0; // letters in the segments already played
        for (let i = 0; i < segs.length; i += 1) {
          while (!stopFlag && ready[i] === undefined && !job.failed) {
            await sleep(40);
          }
          if (stopFlag) break;
          const uri = ready[i];
          if (uri === undefined) break;
          if (!started) options?.onStart?.();
          if (!started) trace('speech.sound', { ms: Date.now() - asked, ahead: !!usable, text });
          started = true;
          const finished = await new Promise<SpeakResult>((resolve) => {
            const handle = play(uri, resolve, (fraction) =>
              options?.onWord?.(Math.floor(((before + fraction * segs[i].length) / total) * text.length)),
            );
            currentStop = () => handle.stop();
          });
          currentStop = null;
          before += segs[i].length;
          if (finished === 'stopped' || stopFlag) return 'stopped';
        }
        if (job.chars >= RATE_CHARS) usualMs = job.ms / job.chars;

        if (stopFlag) return 'stopped';
        // Nothing spoken at all → let the router fall back; a partial
        // read still counts as done (falling back would repeat it).
        return started ? 'done' : 'error';
      } catch {
        initedVoiceId = null;
        return 'error';
      } finally {
        if (current === mine) current = null;
        void pump(); // what comes next goes on
      }
    },

    stop(): void {
      stopFlag = true;
      stops += 1;
      if (current) current.stopped = true;
      for (const next of ahead.values()) void next.then((job) => job && (job.stopped = true));
      ahead.clear();
      waiting = [];
      currentStop?.();
    },
  };
}
