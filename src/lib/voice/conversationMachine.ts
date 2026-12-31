// The turn-based conversation loop as a pure state machine. Every event
// returns the effects the binding layer must perform (start or stop the
// capture, send, speak), so the whole flow is unit-testable without React,
// timers, or native modules. The hook (useVoiceConversation) owns those
// side effects and the timers that feed events in.

import { isJustStop, startsWithStop } from './overVoice';

/** What a message does to the work Claude is on: extra = added to it,
 *  instead = Claude stops first. */
export type SendHow = 'new' | 'extra' | 'instead';

export type ConversationState =
  | 'idle'
  | 'listening'
  | 'transcribing'
  | 'confirming'
  | 'waitingReply'
  | 'speaking';

export type ConversationEffect =
  // quiet: reopen the mic without the "your turn" chime (a silent retry)
  | { kind: 'startCapture'; quiet?: boolean }
  | { kind: 'stopCapture' } // stop the recorder and transcribe the clip
  | { kind: 'abortCapture' } // stop and discard, no transcription
  | { kind: 'send'; text: string; how?: 'extra' | 'instead' }
  | { kind: 'stopWork' } // Claude stops, like Esc at the Mac
  | { kind: 'speak'; text: string }
  // keep: only what is being said now; the rest is still read later
  | { kind: 'stopSpeech'; keep?: boolean };

export function createConversationMachine() {
  let state: ConversationState = 'idle';
  let pendingTranscript: string | null = null;
  // Ken talks while Claude works. It is added, and Claude goes on; only a
  // message that says stop stops it (1.37.0).
  let adding: false | 'extra' = false;

  return {
    adding: () => adding,

    state: (): ConversationState => state,
    /** The transcript shown during the confirm window, if any. */
    transcript: (): string | null => pendingTranscript,

    start(): ConversationEffect[] {
      if (state !== 'idle') return [];
      state = 'listening';
      return [{ kind: 'startCapture' }];
    },

    stop(): ConversationEffect[] {
      const effects: ConversationEffect[] =
        state === 'listening'
          ? [{ kind: 'abortCapture' }]
          : state === 'speaking'
            ? [{ kind: 'stopSpeech' }]
            : [];
      state = 'idle';
      pendingTranscript = null;
      adding = false;
      return effects;
    },

    /** The Add button while Claude works: say something more. Claude keeps
     *  working, and the wait for its answer goes on afterwards. */
    addMore(): ConversationEffect[] {
      if (state !== 'waitingReply') return [];
      state = 'listening';
      adding = 'extra';
      return [{ kind: 'startCapture' }];
    },

    /** The Stop button while Claude works: it stops now, Ken talks next. */
    stopWork(): ConversationEffect[] {
      if (state !== 'waitingReply') return [];
      state = 'listening';
      return [{ kind: 'stopSpeech' }, { kind: 'stopWork' }, { kind: 'startCapture' }];
    },

    /** Never mind, nothing to add: back to waiting. */
    dropAdding(): ConversationEffect[] {
      if (!adding || state !== 'listening') return [];
      adding = false;
      state = 'waitingReply';
      return [{ kind: 'abortCapture' }];
    },

    /** The silence detector saw the spoken turn end. */
    onEndOfSpeech(): ConversationEffect[] {
      if (state !== 'listening') return [];
      state = 'transcribing';
      return [{ kind: 'stopCapture' }];
    },

    /** The silence detector gave up waiting for any speech. */
    onNoSpeech(): ConversationEffect[] {
      if (state !== 'listening') return [];
      if (adding) {
        adding = false;
        state = 'waitingReply';
        return [{ kind: 'abortCapture' }];
      }
      return [{ kind: 'abortCapture' }, { kind: 'startCapture', quiet: true }];
    },

    /** Transcription finished; blank results re-listen instead of sending. */
    onTranscript(text: string | null): ConversationEffect[] {
      if (state !== 'transcribing') return [];
      const cleaned = text?.trim() ?? '';
      if (!cleaned && adding) {
        adding = false;
        state = 'waitingReply';
        return [];
      }
      if (!cleaned) {
        // Only noise: listen again without the chime, so a loud room or a
        // car doesn't chime over and over.
        state = 'listening';
        return [{ kind: 'startCapture', quiet: true }];
      }
      state = 'confirming';
      pendingTranscript = cleaned;
      return [];
    },

    /** The cancel window ran out: commit the send. */
    onConfirmElapsed(): ConversationEffect[] {
      if (state !== 'confirming' || pendingTranscript === null) return [];
      const text = pendingTranscript;
      pendingTranscript = null;
      const how = adding;
      adding = false;
      if (how && isJustStop(text)) {
        state = 'listening';
        return [{ kind: 'stopWork' }, { kind: 'startCapture' }];
      }
      state = 'waitingReply';
      return [{ kind: 'send', text, ...(how && { how: startsWithStop(text) ? 'instead' : 'extra' }) }];
    },

    /** User rejected the transcript: retake the turn. */
    cancelConfirm(): ConversationEffect[] {
      if (state !== 'confirming') return [];
      pendingTranscript = null;
      state = 'listening';
      return [{ kind: 'startCapture' }];
    },

    /** The reply landed; speak its spoken summary. */
    onReplyReady(speechText: string): ConversationEffect[] {
      if (state !== 'waitingReply') return [];
      state = 'speaking';
      return [{ kind: 'speak', text: speechText }];
    },

    /** The message never reached the Mac: say why, then listen again so
     *  Ken can retry by talking (ticket 38). Before this the loop sat on
     *  "Thinking" forever. */
    onSendFailed(message: string): ConversationEffect[] {
      if (state !== 'waitingReply') return [];
      state = 'speaking';
      return [{ kind: 'speak', text: message }];
    },

    /** Playback finished naturally. */
    onSpeechEnded(): ConversationEffect[] {
      if (state !== 'speaking') return [];
      state = 'listening';
      return [{ kind: 'startCapture' }];
    },

    /** Tap while speaking: cut the voice and take the turn. */
    interrupt(): ConversationEffect[] {
      if (state !== 'speaking') return [];
      state = 'listening';
      return [{ kind: 'stopSpeech' }, { kind: 'startCapture' }];
    },

    /** Ken talked over the voice, or while Claude works. The capture that
     *  heard him goes on, so his first words are kept. Claude keeps working,
     *  and a stray voice can still be dropped. */
    onBargeInSpeech(): ConversationEffect[] {
      if (state !== 'speaking' && state !== 'waitingReply') return [];
      const working = state === 'waitingReply';
      state = 'listening';
      if (working) adding = 'extra';
      return [{ kind: 'stopSpeech', ...(working && { keep: true }) }];
    },
  };
}
