// Interrupting by voice (1.24.0): the mic listens while Claude works and
// while the phone talks. Loudness can't tell Ken from the phone's own voice
// or a noisy room, so only recognized words count, and words the phone just
// said are not his. Pure.

/** Fewer words than this are a cough, or a scrap of somebody else. */
export const WORDS_QUIET = 2;
export const WORDS_OVER_VOICE = 3;

const STOPS = new Set([
  'stop', 'stop it', 'stop please', 'please stop', 'stop stop', 'ok stop', 'okay stop', 'wait', 'wait wait', 'cancel',
  'para', 'para para', 'ya para', 'párale', 'detente', 'espera', 'espérate', 'alto', 'basta', 'cancela', 'cancélalo',
]);

const split = (text: string) => text.split(/\s+/).filter(Boolean);
const bare = (word: string) => word.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

/** Only "stop": nothing to send. */
export function isJustStop(text: string): boolean {
  return STOPS.has(split(text).map(bare).filter(Boolean).join(' '));
}

const STOP_FIRST = new Set(['stop', 'cancel', 'cancela', 'detente', 'párale', 'basta', 'alto']);

/** "Stop, do the other one instead": Claude stops, then gets the rest. */
export const startsWithStop = (text: string) => STOP_FIRST.has(bare(split(text)[0] ?? ''));

/** A misheard echo ("the max tap hasn't sent" for "the Mac tab has unsent")
 *  has this share of its letters wrong at most. Below ECHO_MIN letters it
 *  could be anything. */
const ECHO_WRONG = 0.35;
const ECHO_MIN = 10;

/** How many of `words`, from the first, sound like something in `said`:
 *  the fewest letters to change, wherever in it they start and end. */
function echoLength(words: string[], said: string): number {
  if (!said) return 0;
  let row = new Array<number>(said.length + 1).fill(0);
  let letters = 0;
  let best = 0;
  let bestScore = 0;
  words.forEach((word, w) => {
    for (const letter of word) {
      letters += 1;
      const next = [letters];
      for (let j = 1; j <= said.length; j += 1) {
        next[j] = Math.min(row[j - 1] + (letter === said[j - 1] ? 0 : 1), row[j] + 1, next[j - 1] + 1);
      }
      row = next;
    }
    const wrong = Math.min(...row);
    // The best score, not the longest match, so his first words stay his.
    const score = letters * ECHO_WRONG - wrong;
    if (letters >= ECHO_MIN && score >= 0 && score > bestScore) {
      bestScore = score;
      best = w + 1;
    }
  });
  return best;
}

/** Where Ken's own words start in what the mic heard, or -1 when it heard
 *  nothing of his yet. `aloud` is what the phone said lately, `justTalked`
 *  that it ended a moment ago: its last words are still being written.
 *  `clean`: the mic takes the phone's voice out, so fewer words will do. */
export function ownWordsStart(heard: string, aloud: string, talking: boolean, justTalked = talking, clean = false): number {
  const words = split(heard);
  const mine = words.map(bare);
  const said = split(aloud).map(bare).filter(Boolean);
  const pairs = new Set(said.slice(1).map((w, i) => `${said[i]} ${w}`));
  let start = 0;
  for (let i = 0; i + 1 < mine.length; i += 1) {
    if (pairs.has(`${mine[i]} ${mine[i + 1]}`)) start = i + 2;
  }
  // The last word may be half written: "what stop" of its "what stops" was
  // taken for Ken's stop (December 31, 2026).
  const last = mine.length - 1;
  if (start === last && last > 0 && said.some((w, i) => i > 0 && said[i - 1] === mine[last - 1] && w.startsWith(mine[last]))) {
    start = last + 1;
  }
  start += echoLength(mine.slice(start), said.join(''));
  const rest = words.slice(start);
  const echo = new Set(said);
  // A single word of the phone's may be all that came through.
  const own = rest.filter((w) => bare(w) && !(justTalked && echo.has(bare(w))));
  if (isJustStop(rest.join(' ')) && own.length > 0) return start;
  return own.length >= (talking && !clean ? WORDS_OVER_VOICE : WORDS_QUIET) ? start : -1;
}

export const wordsFrom = (text: string, start: number) => split(text).slice(start).join(' ');
