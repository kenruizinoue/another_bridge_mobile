// Pure Markdown to AST for the chat renderer. A subset that covers what
// Claude writes: headings, bold, italic, strikethrough, inline code,
// links, fenced code, bullet, ordered and task lists (nested by indent),
// block quotes, horizontal rules and GitHub-style tables. ZERO
// dependencies, so the rendering stays monospace and terminal-styled.
// Rendering lives in components/Markdown.tsx; this file has no React
// import on purpose, so the parsing is trivially unit-testable.

// Emphasis tokens keep their raw inner text; the renderer parses it again,
// so `**a `b`**` draws `b` as code inside the bold.
export type InlineToken =
  | { type: 'text'; value: string }
  | { type: 'bold'; value: string }
  | { type: 'italic'; value: string }
  | { type: 'strike'; value: string }
  | { type: 'code'; value: string }
  | { type: 'link'; value: string; url: string };

export type Align = 'left' | 'center' | 'right' | null;

export type Block =
  | { type: 'heading'; level: number; inlines: InlineToken[] }
  | { type: 'paragraph'; inlines: InlineToken[] }
  // A talk-mode reply's "SPEECH:" paragraph, the part read aloud (ticket 38).
  | { type: 'spoken'; inlines: InlineToken[] }
  | { type: 'bullet'; indent: number; checked?: boolean; inlines: InlineToken[] }
  | { type: 'ordered'; indent: number; marker: string; inlines: InlineToken[] }
  | { type: 'code'; lang: string | null; content: string }
  | { type: 'table'; align: Align[]; header: InlineToken[][]; rows: InlineToken[][][] }
  | { type: 'quote'; blocks: Block[] }
  | { type: 'rule' };

// ---------------------------------------------------------------- inline

const ESCAPABLE = /[\\`*_{}[\]()#+\-.!|~<>]/;
// A letter or digit in any cased script, so `_` inside words stays text.
const isWord = (c: string | undefined) =>
  c !== undefined && (/[0-9A-Za-z]/.test(c) || c.toLowerCase() !== c.toUpperCase());
const isSpace = (c: string | undefined) => c === undefined || /\s/.test(c);
const LINK_RE = /^\[([^\]\n]+)\]\(\s*<?([^\s)>]+)>?(?:\s+"[^"]*")?\s*\)/;

// Where the closing run for an emphasis opener of `len` `ch` chars starts,
// or -1. The closer must follow a non-space and be exactly `len` long;
// for `_` it also can't touch a letter on its right (snake_case stays).
function findCloser(line: string, from: number, ch: string, len: number): number {
  const delim = ch.repeat(len);
  for (let j = line.indexOf(delim, from); j !== -1; j = line.indexOf(delim, j + 1)) {
    if (j === from) continue; // empty content
    if (isSpace(line[j - 1])) continue;
    if (line[j - 1] === ch || line[j + len] === ch) continue; // part of a longer run
    if (ch === '_' && isWord(line[j + len])) continue;
    return j;
  }
  return -1;
}

export function parseInline(line: string): InlineToken[] {
  const out: InlineToken[] = [];
  let buf = '';
  const flush = () => {
    if (buf) out.push({ type: 'text', value: buf });
    buf = '';
  };
  let i = 0;
  while (i < line.length) {
    const c = line[i];

    if (c === '\\' && i + 1 < line.length && ESCAPABLE.test(line[i + 1])) {
      buf += line[i + 1];
      i += 2;
      continue;
    }

    if (c === '`') {
      let run = 1;
      while (line[i + run] === '`') run++;
      const ticks = '`'.repeat(run);
      let end = line.indexOf(ticks, i + run);
      while (end !== -1 && line[end + run] === '`') end = line.indexOf(ticks, end + run + 1);
      if (end !== -1) {
        flush();
        let v = line.slice(i + run, end);
        if (v.length > 2 && v.startsWith(' ') && v.endsWith(' ')) v = v.slice(1, -1);
        out.push({ type: 'code', value: v });
        i = end + run;
        continue;
      }
      buf += ticks;
      i += run;
      continue;
    }

    if (c === '[') {
      const m = LINK_RE.exec(line.slice(i));
      if (m) {
        flush();
        out.push({ type: 'link', value: m[1], url: m[2] });
        i += m[0].length;
        continue;
      }
    }

    if (c === '~' && line[i + 1] === '~' && !isSpace(line[i + 2])) {
      const end = findCloser(line, i + 2, '~', 2);
      if (end !== -1) {
        flush();
        out.push({ type: 'strike', value: line.slice(i + 2, end) });
        i = end + 2;
        continue;
      }
    }

    if (c === '*' || c === '_') {
      let run = 1;
      while (line[i + run] === c) run++;
      const opens = !isSpace(line[i + run]) && !(c === '_' && isWord(line[i - 1]));
      if (opens && run <= 3) {
        const end = findCloser(line, i + run, c, run);
        if (end !== -1) {
          flush();
          const inner = line.slice(i + run, end);
          // *** is bold around italic; the renderer parses the inner text.
          if (run === 1) out.push({ type: 'italic', value: inner });
          else if (run === 2) out.push({ type: 'bold', value: inner });
          else out.push({ type: 'bold', value: `${c}${inner}${c}` });
          i = end + run;
          continue;
        }
      }
      buf += c.repeat(run);
      i += run;
      continue;
    }

    buf += c;
    i++;
  }
  flush();
  return out.length ? out : [{ type: 'text', value: line }];
}

// ----------------------------------------------------------------- blocks

const FENCE_OPEN = /^(\s*)(`{3,}|~{3,})\s*([^\s`]*)/;
const HEADING = /^\s{0,3}(#{1,6})\s+(.*?)(?:\s+#+)?\s*$/;
const RULE = /^\s{0,3}([-*_])(?:\s*\1){2,}\s*$/;
const BULLET = /^(\s*)[-*+]\s+(.*)$/;
const ORDERED = /^(\s*)(\d+)[.)]\s+(.*)$/;
const QUOTE = /^\s{0,3}>\s?(.*)$/;
const TASK = /^\[([ xX])\]\s+(.*)$/;
const DELIM_CELL = /^:?-+:?$/;

const indentOf = (spaces: string) => Math.min(4, Math.floor(spaces.replace(/\t/g, '  ').length / 2));

// Cells of a table row. Splits on `|` outside code spans; `\|` stays a
// literal pipe; the outer pipes are optional.
export function splitRow(line: string): string[] {
  const cells: string[] = [];
  let cur = '';
  let inCode = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '\\' && line[i + 1] === '|') {
      cur += '|';
      i++;
    } else if (c === '`') {
      inCode = !inCode;
      cur += c;
    } else if (c === '|' && !inCode) {
      cells.push(cur);
      cur = '';
    } else {
      cur += c;
    }
  }
  cells.push(cur);
  const trimmed = line.trim();
  if (trimmed.startsWith('|') && cells.length > 1 && cells[0].trim() === '') cells.shift();
  if (trimmed.endsWith('|') && !trimmed.endsWith('\\|') && cells.length > 1 && cells[cells.length - 1].trim() === '') cells.pop();
  return cells.map((s) => s.trim());
}

function delimiterAligns(line: string | undefined): Align[] | null {
  if (line === undefined || !line.includes('|')) return null;
  const cells = splitRow(line);
  if (!cells.length || !cells.every((c) => DELIM_CELL.test(c))) return null;
  return cells.map((c) => {
    const l = c.startsWith(':');
    const r = c.endsWith(':');
    return l && r ? 'center' : r ? 'right' : l ? 'left' : null;
  });
}

const isTableStart = (lines: string[], k: number) =>
  lines[k].includes('|') && delimiterAligns(lines[k + 1]) !== null;

function isSpecial(lines: string[], k: number): boolean {
  const l = lines[k];
  return (
    FENCE_OPEN.test(l) ||
    HEADING.test(l) ||
    RULE.test(l) ||
    BULLET.test(l) ||
    ORDERED.test(l) ||
    QUOTE.test(l) ||
    isTableStart(lines, k)
  );
}

const cellInlines = (s: string) => parseInline(s.replace(/<br\s*\/?>/gi, '\n'));

export function parseMarkdown(src: string): Block[] {
  const blocks: Block[] = [];
  const lines = (src ?? '').split('\n');
  let i = 0;

  // Lines that continue a list item: not blank, not a new block.
  const continuation = (): string[] => {
    const more: string[] = [];
    while (i < lines.length && lines[i].trim() !== '' && !isSpecial(lines, i)) {
      more.push(lines[i].trim());
      i++;
    }
    return more;
  };

  while (i < lines.length) {
    const line = lines[i];

    const fence = line.match(FENCE_OPEN);
    if (fence) {
      const [, pad, marks, lang] = fence;
      const close = new RegExp(`^\\s*${marks[0] === '`' ? '`' : '~'}{${marks.length},}\\s*$`);
      const strip = new RegExp(`^ {0,${pad.length}}`);
      const buf: string[] = [];
      i++;
      while (i < lines.length && !close.test(lines[i])) {
        buf.push(lines[i].replace(strip, ''));
        i++;
      }
      i++; // the closing fence
      blocks.push({ type: 'code', lang: lang || null, content: buf.join('\n') });
      continue;
    }

    const heading = line.match(HEADING);
    if (heading) {
      blocks.push({ type: 'heading', level: heading[1].length, inlines: parseInline(heading[2]) });
      i++;
      continue;
    }

    if (RULE.test(line)) {
      blocks.push({ type: 'rule' });
      i++;
      continue;
    }

    if (isTableStart(lines, i)) {
      const align = delimiterAligns(lines[i + 1]) as Align[];
      const head = splitRow(line);
      const cols = Math.max(head.length, align.length);
      const fit = (cells: string[]) =>
        Array.from({ length: cols }, (_, c) => cellInlines(cells[c] ?? ''));
      i += 2;
      const rows: InlineToken[][][] = [];
      while (i < lines.length && lines[i].trim() !== '' && lines[i].includes('|')) {
        rows.push(fit(splitRow(lines[i])));
        i++;
      }
      blocks.push({
        type: 'table',
        align: Array.from({ length: cols }, (_, c) => align[c] ?? null),
        header: fit(head),
        rows,
      });
      continue;
    }

    if (QUOTE.test(line)) {
      const inner: string[] = [];
      let q: RegExpMatchArray | null;
      while (i < lines.length && (q = lines[i].match(QUOTE))) {
        inner.push(q[1]);
        i++;
      }
      blocks.push({ type: 'quote', blocks: parseMarkdown(inner.join('\n')) });
      continue;
    }

    const bullet = line.match(BULLET);
    if (bullet) {
      i++;
      const text = [bullet[2], ...continuation()].join(' ');
      const task = text.match(TASK);
      blocks.push(
        task
          ? { type: 'bullet', indent: indentOf(bullet[1]), checked: task[1] !== ' ', inlines: parseInline(task[2]) }
          : { type: 'bullet', indent: indentOf(bullet[1]), inlines: parseInline(text) },
      );
      continue;
    }

    const ordered = line.match(ORDERED);
    if (ordered) {
      i++;
      const text = [ordered[3], ...continuation()].join(' ');
      blocks.push({ type: 'ordered', indent: indentOf(ordered[1]), marker: `${ordered[2]}.`, inlines: parseInline(text) });
      continue;
    }

    if (line.trim() === '') {
      i++;
      continue;
    }

    // Paragraph: fold consecutive plain lines into one (soft wrap).
    const para: string[] = [line];
    i++;
    while (i < lines.length && lines[i].trim() !== '' && !isSpecial(lines, i)) {
      para.push(lines[i]);
      i++;
    }
    const joined = para.join(' ');
    const spoken = joined.trimStart().match(/^SPEECH(?: UPDATE)?:\s*(.*)$/);
    blocks.push(
      spoken
        ? { type: 'spoken', inlines: parseInline(spoken[1]) }
        : { type: 'paragraph', inlines: parseInline(joined) },
    );
  }

  return blocks;
}

// ------------------------------------------------------------------ tables

// Columns a string takes in a monospace font: CJK and emoji take two.
// Errs wide (a joined emoji counts per part), which only adds space.
// Plain ranges, no \p{...} classes, which the app's JS engine may lack.
const WIDE = new RegExp(
  '[' +
    '\u1100-\u115F\u2E80-\uA4CF\uAC00-\uD7A3\uF900-\uFAFF\uFE30-\uFE4F\uFF00-\uFF60\uFFE0-\uFFE6' +
    // emoji shown as emoji by default inside the BMP (check mark, cross, star, hourglass, sparkles...)
    '\u231A\u231B\u23E9-\u23EC\u23F0\u23F3\u25FD\u25FE\u2614\u2615\u2648-\u2653\u267F\u2693\u26A1' +
    '\u26AA\u26AB\u26BD\u26BE\u26C4\u26C5\u26CE\u26D4\u26EA\u26F2\u26F3\u26F5\u26FA\u26FD\u2705' +
    '\u270A\u270B\u2728\u274C\u274E\u2753-\u2755\u2757\u2795-\u2797\u27B0\u27BF\u2B1B\u2B1C\u2B50\u2B55' +
    '\u{1F004}\u{1F0CF}\u{1F18E}\u{1F191}-\u{1F19A}\u{1F1E6}-\u{1F1FF}\u{1F200}-\u{1FAFF}' +
    ']',
  'u',
);

export function displayWidth(s: string): number {
  let w = 0;
  for (const ch of s) {
    if (ch === '\uFE0F') w += 1; // emoji style asked for: the symbol before it is wide
    else if (ch !== '\u200D') w += WIDE.test(ch) ? 2 : 1;
  }
  return w;
}

const tokensText = (tokens: InlineToken[]) => tokens.map((t) => t.value).join('');

// Each column's width in characters: its longest line, at least
// TABLE_MIN_CHARS, at most TABLE_MAX_CHARS (longer cells wrap).
export const TABLE_MIN_CHARS = 3;
export const TABLE_MAX_CHARS = 28;

export function columnChars(table: Extract<Block, { type: 'table' }>): number[] {
  return table.align.map((_, c) => {
    let widest = TABLE_MIN_CHARS;
    for (const row of [table.header, ...table.rows]) {
      for (const part of tokensText(row[c] ?? []).split('\n')) widest = Math.max(widest, displayWidth(part));
    }
    return Math.min(widest, TABLE_MAX_CHARS);
  });
}

// --------------------------------------------------------------- the cache

// Parsed blocks per text (1.13.0), so a reply row that renders again
// (scrolled back into view, the list refreshed) never parses its text
// again. Bounded: the least recently used text goes first.
export const PARSE_CACHE_MAX = 200;
const parsed = new Map<string, Block[]>();

export function parseMarkdownCached(src: string): Block[] {
  const hit = parsed.get(src);
  if (hit) {
    parsed.delete(src); // most recently used goes last
    parsed.set(src, hit);
    return hit;
  }
  const blocks = parseMarkdown(src);
  parsed.set(src, blocks);
  if (parsed.size > PARSE_CACHE_MAX) {
    const oldest = parsed.keys().next().value;
    if (oldest !== undefined) parsed.delete(oldest);
  }
  return blocks;
}
