import { parseInline, parseMarkdown } from '../markdown';

describe('parseInline', () => {
  it('returns a single text token for plain text', () => {
    expect(parseInline('hello world')).toEqual([{ type: 'text', value: 'hello world' }]);
  });

  it('tokenizes bold, italic, and inline code', () => {
    expect(parseInline('a **b** *c* `d`')).toEqual([
      { type: 'text', value: 'a ' },
      { type: 'bold', value: 'b' },
      { type: 'text', value: ' ' },
      { type: 'italic', value: 'c' },
      { type: 'text', value: ' ' },
      { type: 'code', value: 'd' },
    ]);
  });

  it('lets code spans win over emphasis markers inside them', () => {
    expect(parseInline('`a * b`')).toEqual([{ type: 'code', value: 'a * b' }]);
  });

  it('keeps trailing text after the last token', () => {
    expect(parseInline('**x** end')).toEqual([
      { type: 'bold', value: 'x' },
      { type: 'text', value: ' end' },
    ]);
  });
});

describe('parseMarkdown', () => {
  it('parses headings with level', () => {
    expect(parseMarkdown('## Title')).toEqual([
      { type: 'heading', level: 2, inlines: [{ type: 'text', value: 'Title' }] },
    ]);
  });

  it('folds consecutive plain lines into one paragraph (soft wrap)', () => {
    const blocks = parseMarkdown('line one\nline two');
    expect(blocks).toHaveLength(1);
    expect(blocks[0]).toEqual({
      type: 'paragraph',
      inlines: [{ type: 'text', value: 'line one line two' }],
    });
  });

  it('splits paragraphs on blank lines', () => {
    expect(parseMarkdown('a\n\nb')).toHaveLength(2);
  });

  it('parses bullet and ordered list items', () => {
    expect(parseMarkdown('- first\n2) second')).toEqual([
      { type: 'bullet', inlines: [{ type: 'text', value: 'first' }] },
      { type: 'ordered', marker: '2.', inlines: [{ type: 'text', value: 'second' }] },
    ]);
  });

  it('captures fenced code blocks verbatim with language', () => {
    const blocks = parseMarkdown('```py\nx = 1\n**not bold**\n```');
    expect(blocks).toEqual([{ type: 'code', lang: 'py', content: 'x = 1\n**not bold**' }]);
  });

  it('handles an unterminated fence without hanging', () => {
    expect(parseMarkdown('```\nabc')).toEqual([{ type: 'code', lang: null, content: 'abc' }]);
  });

  it('returns no blocks for empty input', () => {
    expect(parseMarkdown('')).toEqual([]);
  });
});

describe('parseMarkdownCached (1.13.0)', () => {
  const { parseMarkdownCached, PARSE_CACHE_MAX } = require('../markdown');

  it('parses a text once and returns the same blocks after', () => {
    const first = parseMarkdownCached('**cached** reply');
    expect(first).toEqual(parseMarkdown('**cached** reply'));
    expect(parseMarkdownCached('**cached** reply')).toBe(first);
  });

  it('forgets the least recently used text past its bound', () => {
    const kept = parseMarkdownCached('kept text');
    let firstFiller: unknown;
    for (let i = 0; i < PARSE_CACHE_MAX; i++) {
      const blocks = parseMarkdownCached(`filler ${i}`);
      if (i === 0) firstFiller = blocks;
      if (i === PARSE_CACHE_MAX / 2) parseMarkdownCached('kept text'); // used again, so recent
    }
    // the oldest filler was dropped, so it is parsed again
    const again = parseMarkdownCached('filler 0');
    expect(again).not.toBe(firstFiller);
    expect(again).toEqual(parseMarkdown('filler 0'));
    // the text used again in the middle stayed
    expect(parseMarkdownCached('kept text')).toBe(kept);
  });
});
