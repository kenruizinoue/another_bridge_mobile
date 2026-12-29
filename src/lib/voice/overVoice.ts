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

/** Where Ken's own words start in what the mic heard, or -1 when it heard
 *  nothing of his yet. `aloud` is what the phone said lately. */
export function ownWordsStart(heard: string, aloud: string, talking: boolean): number {
  const words = split(heard);
  const mine = words.map(bare);
  const said = split(aloud).map(bare).filter(Boolean);
  const pairs = new Set(said.slice(1).map((w, i) => `${said[i]} ${w}`));
  let start = 0;
  for (let i = 0; i + 1 < mine.length; i += 1) {
    if (pairs.has(`${mine[i]} ${mine[i + 1]}`)) start = i + 2;
  }
  const rest = words.slice(start);
  const echo = new Set(said);
  // A single word of the phone's may be all that came through.
  const own = rest.filter((w) => bare(w) && !(talking && echo.has(bare(w))));
  if (isJustStop(rest.join(' ')) && own.length > 0) return start;
  return own.length >= (talking ? WORDS_OVER_VOICE : WORDS_QUIET) ? start : -1;
}

export const wordsFrom = (text: string, start: number) => split(text).slice(start).join(' ');
