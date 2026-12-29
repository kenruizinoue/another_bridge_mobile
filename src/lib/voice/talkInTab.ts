// Talk mode in Synced (1.22.0): Ken's words are typed into the chat's Mac
// tab, and the reply is found in the transcript instead of a stream. Pure.
import type { TabQuestion } from '../../api/sessions';
import type { Turn } from '../../api/types';
import { parseSpeechMarker, QUEUED_LINE, speechForReply } from './speechReply';

/** After a voice message in the tab. The Mac's hook sees it and asks Claude
 *  for the short spoken answer (bridge ticket 43). */
export const VOICE_MARK = '🎤';

export const asVoiceMessage = (text: string) => `${text.trim()} ${VOICE_MARK}`;

/** What was said, and the newest turn on screen at that moment. */
export type SaidInTab = { text: string; after: number };

const flat = (t: string) => t.replace(/\s+/g, ' ').trim();

/** What to say for the reply to `said`, or null while it isn't there.
 *  `turns` are newest first. */
export function replyInTab(turns: Turn[], said: SaidInTab, tabWorks: boolean): string | null {
  const start = flat(said.text).slice(0, 80);
  const mine = turns.find((t) => t.role === 'user' && t.index > said.after && flat(t.text ?? '').includes(start));
  if (!mine) return null;
  const replies = turns.filter((t) => t.role === 'assistant' && t.index > mine.index);
  // The spoken part is in the final message, so it is read as soon as it is
  // there, also when a helper agent keeps the tab busy.
  for (const t of replies) {
    const speech = parseSpeechMarker(t.text ?? '');
    if (speech) return speech;
  }
  if (tabWorks || !replies.length) return null;
  return speechForReply(replies[0].text ?? '', replies[0].tool_calls);
}

/** Said once when the message can't go into the tab yet. */
export function spokenHold(held: string): string {
  switch (held) {
    case 'opening':
      return "I'm opening this chat on the Mac first.";
    case 'draft':
      return 'The Mac tab has unsent text, so your message is waiting. Clear it there, or switch to Phone mode.';
    case 'no_tab':
    case 'unconfirmed':
      return "I couldn't get that into the Mac tab. Look at the screen.";
    case 'compacting':
      return "I'm compacting our conversation to make room. This can take a minute or two, then I'll go on.";
    case 'background':
      return 'A job is still running in the Mac tab, so your message waits for it.';
    default:
      return QUEUED_LINE;
  }
}

/** A question in the tab, said out loud. The buttons are on the screen. */
export function spokenQuestion(q: TabQuestion): string {
  if (q.kind === 'trust') return 'The Mac asks if you trust this folder. Answer on the screen.';
  const line = q.text.split('\n').map((l) => l.trim()).filter((l) => l.endsWith('?')).pop();
  return line && line.length < 160 && !/do you want to/i.test(line)
    ? `Claude asks: ${line} Answer on the screen.`
    : 'Claude needs your permission for something. Look at the screen.';
}
