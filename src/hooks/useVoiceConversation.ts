import { AudioModule, useAudioRecorder } from 'expo-audio';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { useCallback, useEffect, useRef, useState } from 'react';
import { speechRouter } from '../lib/speech/router';
import type { Speaker } from '../lib/speech/types';
import { getVoiceLanguage } from '../lib/transcription/preference';
import { liveAvailable, startLive, type LiveCapture, type StartLive } from '../lib/transcription/liveCapture';
import { configureTalkAudioSession, WAV_16K_MONO_METERED } from '../lib/transcription/recording';
import { transcriptionRouter } from '../lib/transcription/router';
import type { TranscribeOptions } from '../lib/transcription/types';
import {
  createConversationMachine,
  type ConversationEffect,
  type ConversationState,
} from '../lib/voice/conversationMachine';
import { holdAudio } from '../lib/voice/audioHold';
import { playCue, type CuePlayer } from '../lib/voice/cues';
import { getBargeInEnabled } from '../lib/voice/preference';
import { createSilenceDetector } from '../lib/voice/silenceDetector';
import { createStreamReader } from '../lib/voice/streamReader';
import { MAX_RECORDING_MS } from './useVoiceInput';

/** How long the transcript stays cancellable before it auto-sends. */
export const CONFIRM_WINDOW_MS = 2000;
/** Metering poll cadence while listening. */
export const METER_INTERVAL_MS = 150;
/** A faint tick this often while Claude works, so silence never means "lost". */
export const WORKING_CUE_MS = 12_000;

/** The room is measured this long after the mic opens (ticket 38). */
export const CALIBRATE_MS = 450;

/** Ken thinks while he talks: this much silence ends his turn (1.21.0; 1.2 s
 *  cut him off mid-thought). The Send button ends it at once. */
export const END_SILENCE_MS = 2500;

/** The live mic reports peaks, which run higher than the recorder's average. */
const LIVE_SPEECH_DB = -30;
/** Ending by itself sooner than this means it doesn't work here right now. */
const LIVE_BROKEN_MS = 2000;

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
  speaker?: Speaker;
  createDetector?: typeof createSilenceDetector;
  confirmWindowMs?: number;
  meterIntervalMs?: number;
  workingCueMs?: number;
  /** Whether barge-in (talk over the reply to cut it) is enabled. */
  getBargeIn?: () => Promise<boolean>;
  /** Sounds and taps for each step (ticket 38). */
  cue?: CuePlayer;
  /** Keeps the screen on while talk mode runs, so iOS never suspends it. */
  keepAwake?: { on: () => Promise<void>; off: () => void };
  /** Keeps the phone's audio on between sounds (lib/voice/audioHold). */
  hold?: (on: boolean) => Promise<void>;
  /** The mic that writes the words down while Ken talks (1.20.0). */
  live?: { available: () => Promise<boolean>; start: StartLive };
};

const realLive = { available: liveAvailable, start: startLive };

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
    onError,
  }: {
    onSend: (text: string) => void;
    onError: (message: string) => void;
  },
  deps: VoiceConversationDeps = {},
) {
  const transcribe = deps.transcribe ?? ((uri, o) => transcriptionRouter.transcribe(uri, o));
  const speaker = deps.speaker ?? speechRouter;
  const confirmWindowMs = deps.confirmWindowMs ?? CONFIRM_WINDOW_MS;
  const meterIntervalMs = deps.meterIntervalMs ?? METER_INTERVAL_MS;
  const workingCueMs = deps.workingCueMs ?? WORKING_CUE_MS;
  const getBargeIn = deps.getBargeIn ?? getBargeInEnabled;
  const cue = deps.cue ?? playCue;
  const keepAwake = deps.keepAwake ?? realKeepAwake;
  const hold = deps.hold ?? holdAudio;
  const live = deps.live ?? realLive;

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
  const [state, setState] = useState<ConversationState>('idle');
  const [heard, setHeard] = useState(''); // the words so far, while Ken talks
  const [transcript, setTranscript] = useState<string | null>(null);
  const [level, setLevel] = useState(0);
  // What the phone is saying right now, shown under the bar.
  const [caption, setCaption] = useState<string | null>(null);

  // Reads the reply's spoken part ALOUD while it streams (sentence by
  // sentence), so the voice starts as soon as Claude writes it.
  const readerRef = useRef(
    createStreamReader(async (sentence) => {
      const language = await getVoiceLanguage();
      return speaker.speak(sentence, { language });
    }, setCaption),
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

  const syncUi = useCallback(() => {
    setState(machine.state());
    setTranscript(machine.transcript());
  }, [machine]);

  // Effects are executed in order; each may feed new events (and therefore
  // new effects) back into the machine via the run() helpers below.
  const runEffects = useCallback(
    (effects: ConversationEffect[]) => {
      for (const effect of effects) {
        switch (effect.kind) {
          case 'startCapture':
            void startCaptureRef.current(false, effect.quiet ?? false);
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
            readerRef.current.reset();
            lastStream.current = '';
            onSend(effect.text);
            void cue('sent');
            break;
          case 'speak':
            void speakRef.current(effect.text);
            break;
          case 'stopSpeech':
            readerRef.current.cancel();
            speaker.stop();
            setCaption(null);
            break;
        }
      }
      syncUi();
    },
    [onSend, speaker, syncUi, cue],
  );

  // Ref-indirection so runEffects, the capture routines, and the machine
  // can reference each other without hook-order gymnastics.
  const startCaptureRef = useRef<(monitor?: boolean, quiet?: boolean) => Promise<void>>(async () => {});
  const stopCaptureRef = useRef<(transcribeClip: boolean) => Promise<void>>(async () => {});
  const speakRef = useRef<(text: string) => Promise<void>>(async () => {});
  const capturingRef = useRef(false);

  startCaptureRef.current = async (monitor = false, quiet = false) => {
    // A barge-in monitor is already recording when the machine asks to
    // "start" listening after playback: reuse it, fresh detector window.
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
      // Monitor captures must coexist with the playing reply.
      await configureTalkAudioSession(monitor);
      // "Your turn": the chime plays BEFORE the mic opens, so it is never
      // recorded as speech.
      if (!monitor && !quiet) await cue('listen');
      // Ken may have left talk mode while the chime played.
      const wanted = () => (monitor ? machine.state() === 'speaking' : machine.state() === 'listening');
      setHeard('');
      await liveClosing.current;
      if (!monitor && !liveOff.current && (await live.available())) {
        const startedAt = Date.now();
        try {
          const language = await getVoiceLanguage();
          if (!wanted() || capturingRef.current) return;
          let words = '';
          const capture = await live.start(language, {
            onText: (text) => {
              words = text;
              setHeard(text);
            },
            onEnded: (reason) => {
              if (liveRef.current !== capture || machine.state() !== 'listening') return;
              // Broken here, so the recorder takes over for this talk.
              const broken = Date.now() - startedAt < LIVE_BROKEN_MS;
              if (broken) liveOff.current = true;
              // With nothing said, listen again; else use what there is.
              const nothing = !words && (broken || reason === 'no-speech');
              runEffects(nothing ? machine.onNoSpeech() : machine.onEndOfSpeech());
            },
          });
          if (!wanted() || capturingRef.current) {
            liveClosing.current = capture.abort();
            return;
          }
          liveRef.current = capture;
        } catch {
          liveOff.current = true;
          await configureTalkAudioSession(false);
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
          if (wanted()) await configureTalkAudioSession(monitor);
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
        const event = detector.push(db, Date.now());
        const current = machine.state();
        if (event === 'speech-started' && current === 'speaking') {
          runEffects(machine.onBargeInSpeech());
        } else if (event === 'end-of-speech') runEffects(machine.onEndOfSpeech());
        else if (event === 'no-speech-timeout') {
          if (current === 'listening') runEffects(machine.onNoSpeech());
          // Monitoring the reply: never give up, keep watching.
          else detector.reset();
        }
      }, meterIntervalMs);
      // Hard cap: treat an endless turn as end-of-speech, same as dictation.
      capTimer.current = setTimeout(() => {
        runEffects(machine.onEndOfSpeech());
      }, MAX_RECORDING_MS);
    } catch (e) {
      const why = micProblem(e);
      onError(`Could not open the microphone. ${why ? `iPhone says: ${why}` : ''}`.trim());
      runEffects(machine.stop());
    }
  };

  stopCaptureRef.current = async (transcribeClip: boolean) => {
    clearCaptureTimers();
    capturingRef.current = false;
    const capture = liveRef.current;
    liveRef.current = null;
    try {
      let uri: string | null;
      if (capture) {
        const stopping = transcribeClip ? capture.stop() : capture.abort().then(() => null);
        liveClosing.current = stopping.catch(() => {});
        const said = await stopping;
        if (!said) return;
        if (said.text) {
          // Ken saw the words while he talked, so they go out at once.
          runEffects(machine.onTranscript(said.text));
          runEffects(machine.onConfirmElapsed());
          return;
        }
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
      const { text } = await transcribe(uri, { language });
      runEffects(machine.onTranscript(text));
    } catch {
      if (transcribeClip) runEffects(machine.onTranscript(null));
    }
  };

  speakRef.current = async (text: string) => {
    // Empty speech = the reply was already read aloud while streaming;
    // advance the loop without touching the engine.
    if (!text.trim()) {
      runEffects(machine.onSpeechEnded());
      return;
    }
    // Barge-in (off by default): open the mic as a monitor BEFORE
    // speaking so talking over the reply cuts it.
    if (await getBargeIn()) void startCaptureRef.current(true);
    const language = await getVoiceLanguage();
    setCaption(text);
    const result = await speaker.speak(text, { language });
    setCaption(null);
    // 'stopped' means interrupt()/barge-in already transitioned the machine.
    if (result !== 'stopped') runEffects(machine.onSpeechEnded());
  };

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

  const toggle = useCallback(() => {
    if (machine.state() === 'idle') {
      // Warm the speech engine (neural model load) while the user is
      // still talking, so the first reply starts speaking immediately.
      void speaker.prewarm?.();
      readerRef.current.reset();
      liveOff.current = false;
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
    (text: string) => {
      if (machine.state() === 'waitingReply') readerRef.current.announce(text);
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
    } else runEffects(machine.onEndOfSpeech()); // only while listening
  }, [machine, runEffects, clearConfirmTimer]);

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
    active,
    toggle,
    interrupt,
    cancel,
    sendNow,
    notifyReply,
    readStream,
    announce,
    fail,
  };
}
