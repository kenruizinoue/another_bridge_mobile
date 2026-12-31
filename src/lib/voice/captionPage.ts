// Subtitles that follow the voice (1.27.0): which words show, and which one
// is being said. Pure.

/** About five lines of the bar, over its whole width. */
export const PAGE_CHARS = 165;

export type CaptionPage = { said: string; now: string; rest: string };

/** `at` is the position of the word being said, null before the first. */
export function captionPage(caption: string, at: number | null, size = PAGE_CHARS): CaptionPage {
  const words = [...caption.matchAll(/\S+/g)].map((m) => ({ text: m[0], start: m.index ?? 0 }));
  const pages: (typeof words)[] = [];
  let used = Infinity;
  for (const word of words) {
    if (used + word.text.length > size) {
      pages.push([]);
      used = 0;
    }
    pages[pages.length - 1].push(word);
    used += word.text.length + 1;
  }
  const join = (list: typeof words) => list.map((w) => w.text).join(' ');
  if (at === null) return { said: '', now: '', rest: join(pages[0] ?? []) };
  const current = [...words].reverse().find((w) => w.start <= at) ?? words[0];
  const page = pages.find((p) => p.includes(current)) ?? [];
  const i = page.indexOf(current);
  return { said: join(page.slice(0, i)), now: current?.text ?? '', rest: join(page.slice(i + 1)) };
}
