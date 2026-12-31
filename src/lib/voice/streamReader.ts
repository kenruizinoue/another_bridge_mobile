// Reads the spoken part of a reply ALOUD as it streams (ticket 38). Only
// the paragraph that starts with "SPEECH:" is spoken, sentence by sentence
// as each one completes, so the voice starts the moment Claude writes it
// and never reads code, formulas, lists or the rest of the screen text.
// Short status lines (announce) go through the same queue so nothing
// talks over anything else.
import type { SpeakResult } from '../speech/types';
import { speechParagraphs } from './speechReply';

function clean(text: string): string {
  return text.replace(/[*_#`]/g, '').replace(/\s+/g, ' ').trim();
}

/** Whole sentences (ending in . ! or ? before a space) and the rest. A
 *  full stop at the very end may still be "3." of "3.5", so it only ends a
 *  sentence once more text follows or the paragraph is complete. */
function splitSentences(body: string): { whole: string[]; tail: string } {
  const whole: string[] = [];
  let start = 0;
  for (let i = 0; i < body.length; i += 1) {
    if (!'.!?'.includes(body[i])) continue;
    let end = i;
    while (end + 1 < body.length && '.!?'.includes(body[end + 1])) end += 1;
    if (end + 1 < body.length && /\s/.test(body[end + 1])) {
      const sentence = body.slice(start, end + 1).trim();
      if (sentence) whole.push(sentence);
      start = end + 1;
    }
    i = end;
  }
  return { whole, tail: body.slice(start).trim() };
}

/**
 * Sentences ready to speak from the SPEECH paragraphs in the stream text
 * so far (append-only stable). A paragraph's unfinished tail waits until
 * the paragraph closes, or until `final` (the stream ended).
 */
export function extractSpeakableSentences(text: string, final = false): string[] {
  const out: string[] = [];
  for (const paragraph of speechParagraphs(text)) {
    const { whole, tail } = splitSentences(clean(paragraph.text));
    out.push(...whole);
    if ((paragraph.complete || final) && tail) out.push(tail);
  }
  return out;
}

export type StreamReader = {
  /** Feed the full stream text so far; new spoken sentences queue up.
   *  `final` flushes a last sentence that has no full stop. */
  update(fullText: string, final?: boolean): void;
  /** Queue a short status line ("It's queued"). Doesn't count as the reply.
   *  `wanted` is asked when its turn comes: old news is left out. */
  announce(text: string, wanted?: () => boolean): void;
  /** Resolves when everything queued so far has been spoken. */
  drain(): Promise<void>;
  /** Stop speaking and ignore any further updates until reset(). */
  cancel(): void;
  /** Drop what is queued right now (Ken takes the mic); later text is
   *  read again as usual. */
  hush(): void;
  /** Whether at least one sentence of the reply was actually spoken. */
  spoke(): boolean;
  /** Whether the user silenced this turn's reading. */
  wasCancelled(): boolean;
  /** Whether a sentence is being spoken right now. */
  busy(): boolean;
  /** Fresh turn. */
  reset(): void;
};

export function createStreamReader(
  speak: (sentence: string) => Promise<SpeakResult>,
  onCaption: (sentence: string | null) => void = () => {},
  prepare: (sentence: string) => void = () => {},
): StreamReader {
  let queued = 0;
  let chain: Promise<void> = Promise.resolve();
  let cancelled = false;
  let spokeFlag = false;
  let speaking = 0;
  let round = 0;
  let lined = 0; // queued or being said

  const enqueue = (sentence: string, isReply: boolean, wanted: () => boolean = () => true) => {
    const mine = round;
    if (lined > 0) prepare(sentence); // made while the one before plays
    lined += 1;
    chain = chain.then(async () => {
      if (cancelled || mine !== round || !wanted()) {
        lined -= 1;
        return;
      }
      speaking += 1;
      onCaption(sentence);
      try {
        const result = await speak(sentence);
        if (result === 'done' && isReply) spokeFlag = true;
      } finally {
        speaking -= 1;
        lined -= 1;
        onCaption(null);
      }
    });
  };

  return {
    update(fullText: string, final = false): void {
      if (cancelled) return;
      const sentences = extractSpeakableSentences(fullText, final);
      for (let i = queued; i < sentences.length; i += 1) enqueue(sentences[i], true);
      queued = Math.max(queued, sentences.length);
    },

    announce(text: string, wanted?: () => boolean): void {
      if (cancelled || !text.trim()) return;
      enqueue(text.trim(), false, wanted);
    },

    drain(): Promise<void> {
      return chain;
    },

    cancel(): void {
      cancelled = true;
    },

    hush(): void {
      round += 1;
    },

    spoke(): boolean {
      return spokeFlag;
    },

    wasCancelled(): boolean {
      return cancelled;
    },

    busy(): boolean {
      return speaking > 0;
    },

    reset(): void {
      queued = 0;
      chain = Promise.resolve();
      cancelled = false;
      spokeFlag = false;
    },
  };
}
