import { AudioModule, useAudioRecorder } from 'expo-audio';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { speechRouter } from '../lib/speech/router';
import type { Speaker } from '../lib/speech/types';
import { getVoiceLanguage } from '../lib/transcription/preference';
import { liveAvailable, liveIsFinal, startLive, type LiveCapture, type StartLive } from '../lib/transcription/liveCapture';
import { configureTalkAudioSession, WAV_16K_MONO_METERED } from '../lib/transcription/recording';
import { transcriptionRouter } from '../lib/transcription/router';
import type { TranscribeOptions } from '../lib/transcription/types';
import {
  createConversationMachine,
  type ConversationEffect,
  type ConversationState,
  type SendHow,
} from '../lib/voice/conversationMachine';
import { holdAudio } from '../lib/voice/audioHold';
import { reportLiveWrote } from '../lib/voice/engineStatus';
import { playCue, type CuePlayer } from '../lib/voice/cues';
import { DEFAULT_PACE, draftAfter, getPace, type Pace, waitFor } from '../lib/voice/pace';
import { soundsFinished } from '../lib/voice/finished';
import { isJustStop, ownWordsStart, wordsFrom } from '../lib/voice/overVoice';
import { behindApps, type BehindApps } from '../lib/voice/behindApps';
import { getBargeInEnabled, markOpening } from '../lib/voice/preference';
import { createSilenceDetector } from '../lib/voice/silenceDetector';
import { isHum } from '../lib/transcription/noise';
import { trace, traced } from '../lib/trace';
import { createStreamReader } from '../lib/voice/streamReader';

/** How long the transcript stays cancellable before it auto-sends. */
export const CONFIRM_WINDOW_MS = 2000;
/** Metering poll cadence while listening. */
export const METER_INTERVAL_MS = 150;
/** A faint tick this often while Claude works, so silence never means "lost". */
export const WORKING_CUE_MS = 12_000;

/** The room is measured this long after the mic opens (ticket 38). */
export const CALIBRATE_MS = 450;

/** The recorder without live words goes by loudness alone: this much silence
 *  ends his turn. With words, Settings says how long (lib/voice/pace). */
export const END_SILENCE_MS = 2500;
/** The longest turn. Dictation stops at 3 minutes; here he may explain. */
export const TURN_MAX_MS = 10 * 60_000;

/** The early text gets this long after his turn ends; it takes about 0.2 s
 *  once the engine is loaded. Then the live words go out. */
export const EARLY_WAIT_MS = 1000;

/** With the live words at hand, the chosen engine gets this long to write
 *  the final text (Whisper can be slow); then the live words go out. */
export const FINAL_TEXT_MS = 8000;

/** The live mic reports peaks, which run higher than the recorder's average. */
const LIVE_SPEECH_DB = -30;
/** Ending by itself sooner than this means it doesn't work here right now. */
const LIVE_BROKEN_MS = 2000;
/** Bad starts in a row before the recorder takes the talk. */
const LIVE_TRIES = 2;

/** The mic that waits for an interruption is opened again when it ends by
 *  itself, but not over and over when it doesn't work here. */
const WATCH_AGAIN_MS = 800;
const WATCH_TRIES = 3;
/** What the phone said lately, to know its own voice. */
const ALOUD_KEPT = 1200;
/** The mic's words for a sound come up to this much later. */
const ECHO_LATE_MS = 3000;
/** The voice may be this many letters past the word it last named. */
const ECHO_LEAD = 25;
/** The last words of the phone are still being written down for this long:
 *  its "I'm on it" came back as "I'm almost" and was sent (1.39.0). */
const JUST_TALKED_MS = 2500;
/** Nothing new for this long: what was not his before stays not his. */
const SCRAP_MS = 1200;
/** While the phone talks, his words have to stay for this long. Apple's first
 *  guess at the phone's "what the mic" was "one of my", corrected 0.1 s later,
 *  and its own sentence went out as his (1.40.0). */
const SURE_MS = 400;
/** The same, when the mic takes the phone's voice out. */
const SURE_CLEAN_MS = 200;
/** The voice ended just as he began: this long for his next word. */
const SETTLE_MS = 700;
/** Behind another app with no word from him for this long, talk mode ends:
 *  a mic he forgot about must not stay open. */
export const BEHIND_MAX_MS = 30 * 60_000;

const KEEP_AWAKE_TAG = 'talk-mode';

/** Waits before the mic is tried again: another app, a call that just
 *  ended or a Bluetooth switch can hold it for a moment. */
export const MIC_RETRY_MS = [300, 900];

/** The reason in a native error, without expo's wrapping. */
export function micProblem(e: unknown): string {
  const text = e instanceof Error ? e.message : String(e);
  return (text.split(/Caused by:/i).pop() ?? text).replace(/\s+/g, ' ').trim().slice(0, 160);
}

/** Microphone level (dBFS) as 0..1 for the listening meter. */
export function levelFromDb(db: number | undefined): number {
  if (db === undefined) return 0;
  return Math.max(0, Math.min(1, (db + 60) / 45));
}

export type VoiceConversationDeps = {
  transcribe?: (uri: string, options?: TranscribeOptions) => Promise<{ text: string | null }>;
  /** The words so far in a recording that still goes on. */
  draft?: (uri: string) => Promise<string | null>;
  /** Load the engine that writes his words. */
  warm?: () => Promise<void>;
  speaker?: Speaker;
  createDetector?: typeof createSilenceDetector;
  confirmWindowMs?: number;
  meterIntervalMs?: number;
  workingCueMs?: number;
  /** Whether talking interrupts Claude while it works or speaks. */
  getBargeIn?: () => Promise<boolean>;
  /** Sounds and taps for each step (ticket 38). */
  cue?: CuePlayer;
  /** Keeps the screen on while talk mode runs, so iOS never suspends it. */
  keepAwake?: { on: () => Promise<void>; off: () => void };
  /** Keeps the phone's audio on between sounds (lib/voice/audioHold). */
  hold?: (on: boolean) => Promise<void>;
  /** Listening goes on behind another app (1.39.0). */
  behind?: BehindApps;
  /** The mic that writes the words down while Ken talks (1.20.0). */
  live?: {
    available: () => Promise<boolean>;
    start: StartLive;
    isFinal?: () => Promise<boolean>;
    /** Its words were sent as they are. */
    wrote?: () => void;
  };
};

const realLive: NonNullable<VoiceConversationDeps['live']> = {
  available: liveAvailable,
  isFinal: liveIsFinal,
  wrote: reportLiveWrote,
  start: (language, on, options) =>
    options?.overVoice ? markOpening(() => startLive(language, on, options)) : startLive(language, on, options),
};

const realKeepAwake = {
  on: () => activateKeepAwakeAsync(KEEP_AWAKE_TAG),
  off: () => {
    void deactivateKeepAwake(KEEP_AWAKE_TAG).catch(() => {});
  },
};

/**
 * Hands-free talk mode: listen, cut on silence, transcribe, auto-send after
 * a short cancel window, then speak the reply's spoken part and reopen the
 * mic. All decisions live in the pure machine (lib/voice/conversationMachine);
 * this hook performs its effects. The screen supplies `onSend` (sending
 * stays in useChatSession), feeds the live stream to `readStream`, and calls
 * `notifyReply` when the reply is done, or `fail` when the send failed.
 */
export default function useVoiceConversation(
  {
    onSend,
    onStopWork = () => {},
    onError,
  }: {
    /** `extra`: added to what Claude is working on; `instead`: Claude has to
     *  stop that first. */
    onSend: (text: string, how: SendHow) => void;
    /** Claude has to stop what it is doing. */
    onStopWork?: () => void;
    onError: (message: string) => void;
  },
  deps: VoiceConversationDeps = {},
) {
  const transcribe = deps.transcribe ?? ((uri, o) => transcriptionRouter.transcribe(uri, o));
  const draft = deps.draft ?? ((uri: string) => transcriptionRouter.draft(uri));
  const warm = deps.warm ?? (() => transcriptionRouter.warm());
  const speaker = deps.speaker ?? speechRouter;
  const confirmWindowMs = deps.confirmWindowMs ?? CONFIRM_WINDOW_MS;
  const meterIntervalMs = deps.meterIntervalMs ?? METER_INTERVAL_MS;
  const workingCueMs = deps.workingCueMs ?? WORKING_CUE_MS;
  const getBargeIn = deps.getBargeIn ?? getBargeInEnabled;
  const cue = deps.cue ?? playCue;
  const keepAwake = deps.keepAwake ?? realKeepAwake;
  const hold = deps.hold ?? holdAudio;
  const live = deps.live ?? realLive;
  const behind = deps.behind ?? behindApps;

  const recorder = useAudioRecorder(WAV_16K_MONO_METERED);
  const machineRef = useRef<ReturnType<typeof createConversationMachine> | null>(null);
  if (machineRef.current === null) machineRef.current = createConversationMachine();
  const machine = machineRef.current;

  // Real detector listens to the room for the first moment of each
  // capture, so a noisy car or cafe doesn't count as talking.
  const detectorRef = useRef(
    deps.createDetector ? deps.createDetector()
      : createSilenceDetector({ calibrateMs: CALIBRATE_MS, silenceWindowMs: END_SILENCE_MS }),
  );
  const liveDetectorRef = useRef(
    deps.createDetector
      ? detectorRef.current
      : createSilenceDetector({
          calibrateMs: CALIBRATE_MS,
          silenceWindowMs: END_SILENCE_MS,
          speechThresholdDb: LIVE_SPEECH_DB,
        }),
  );
  const liveRef = useRef<LiveCapture | null>(null);
  const liveClosing = useRef<Promise<unknown>>(Promise.resolve());
  const liveOff = useRef(false); // it failed; the recorder does this talk
  // One bad start says little: the mic before it may have closed late. Two
  // in a row and the recorder takes the rest of the talk (1.28.3).
  const liveFails = useRef(0);
  const liveFailed = () => {
    liveFails.current += 1;
    if (liveFails.current >= LIVE_TRIES) liveOff.current = true;
  };
  // The mic that waits for an interruption while Claude works or speaks.
  const watchRef = useRef<LiveCapture | null>(null);
  const watchRun = useRef(0);
  const watchOpening = useRef<Promise<unknown>>(Promise.resolve());
  const watchFails = useRef(0);
  const [watching, setWatching] = useState(false);
  // Its capture heard more than Ken: his words start here.
  const ownFrom = useRef(0);
  /** The engine is still loading: 23 s after an install (1.35.1). */
  const loading = useRef(false);
  const pace = useRef<Pace>(DEFAULT_PACE);
  /** The text written in his pause, and the live words it was made after. */
  const early = useRef<{ words: string; text: Promise<string | null>; finished: boolean } | null>(null);
  const lastWordAt = useRef(0);
  const firstWordAt = useRef(0);
  const lastWords = useRef('');
  // What the phone said, and until when (1.38.0): only sound that was really
  // played while the mic was open can be its echo. Ken's "Mexico cities" was
  // taken for a sentence the voice had not started yet.
  const spoken = useRef<{ text: string; until: number }[]>([]);
  const aloudSince = (at: number) =>
    spoken.current.filter((s) => s.until >= at - ECHO_LATE_MS).map((s) => s.text).join(' ').slice(-ALOUD_KEPT);
  // Ken is in another app, or the phone is locked, and the mic can't stay
  // open there: switched off in Settings, or iOS refused it (1.27.1).
  const awayRef = useRef(false);
  /** In another app, with or without the mic. */
  const behindSince = useRef<number | null>(null);
  const [away, setAway] = useState(false);
  const micPaused = useRef(false); // his turn waits for him to come back
  const captureRun = useRef(0);
  const speakingRef = useRef(false);
  /** The voice ended by itself. Was he cutting in already? */
  const settleRef = useRef<() => Promise<boolean>>(async () => false);
  const [state, setState] = useState<ConversationState>('idle');
  const [heard, setHeard] = useState(''); // the words so far, while Ken talks
  const [transcript, setTranscript] = useState<string | null>(null);
  const [level, setLevel] = useState(0);
  // What the phone is saying right now, shown under the bar.
  const [caption, setCaptionText] = useState<string | null>(null);
  const [captionAt, setCaptionAt] = useState<number | null>(null); // the word being said
  const setCaption = useCallback((text: string | null) => {
    setCaptionText(text);
    setCaptionAt(null);
  }, []);

  const sayRef = useRef(speaker.speak);
  sayRef.current = async (text: string, options) => {
    const mine = { text: '', until: 0 };
    const reached = (at: number) => {
      mine.text = text.slice(0, at + ECHO_LEAD);
      mine.until = Infinity;
    };
    // How loud the mic was in each second of it. With no words from him, this
    // tells whether he was heard at all (1.40.2).
    const loud: number[] = [];
    let beats = 0;
    let listen: ReturnType<typeof setInterval> | undefined;
    const onStart = () => {
      clearInterval(listen);
      listen = setInterval(() => {
        const second = Math.floor(beats / 10);
        beats += 1;
        const db = watchRef.current?.level();
        if (db !== undefined) loud[second] = Math.max(loud[second] ?? -99, Math.round(db));
      }, 100);
      spoken.current = [...spoken.current.slice(-20), mine];
      speakingRef.current = true;
      reached(0);
    };
    const onWord = (at: number) => {
      setCaptionAt(at);
      reached(at);
    };
    try {
      const result = await speaker.speak(text, { ...options, onStart, onWord });
      if (result === 'done') mine.text = text;
      return result;
    } finally {
      clearInterval(listen);
      if (loud.length) trace('talk.over-levels', { db: Array.from(loud, (v) => v ?? null).join(' '), clean: behind.clean?.() ?? false });
      mine.until = Date.now();
      speakingRef.current = false;
    }
  };

  // Reads the reply's spoken part ALOUD while it streams (sentence by
  // sentence), so the voice starts as soon as Claude writes it.
  const readerRef = useRef(
    createStreamReader(async (sentence) => {
      const language = await getVoiceLanguage();
      return sayRef.current(sentence, { language });
    }, setCaption, (next) => speaker.prepare?.(next)),
  );
  const lastStream = useRef('');

  const meterTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  const capTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const confirmTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const levelRef = useRef(0);

  const clearCaptureTimers = useCallback(() => {
    if (meterTimer.current) {
      clearInterval(meterTimer.current);
      meterTimer.current = null;
    }
    if (capTimer.current) {
      clearTimeout(capTimer.current);
      capTimer.current = null;
    }
    levelRef.current = 0;
    setLevel(0);
  }, []);

  const clearConfirmTimer = useCallback(() => {
    if (confirmTimer.current) {
      clearTimeout(confirmTimer.current);
      confirmTimer.current = null;
    }
  }, []);

  const tracedState = useRef('idle');
  const syncUi = useCallback(() => {
    const now = machine.state();
    if (now !== tracedState.current) trace('talk.state', { was: tracedState.current, now });
    tracedState.current = now;
    setState(now);
    setTranscript(machine.transcript());
  }, [machine]);

  // Effects are executed in order; each may feed new events (and therefore
  // new effects) back into the machine via the run() helpers below.
  const runEffects = useCallback(
    (effects: ConversationEffect[]) => {
      for (const effect of effects) {
        const { kind, ...rest } = effect;
        trace(kind === 'send' ? 'talk.send' : 'talk.do', { do: kind, ...rest });
        switch (effect.kind) {
          case 'startCapture':
            void startCaptureRef.current(effect.quiet ?? false);
            break;
          case 'stopCapture':
            void stopCaptureRef.current(true);
            break;
          case 'abortCapture':
            void stopCaptureRef.current(false);
            break;
          case 'send':
            // A fresh turn: a reading silenced or cut last time must not
            // mute this reply.
            // An extra message keeps the reader: what it read of the running
            // reply must not be read again.
            if (effect.how !== 'extra') {
              readerRef.current.reset();
              lastStream.current = '';
            }
            onSend(effect.text, effect.how ?? 'new');
            void cue('sent');
            break;
          case 'speak':
            void speakRef.current(effect.text);
            break;
          case 'stopWork':
            onStopWork();
            break;
          case 'stopSpeech':
            if (effect.keep) readerRef.current.hush();
            else readerRef.current.cancel();
            speaker.stop();
            setCaption(null);
            break;
        }
      }
      syncUi();
    },
    [onSend, onStopWork, speaker, syncUi, cue],
  );

  // Ref-indirection so runEffects, the capture routines, and the machine
  // can reference each other without hook-order gymnastics.
  /** New words came: his turn goes on. The same ones again, or only new
   *  punctuation, don't count. */
  const noteWords = useCallback((text: string) => {
    const words = text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
    if (words === lastWords.current) return;
    if (!lastWords.current) firstWordAt.current = Date.now();
    lastWords.current = words;
    trace('talk.words', { text });
    lastWordAt.current = Date.now();
  }, []);
  /** His turn is over. The timeline says why (1.37.1): "it got sent while I
   *  talked" could only be guessed from the gaps between words. */
  const endTurn = useCallback(
    (why: string, more: Record<string, unknown> = {}) => {
      if (machine.state() !== 'listening') return;
      const at = Date.now();
      const spoke = lastWords.current !== '';
      trace('talk.end', {
        why,
        talked: spoke ? at - firstWordAt.current : 0,
        quiet: spoke ? at - lastWordAt.current : 0,
        ...more,
      });
      runEffects(machine.onEndOfSpeech());
    },
    [machine, runEffects],
  );
  const endIfQuiet = useCallback(
    (finished: boolean, over: boolean) => {
      const quiet = Date.now() - lastWordAt.current;
      const talkedMs = lastWordAt.current - firstWordAt.current;
      const wait = waitFor(pace.current, { finished, over, talkedMs });
      if (quiet >= wait) endTurn('pause', { wait, finished, over });
    },
    [endTurn],
  );
  const startCaptureRef = useRef<(quiet?: boolean) => Promise<void>>(async () => {});
  const stopCaptureRef = useRef<(transcribeClip: boolean) => Promise<void>>(async () => {});
  const speakRef = useRef<(text: string) => Promise<void>>(async () => {});
  const capturingRef = useRef(false);

  /** Close the waiting mic. The next one opens only after it is gone. */
  const closeWatch = useCallback(() => {
    watchRun.current += 1;
    const capture = watchRef.current;
    watchRef.current = null;
    setWatching(false);
    liveClosing.current = Promise.all([
      liveClosing.current,
      watchOpening.current,
      capture?.abort().catch(() => {}),
    ]);
  }, []);

  const openWatchRef = useRef<() => void>(() => {});
  openWatchRef.current = () => {
    const mine = (watchRun.current += 1);
    const current = () => mine === watchRun.current;
    const before = liveClosing.current;
    let adopted = false;
    const open = async () => {
      if (!(await getBargeIn()) || liveOff.current || !(await live.available())) return;
      await before;
      const language = await getVoiceLanguage();
      if (!current()) return;
      const openedAt = Date.now();
      const clean = () => behind.clean?.() ?? false;
      // What it heard last and wasn't his. Apple sends the same words again
      // seconds later, and then "I'm almost" was sent after all (1.39.1).
      let not = { text: '', at: 0 };
      let scrap = 0;
      let maybe: { text: string; start: number } | null = null;
      let sure: ReturnType<typeof setTimeout> | undefined;
      // Ken talks: this capture becomes his turn, first words included.
      const take = (capture: LiveCapture, text: string, start: number) => {
        adopted = true;
        watchRef.current = null;
        setWatching(false);
        liveRef.current = capture;
        capturingRef.current = true;
        ownFrom.current = start;
        lastWords.current = ''; // the same words as last time are new too
        noteWords(text);
        setHeard(wordsFrom(text, start));
        clearCaptureTimers();
        // Its level can't be trusted next to the phone's voice, so the
        // turn ends when no new words come.
        meterTimer.current = setInterval(() => {
          const next = levelFromDb(capture.level());
          if (Math.abs(next - levelRef.current) > 0.06) {
            levelRef.current = next;
            setLevel(next);
          }
          endIfQuiet(false, true);
        }, meterIntervalMs);
        capTimer.current = setTimeout(() => endTurn('longest'), TURN_MAX_MS);
        runEffects(machine.onBargeInSpeech());
      };
      const capture = await live.start(
        language,
        {
          onText: (text) => {
            if (adopted) {
              noteWords(text);
              if (liveRef.current === capture) setHeard(wordsFrom(text, ownFrom.current));
              return;
            }
            if (!current() || !watchRef.current) return;
            if (text === not.text) return;
            if (not.text && Date.now() - not.at > SCRAP_MS && text.startsWith(not.text)) {
              scrap = not.text.split(/\s+/).length;
            }
            not = { text, at: Date.now() };
            const aloud = aloudSince(openedAt);
            const from = ownWordsStart(
              wordsFrom(text, scrap),
              aloud,
              speakingRef.current,
              spoken.current.some((s) => s.until >= Date.now() - JUST_TALKED_MS),
              clean(),
            );
            const start = from < 0 ? from : from + scrap;
            trace('talk.overheard', { text, taken: start >= 0, start, speaking: speakingRef.current, aloud: aloud.slice(-200) });
            if (start < 0) {
              maybe = null;
              clearTimeout(sure);
              return;
            }
            if (!speakingRef.current || isJustStop(wordsFrom(text, start))) {
              take(capture, text, start);
              return;
            }
            const waiting = maybe !== null;
            maybe = { text, start };
            if (waiting) return;
            const look = () => {
              if (adopted || !maybe || !current() || !watchRef.current) return;
              take(capture, maybe.text, maybe.start);
            };
            sure = setTimeout(look, clean() ? SURE_CLEAN_MS : SURE_MS);
          },
          onEnded: () => {
            if (adopted) {
              if (liveRef.current === capture) endTurn('mic-ended');
              return;
            }
            if (!current()) return;
            watchRef.current = null;
            setWatching(false);
            watchFails.current = Date.now() - openedAt < LIVE_BROKEN_MS ? watchFails.current + 1 : 0;
            if (watchFails.current >= WATCH_TRIES) return; // the buttons still work
            setTimeout(() => {
              if (current()) openWatchRef.current();
            }, WATCH_AGAIN_MS);
          },
        },
        { overVoice: true },
      );
      if (!current()) {
        await capture.abort();
        return;
      }
      watchRef.current = capture;
      // The voice ended by itself 0.1 s after "It seems it's not working"
      // was heard, a new mic opened and his words were lost (1.40.1).
      settleRef.current = async () => {
        const waiting = () => !adopted && current() && watchRef.current === capture;
        if (!waiting()) return false;
        clearTimeout(sure);
        if (maybe) {
          take(capture, maybe.text, maybe.start);
          return true;
        }
        if (!clean() || !not.text || Date.now() - not.at > SCRAP_MS) return false;
        // One word so far, maybe his: two make it his turn.
        await new Promise((r) => setTimeout(r, SETTLE_MS));
        return adopted;
      };
      setWatching(true);
    };
    watchOpening.current = open().catch(() => {
      watchFails.current += 1;
      if (watchFails.current >= WATCH_TRIES) return;
      setTimeout(() => {
        if (current()) openWatchRef.current();
      }, WATCH_AGAIN_MS);
    });
  };

  startCaptureRef.current = async (quiet = false) => {
    closeWatch();
    const mine = (captureRun.current += 1);
    if (awayRef.current) {
      micPaused.current = true;
      return;
    }
    ownFrom.current = 0;
    lastWords.current = '';
    early.current = null;
    if (capturingRef.current) {
      detectorRef.current.reset();
      return;
    }
    try {
      const permission = await AudioModule.requestRecordingPermissionsAsync();
      if (!permission.granted) {
        onError('Microphone permission denied. Enable it in iOS Settings.');
        runEffects(machine.stop());
        return;
      }
      await configureTalkAudioSession();
      // "Your turn": the chime plays BEFORE the mic opens, so it is never
      // recorded as speech.
      if (!quiet) await cue('listen');
      // Ken may have left talk mode while the chime played.
      const wanted = () => machine.state() === 'listening' && !awayRef.current && mine === captureRun.current;
      setHeard('');
      await liveClosing.current;
      if (!liveOff.current && (await live.available())) {
        const startedAt = Date.now();
        try {
          const language = await getVoiceLanguage();
          if (!wanted() || capturingRef.current) return;
          let words = '';
          const capture = await live.start(language, {
            onText: (text) => {
              words = text;
              noteWords(text);
              setHeard(text);
            },
            onEnded: (reason) => {
              if (liveRef.current !== capture || machine.state() !== 'listening') return;
              // Broken here, so the recorder takes over for this talk.
              const broken = Date.now() - startedAt < LIVE_BROKEN_MS;
              if (broken) liveFailed();
              // With nothing said, listen again; else use what there is.
              const nothing = !words && (broken || reason === 'no-speech');
              trace('talk.mic-ended', { reason, broken, nothing });
              if (nothing) runEffects(machine.onNoSpeech());
              else endTurn('mic-ended');
            },
          });
          if (!wanted() || capturingRef.current) {
            liveClosing.current = capture.abort();
            return;
          }
          liveRef.current = capture;
        } catch {
          liveFailed();
          await configureTalkAudioSession();
        }
      }
      for (let attempt = 0; !liveRef.current; attempt += 1) {
        if (!wanted() || capturingRef.current) return;
        try {
          await recorder.prepareToRecordAsync();
          if (!wanted()) return;
          recorder.record();
          break;
        } catch (e) {
          if (attempt >= MIC_RETRY_MS.length) throw e;
          await new Promise((r) => setTimeout(r, MIC_RETRY_MS[attempt]));
          if (wanted()) await configureTalkAudioSession();
        }
      }
      capturingRef.current = true;
      const detector = liveRef.current ? liveDetectorRef.current : detectorRef.current;
      detector.reset();
      clearCaptureTimers();
      meterTimer.current = setInterval(() => {
        const db = liveRef.current ? liveRef.current.level() : recorder.getStatus().metering;
        const next = levelFromDb(db);
        if (Math.abs(next - levelRef.current) > 0.06) {
          levelRef.current = next;
          setLevel(next);
        }
        // Once there are words, they tell when he is done. By loudness, a fan
        // or a car kept his turn open and nothing was sent (1.26.1).
        if (liveRef.current && lastWords.current) {
          const quiet = Date.now() - lastWordAt.current;
          const uri = liveRef.current.recording?.();
          // Not while the engine loads: they would pile up behind it.
          if (uri && !loading.current && quiet >= draftAfter(pace.current) && early.current?.words !== lastWords.current) {
            const text = traced('talk.early', {}, () => draft(uri)).catch(() => null);
            const mine = { words: lastWords.current, text, finished: false };
            early.current = mine;
            void text.then((t) => (mine.finished = soundsFinished(t)));
          }
          const finished = early.current?.words === lastWords.current && early.current.finished;
          endIfQuiet(finished, false);
          return;
        }
        const event = detector.push(db, Date.now());
        if (event) trace('talk.level', { event, db });
        if (event === 'end-of-speech') endTurn('silence');
        if (event === 'no-speech-timeout') runEffects(machine.onNoSpeech());
      }, meterIntervalMs);
      // Hard cap: treat an endless turn as end-of-speech, same as dictation.
      capTimer.current = setTimeout(() => {
        endTurn('longest');
      }, TURN_MAX_MS);
    } catch (e) {
      if (mine !== captureRun.current) return;
      if (awayRef.current) {
        micPaused.current = true;
        return;
      }
      if (behindSince.current !== null) {
        // iOS wouldn't open it back there. His turn waits, and he hears why.
        trace('talk.behind-refused', { why: micProblem(e), held: behind.held() });
        awayRef.current = true;
        setAway(true);
        micPaused.current = true;
        const language = await getVoiceLanguage();
        void sayRef.current(
          language.startsWith('es') ? 'Ya no te escucho. Abre la app para seguir.' : "I can't hear you now. Open the app to go on.",
          { language },
        );
        return;
      }
      const why = micProblem(e);
      trace('talk.mic-failed', { why });
      onError(`Could not open the microphone. ${why ? `iPhone says: ${why}` : ''}`.trim());
      runEffects(machine.stop());
    }
  };

  stopCaptureRef.current = async (transcribeClip: boolean) => {
    clearCaptureTimers();
    capturingRef.current = false;
    const capture = liveRef.current;
    liveRef.current = null;
    let preview = '';
    try {
      let uri: string | null;
      if (capture) {
        const stopping = transcribeClip ? capture.stop() : capture.abort().then(() => null);
        liveClosing.current = stopping.catch(() => {});
        const ready = early.current;
        early.current = null;
        let late = loading.current;
        if (!late && transcribeClip && ready && ready.words === lastWords.current) {
          let timer: ReturnType<typeof setTimeout> | undefined;
          const text = await Promise.race([
            ready.text,
            new Promise<null>((r) => (timer = setTimeout(() => r(null), EARLY_WAIT_MS))),
          ]).finally(() => clearTimeout(timer));
          if (text) {
            liveFails.current = 0;
            runEffects(machine.onTranscript(text));
            runEffects(machine.onConfirmElapsed());
            return;
          }
          late = true;
        }
        const said = await stopping;
        if (!said) return;
        const text = wordsFrom(said.text, ownFrom.current);
        // An interruption has no recording, so its live words are final too.
        // Nor does he wait for an engine that isn't ready.
        if (text && late) trace('talk.live-words-sent', { loading: loading.current });
        if (text && (late || !said.uri || !live.isFinal || (await live.isFinal()))) {
          liveFails.current = 0;
          live.wrote?.();
          // Ken saw the words while he talked, so they go out at once.
          runEffects(machine.onTranscript(text));
          runEffects(machine.onConfirmElapsed());
          return;
        }
        preview = text;
        uri = said.uri;
      } else {
        await recorder.stop();
        if (!transcribeClip) return;
        uri = recorder.uri;
      }
      if (!uri) {
        runEffects(machine.onTranscript(null));
        return;
      }
      const language = await getVoiceLanguage();
      const writing = transcribe(uri, { language });
      let timer: ReturnType<typeof setTimeout> | undefined;
      const { text } = await (preview
        ? Promise.race([
            writing,
            new Promise<{ text: null }>((r) => (timer = setTimeout(() => r({ text: null }), FINAL_TEXT_MS))),
          ])
        : writing
      ).finally(() => clearTimeout(timer));
      // With no live words, a hum is just noise.
      const said = text?.trim() && (preview || !isHum(text)) ? text : preview;
      runEffects(machine.onTranscript(said));
      // He saw his words while he talked: no countdown here either (1.34.0).
      if (preview) runEffects(machine.onConfirmElapsed());
    } catch {
      if (!transcribeClip) return;
      runEffects(machine.onTranscript(preview || null));
      if (preview) runEffects(machine.onConfirmElapsed());
    }
  };

  speakRef.current = async (text: string) => {
    // Empty speech = the reply was already read aloud while streaming;
    // advance the loop without touching the engine.
    if (!text.trim()) {
      runEffects(machine.onSpeechEnded());
      return;
    }
    const language = await getVoiceLanguage();
    setCaption(text);
    const result = await sayRef.current(text, { language });
    setCaption(null);
    // 'stopped' means interrupt()/barge-in already transitioned the machine.
    if (result === 'stopped' || (await settleRef.current())) return;
    runEffects(machine.onSpeechEnded());
  };

  // Ken can cut in the whole time Claude works or speaks.
  const canCutIn = !away && (state === 'waitingReply' || state === 'speaking');
  useEffect(() => {
    if (!canCutIn) return;
    openWatchRef.current();
    return closeWatch;
  }, [canCutIn, closeWatch]);

  // The confirm window: armed whenever the machine sits in confirming.
  useEffect(() => {
    if (state !== 'confirming') {
      clearConfirmTimer();
      return;
    }
    confirmTimer.current = setTimeout(() => {
      runEffects(machine.onConfirmElapsed());
    }, confirmWindowMs);
    return clearConfirmTimer;
  }, [state, confirmWindowMs, machine, runEffects, clearConfirmTimer]);

  // While Claude works: a faint tick now and then, unless it is talking.
  useEffect(() => {
    if (state !== 'waitingReply') return;
    const timer = setInterval(() => {
      if (!readerRef.current.busy()) void cue('working');
    }, workingCueMs);
    return () => clearInterval(timer);
  }, [state, workingCueMs, cue]);

  // The screen stays on in talk mode: an auto-lock would suspend the app
  // mid-reply and the answer would never be spoken.
  const active = state !== 'idle';
  useEffect(() => {
    if (!active) return;
    void keepAwake.on().catch(() => {});
    return () => keepAwake.off();
  }, [active, keepAwake]);
  useEffect(() => {
    if (!active) return;
    void hold(true);
    return () => void hold(false);
  }, [active, hold]);

  // Leaving the app: with the mic held, talk mode just goes on (1.39.0).
  // Without it the mic closes, and what he had said goes out; Claude keeps
  // working and the reply is still read aloud. Coming back: if it is his
  // turn, the mic opens again with the chime.
  useEffect(() => {
    const comeBack = () => {
      if (!awayRef.current) return;
      awayRef.current = false;
      setAway(false);
      liveOff.current = false; // trouble in the background says nothing about now
      liveFails.current = 0;
      watchFails.current = 0;
      const resume = micPaused.current && machine.state() === 'listening';
      micPaused.current = false;
      if (machine.state() === 'idle') return;
      void (async () => {
        await hold(true); // the other app may have taken the audio
        if (resume && machine.state() === 'listening') void startCaptureRef.current();
      })();
    };
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'background' && behindSince.current === null) {
        behindSince.current = Date.now();
        const stays = machine.state() !== 'idle' && behind.held();
        if (machine.state() !== 'idle') trace('talk.behind', { stays, state: machine.state() });
        if (stays) return;
        awayRef.current = true;
        setAway(true);
        if (machine.state() !== 'listening') return;
        if (lastWords.current) {
          endTurn('left-the-app');
          return;
        }
        micPaused.current = true;
        void stopCaptureRef.current(false);
      } else if (next === 'active' && behindSince.current !== null) {
        behindSince.current = null;
        const wasAway = awayRef.current;
        comeBack();
        // The mic to cut in gave up back there, and stayed off here (1.39.1).
        const now = machine.state();
        if (!wasAway && !watchRef.current && (now === 'waitingReply' || now === 'speaking')) {
          watchFails.current = 0;
          openWatchRef.current();
        }
      }
    });
    const stopBack = behind.onBack(comeBack);
    const forgotten = setInterval(() => {
      if (behindSince.current === null || machine.state() !== 'listening') return;
      if (Date.now() - Math.max(behindSince.current, lastWordAt.current) < BEHIND_MAX_MS) return;
      trace('talk.behind-forgotten');
      runEffects(machine.stop());
    }, 60_000);
    return () => {
      sub.remove();
      stopBack();
      clearInterval(forgotten);
    };
  }, [machine, runEffects, hold, behind, endTurn]);

  const toggle = useCallback(() => {
    micPaused.current = false;
    if (machine.state() === 'idle') {
      // Warm the speech engine (neural model load) while the user is
      // still talking, so the first reply starts speaking immediately.
      void speaker.prewarm?.();
      void getPace().then((p) => (pace.current = p));
      loading.current = true;
      void warm().catch(() => {}).finally(() => {
        loading.current = false;
      });
      readerRef.current.reset();
      liveOff.current = false;
      liveFails.current = 0;
      watchFails.current = 0;
      spoken.current = [];
      setHeard('');
      runEffects(machine.start());
    } else {
      clearConfirmTimer();
      readerRef.current.cancel();
      speaker.stop();
      setCaption(null);
      runEffects(machine.stop());
    }
  }, [machine, runEffects, clearConfirmTimer, speaker]);

  /** Tap during speech: cut the voice and take the turn. While the reply
   *  is still generating (waitingReply) this silences the live reading;
   *  the turn keeps running on the Mac. */
  const interrupt = useCallback(() => {
    if (machine.state() === 'waitingReply') {
      readerRef.current.cancel();
      speaker.stop();
      setCaption(null);
      return;
    }
    runEffects(machine.interrupt());
  }, [machine, runEffects, speaker]);

  /** The mic button while Claude works: add a message without stopping it. */
  const addMore = useCallback(() => {
    if (machine.state() !== 'waitingReply') return;
    readerRef.current.hush();
    speaker.stop(); // the mic must not hear the voice
    setCaption(null);
    runEffects(machine.addMore());
  }, [machine, runEffects, speaker]);
  /** The Stop button while Claude works: it stops, and Ken talks next. */
  const stopWork = useCallback(() => runEffects(machine.stopWork()), [machine, runEffects]);
  const dropAdding = useCallback(() => runEffects(machine.dropAdding()), [machine, runEffects]);

  /** Feed the live stream text; new spoken sentences are read aloud. */
  const readStream = useCallback(
    (fullText: string) => {
      if (machine.state() === 'waitingReply' && fullText) {
        lastStream.current = fullText;
        readerRef.current.update(fullText);
      }
    },
    [machine],
  );

  /** Say a short status while waiting ("It's queued"). */
  const announce = useCallback(
    (text: string, wanted?: () => boolean) => {
      if (machine.state() === 'waitingReply') readerRef.current.announce(text, wanted);
    },
    [machine],
  );

  /** The send failed: an error sound, say why, then listen again. */
  const fail = useCallback(
    (message: string) => {
      if (machine.state() !== 'waitingReply') return;
      void cue('error');
      runEffects(machine.onSendFailed(message));
    },
    [machine, runEffects, cue],
  );

  /** The Send button: don't wait for the silence, or for the countdown. */
  const sendNow = useCallback(() => {
    if (machine.state() === 'confirming') {
      clearConfirmTimer();
      runEffects(machine.onConfirmElapsed());
    } else endTurn('send-button'); // only while listening
  }, [machine, runEffects, clearConfirmTimer, endTurn]);

  /** Reject the pending transcript and retake the turn. */
  const cancel = useCallback(() => {
    clearConfirmTimer();
    runEffects(machine.cancelConfirm());
  }, [machine, runEffects, clearConfirmTimer]);

  /** The screen calls this when a finished reply's spoken text is ready.
   *  If the live reader already spoke the reply, the summary is skipped
   *  (speaking it again would repeat it); we wait for the reading queue to
   *  finish, then advance the loop with a silent speak. */
  const notifyReply = useCallback(
    (speechText: string) => {
      const reader = readerRef.current;
      // A last spoken sentence without a full stop is read now.
      if (lastStream.current) reader.update(lastStream.current, true);
      // In Synced its first sentence may still be playing.
      if (reader.busy() && !lastStream.current && speechText) speaker.prepare?.(speechText);
      void (async () => {
        await reader.drain();
        // Skip the summary when the reply was already read aloud, or the
        // user explicitly silenced this turn's reading.
        const finalSpeech = reader.spoke() || reader.wasCancelled() ? '' : speechText;
        reader.reset();
        lastStream.current = '';
        runEffects(machine.onReplyReady(finalSpeech));
      })();
    },
    [machine, runEffects],
  );

  // Leaving the screen mid-conversation: stop everything.
  useEffect(
    () => () => {
      clearCaptureTimers();
      clearConfirmTimer();
      speaker.stop();
      void liveRef.current?.abort();
      liveRef.current = null;
    },
    [clearCaptureTimers, clearConfirmTimer, speaker],
  );

  return {
    state,
    transcript,
    heard,
    level,
    caption,
    captionAt,
    active,
    toggle,
    interrupt,
    cancel,
    sendNow,
    notifyReply,
    readStream,
    announce,
    addMore,
    dropAdding,
    stopWork,
    /** The mic is open for an interruption. */
    watching,
    adding: machine.adding(),
    fail,
  };
}
