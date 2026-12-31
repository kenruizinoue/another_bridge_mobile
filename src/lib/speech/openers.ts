// First sentences Claude is asked to use when they fit (the bridge's
// spoken_reply_note.txt has the same list). Their sound is made once and
// kept, so the voice starts with no wait (1.38.0).
import * as FileSystem from 'expo-file-system/legacy';

export const OPENERS = [
  'Got it.', 'Yes, exactly.', 'Yes, it does.', 'Yes, you can.', 'No, not yet.', 'Let me check.', 'Let me look.',
  "I'm on it.", "It's done.", 'It works now.', 'I found it.', 'Good question.', 'Good idea.', "Here's the answer.",
  "There's a problem.", 'Almost done.',
];

/** The opener a text starts with, or null. */
export function openerOf(text: string): string | null {
  const plain = text.trimStart().replace(/’/g, "'");
  return OPENERS.find((o) => plain.startsWith(o) && !/\S/.test(plain[o.length] ?? ' ')) ?? null;
}

export type OpenerStore = {
  /** The openers whose sound is kept for this voice, with their files. */
  load: (voiceId: string) => Promise<Map<string, string>>;
  /** Keep a finished sound; returns its new place. */
  keep: (voiceId: string, opener: string, file: string) => Promise<string>;
};

const folder = (voiceId: string) => `${FileSystem.documentDirectory ?? ''}openers/${voiceId}/`;
const name = (opener: string) => `${opener.toLowerCase().replace(/[^a-z]+/g, '-')}.wav`;

export const fileOpenerStore: OpenerStore = {
  async load(voiceId) {
    await FileSystem.makeDirectoryAsync(folder(voiceId), { intermediates: true });
    const there = new Set(await FileSystem.readDirectoryAsync(folder(voiceId)));
    return new Map(OPENERS.filter((o) => there.has(name(o))).map((o) => [o, folder(voiceId) + name(o)]));
  },
  async keep(voiceId, opener, file) {
    const to = folder(voiceId) + name(opener);
    // Moved when it is whole, so a half written one is never kept.
    await FileSystem.moveAsync({ from: file, to });
    return to;
  },
};
