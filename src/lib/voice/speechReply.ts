// What the phone says after a reply in talk mode. The bridge asks Claude
// (through the system prompt, ticket 38) to open its final answer with one
// paragraph starting "SPEECH:", written to be heard. We speak only that
// paragraph. When it is missing we build a short spoken version from the
// reply's plain sentences and point at the screen for the rest; code,
// formulas, paths, links and tables are never read out.

/** Old talk-mode turns carried this note inside Ken's message (before
 *  ticket 38). Display strips it so those turns read as he said them. */
const LEGACY_SUFFIX = /\s*\[voice mode: end your reply with one final line starting with "SPEECH: "[^\]]*\]\s*$/;

export function stripVoiceSuffix(text: string): string {
  return text.replace(LEGACY_SUFFIX, '');
}

/** The answer, or an update while Claude still works (1.30.0). */
const MARKER = /^SPEECH( UPDATE)?:/;

/**
 * The spoken paragraphs in a reply: each starts with "SPEECH:" outside code
 * fences and runs until a blank line, a fence, or the end. `complete` is
 * false for a paragraph the stream may still be writing (no blank line or
 * fence after it yet).
 */
export function speechParagraphs(text: string): { text: string; complete: boolean; update: boolean }[] {
  const out: { text: string; complete: boolean; update: boolean }[] = [];
  let update = false;
  let inFence = false;
  let current: string[] | null = null;
  const close = (complete: boolean) => {
    if (current) {
      const joined = current.join(' ').replace(/\s+/g, ' ').trim();
      if (joined) out.push({ text: joined, complete, update });
    }
    current = null;
  };
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (line.startsWith('```')) {
      close(true);
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    const marker = MARKER.exec(line);
    if (marker) {
      close(true);
      update = !!marker[1];
      current = [line.slice(marker[0].length)];
    } else if (current) {
      if (!line) close(true);
      else current.push(line);
    }
  }
  close(false);
  return out;
}

/** The full spoken summary of a finished reply, or null when absent. */
export function parseSpeechMarker(reply: string): string | null {
  const parts = speechParagraphs(reply).filter((p) => !p.update).map((p) => p.text);
  return parts.length ? parts.join(' ') : null;
}

// Things that are easier to show than to say.
const HARD_TO_SAY = /`|https?:\/\/|\/\w+\/|\w\.(?:tsx?|jsx?|py|json|md|sh|swift|ya?ml)\b|[=<>{}[\]|\\^]|\d+\s*[*/+]\s*\d+|--\w/;

/** Plain sentences a person would say: markdown, lists and code removed. */
function sayableSentences(reply: string): string[] {
  const chunks = reply.split('```');
  let prose = '';
  for (let i = 0; i < chunks.length; i += 2) prose += `${chunks[i]}\n`;
  const lines = prose
    .split('\n')
    .map((l) => l.trim())
    // Headings, tables, quotes and list items are for the eye.
    .filter((l) => l && !MARKER.test(l) && !/^(#|\||>|[-*+]\s|\d+[.)]\s)/.test(l));
  const text = lines.join(' ').replace(/\*\*|__|\*|_/g, '').replace(/\s+/g, ' ');
  const sentences = text.match(/[^.!?]+[.!?]+/g) ?? [];
  return sentences.map((s) => s.trim()).filter((s) => s && !HARD_TO_SAY.test(s));
}

/** Spoken stand-in for a reply without a SPEECH paragraph. */
export function spokenFallback(reply: string, toolCount: number): string {
  const said = sayableSentences(reply).slice(0, 2);
  if (said.length) {
    const rest = reply.length > said.join(' ').length + 40 ? ' The rest is on screen.' : '';
    return `${said.join(' ')}${rest}`;
  }
  if (toolCount === 1) return 'Done. I used 1 tool, and the details are on screen.';
  if (toolCount > 1) return `Done. I used ${toolCount} tools, and the details are on screen.`;
  return 'Done. The reply is on screen.';
}

/** The text to speak for a finished reply. */
export function speechForReply(reply: string, toolCount: number): string {
  return parseSpeechMarker(reply) ?? spokenFallback(reply, toolCount);
}

/** Said once when a talk-mode message waits behind a busy Mac tab. */
export const QUEUED_LINE = "The Mac is busy right now, so it's queued. I'll answer when it's free.";

/** A failed send, said out loud: short, with what to do next. */
export function spokenSendError(message: string): string {
  if (/401|key/i.test(message)) return "The Mac didn't accept the app's key, so that didn't send. The details are on screen.";
  if (/network|fetch|reach|timed? ?out|offline|connect/i.test(message)) {
    return "I can't reach the Mac. Check that Tailscale is on, then say it again.";
  }
  return "That didn't send. The error is on screen. Say it again when you're ready.";
}
