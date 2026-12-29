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
      { type: 'bullet', indent: 0, inlines: [{ type: 'text', value: 'first' }] },
      { type: 'ordered', indent: 0, marker: '2.', inlines: [{ type: 'text', value: 'second' }] },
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

describe('more of what Claude writes (1.14.1)', () => {
  const { columnChars, displayWidth, splitRow, TABLE_MAX_CHARS } = require('../markdown');
  const text = (value: string) => ({ type: 'text', value });

  it('parses a table with alignment, inline marks and padded short rows', () => {
    const md = '| Name | Size | Note |\n|:--|--:|:-:|\n| **a** | 1 GB | `x` |\n| b | 2 GB |';
    expect(parseMarkdown(md)).toEqual([
      {
        type: 'table',
        align: ['left', 'right', 'center'],
        header: [[text('Name')], [text('Size')], [text('Note')]],
        rows: [
          [[{ type: 'bold', value: 'a' }], [text('1 GB')], [{ type: 'code', value: 'x' }]],
          [[text('b')], [text('2 GB')], [text('')]],
        ],
      },
    ]);
  });

  it('reads tables without outer pipes, with escaped pipes and pipes in code', () => {
    const [table] = parseMarkdown('a | b\n--- | ---\n`x|y` | c \\| d');
    expect(table).toMatchObject({
      type: 'table',
      align: [null, null],
      rows: [[[{ type: 'code', value: 'x|y' }], [text('c | d')]]],
    });
  });

  it('lets a table interrupt a paragraph and ends it at a blank line', () => {
    const blocks = parseMarkdown('Here it is:\n| a | b |\n|---|---|\n| 1 | 2 |\n\nafter');
    expect(blocks.map((b) => b.type)).toEqual(['paragraph', 'table', 'paragraph']);
    expect(blocks[1]).toMatchObject({ rows: [[[text('1')], [text('2')]]] });
  });

  it('keeps a lone line with pipes as text when no delimiter row follows', () => {
    expect(parseMarkdown('a | b\nnext')).toEqual([{ type: 'paragraph', inlines: [text('a | b next')] }]);
  });

  it('splits rows on unescaped pipes outside code', () => {
    expect(splitRow('| a | `b|c` | d \\| e |')).toEqual(['a', '`b|c`', 'd | e']);
  });

  it('turns ---, *** and ___ into rules, never list items', () => {
    for (const r of ['---', '***', '___', '- - -', '  * * *']) {
      expect(parseMarkdown(`above\n${r}\nbelow`).map((b) => b.type)).toEqual(['paragraph', 'rule', 'paragraph']);
    }
  });

  it('parses block quotes with markdown inside', () => {
    expect(parseMarkdown('> **Note** here\n> - item')).toEqual([
      {
        type: 'quote',
        blocks: [
          { type: 'paragraph', inlines: [{ type: 'bold', value: 'Note' }, text(' here')] },
          { type: 'bullet', indent: 0, inlines: [text('item')] },
        ],
      },
    ]);
  });

  it('keeps list nesting, task boxes, and folds continuation lines into the item', () => {
    expect(parseMarkdown('- top\n  - child\n    more of child\n- [x] done\n- [ ] todo\n1. one\n   wrapped')).toEqual([
      { type: 'bullet', indent: 0, inlines: [text('top')] },
      { type: 'bullet', indent: 1, inlines: [text('child more of child')] },
      { type: 'bullet', indent: 0, checked: true, inlines: [text('done')] },
      { type: 'bullet', indent: 0, checked: false, inlines: [text('todo')] },
      { type: 'ordered', indent: 0, marker: '1.', inlines: [text('one wrapped')] },
    ]);
  });

  it('parses underscore emphasis but leaves snake_case and file names alone', () => {
    expect(parseInline('__bold__ and _it_ in snake_case_name and ~/agent_outputs/a_b.mp4')).toEqual([
      { type: 'bold', value: 'bold' },
      text(' and '),
      { type: 'italic', value: 'it' },
      text(' in snake_case_name and ~/agent_outputs/a_b.mp4'),
    ]);
  });

  it('parses strikethrough, links, bold italic and escapes', () => {
    expect(parseInline('~~old~~ [docs](https://x.dev/a) ***both*** \\*not\\*')).toEqual([
      { type: 'strike', value: 'old' },
      text(' '),
      { type: 'link', value: 'docs', url: 'https://x.dev/a' },
      text(' '),
      { type: 'bold', value: '*both*' },
      text(' *not*'),
    ]);
  });

  it('does not read math or lone stars as emphasis', () => {
    expect(parseInline('5 * 3 * 2 and a ** b')).toEqual([text('5 * 3 * 2 and a ** b')]);
  });

  it('keeps code inside bold for the renderer to parse', () => {
    expect(parseInline('**see `x.py`**')).toEqual([{ type: 'bold', value: 'see `x.py`' }]);
    expect(parseInline('see `x.py`')).toEqual([text('see '), { type: 'code', value: 'x.py' }]);
  });

  it('handles tilde fences, languages with symbols, indented fences and longer fences', () => {
    expect(parseMarkdown('~~~c++\nint a;\n~~~')).toEqual([{ type: 'code', lang: 'c++', content: 'int a;' }]);
    expect(parseMarkdown('1. step\n   ```sh\n   ls -la\n   ```')).toEqual([
      { type: 'ordered', indent: 0, marker: '1.', inlines: [text('step')] },
      { type: 'code', lang: 'sh', content: 'ls -la' },
    ]);
    expect(parseMarkdown('````md\n```\ninner\n```\n````')).toEqual([
      { type: 'code', lang: 'md', content: '```\ninner\n```' },
    ]);
  });

  it('drops closing hashes from headings', () => {
    expect(parseMarkdown('## Title ##')).toEqual([{ type: 'heading', level: 2, inlines: [text('Title')] }]);
  });

  it('measures columns in monospace characters, wide characters as two', () => {
    expect(displayWidth('abc')).toBe(3);
    expect(displayWidth('日本')).toBe(4);
    expect(displayWidth('ok ✅')).toBe(5);
    const [table] = parseMarkdown(`| a | long |\n|---|---|\n| 日本語 | ${'x'.repeat(60)} |\n| line<br>two | y |`);
    expect(columnChars(table)).toEqual([6, TABLE_MAX_CHARS]);
  });
});

describe('talk mode (ticket 38)', () => {
  it('a SPEECH paragraph becomes its own spoken block', () => {
    expect(parseMarkdown('SPEECH: All done.\nIt works.\n\nThe details.')).toEqual([
      { type: 'spoken', inlines: [{ type: 'text', value: 'All done. It works.' }] },
      { type: 'paragraph', inlines: [{ type: 'text', value: 'The details.' }] },
    ]);
  });

  it('SPEECH in the middle of a line stays plain text', () => {
    expect(parseMarkdown('The marker is SPEECH: here.')[0].type).toBe('paragraph');
  });
});
