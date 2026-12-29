import {
  parseSpeechMarker,
  speechForReply,
  speechParagraphs,
  spokenFallback,
  spokenSendError,
  stripVoiceSuffix,
} from '../speechReply';

const EDIT_REPLY = [
  'I updated the hook and its test.',
  '',
  '```ts',
  'export function useThing() {',
  '  return 42;',
  '}',
  '```',
  '',
  'Changed files: src/hooks/useThing.ts, src/hooks/__tests__/useThing.test.ts',
  '',
  'SPEECH: I fixed the hook and its test, both suites pass now.',
].join('\n');

it('extracts the speech line from a big file-edit reply', () => {
  expect(parseSpeechMarker(EDIT_REPLY)).toBe(
    'I fixed the hook and its test, both suites pass now.',
  );
});

it('uses the last marker when the reply mentions the literal earlier', () => {
  const reply = 'The marker looks like SPEECH: example.\n\nSPEECH: All done here.';
  expect(parseSpeechMarker(reply)).toBe('All done here.');
});

it('returns null when there is no marker', () => {
  expect(parseSpeechMarker('Just a plain reply with code:\n```js\nx\n```')).toBeNull();
});

it('ignores a marker line with empty content', () => {
  expect(parseSpeechMarker('body\nSPEECH:   ')).toBeNull();
});

it('never speaks a marker buried inside a code fence', () => {
  const reply = ['```', 'SPEECH: this is sample code, not a summary', '```'].join('\n');
  expect(parseSpeechMarker(reply)).toBeNull();
});

it('a spoken paragraph at the top runs until the blank line', () => {
  const reply = 'SPEECH: I fixed it. Both suites pass now.\n\n## Details\n\n```ts\nx = 1\n```';
  expect(parseSpeechMarker(reply)).toBe('I fixed it. Both suites pass now.');
});

it('a spoken paragraph can wrap over several lines', () => {
  expect(parseSpeechMarker('SPEECH: The build is done\nand it is on your phone.\n\nMore.')).toBe(
    'The build is done and it is on your phone.',
  );
});

it('a paragraph still streaming is marked incomplete', () => {
  expect(speechParagraphs('SPEECH: Half a sent')).toEqual([{ text: 'Half a sent', complete: false, update: false }]);
  expect(speechParagraphs('SPEECH: Done.\n\nRest')).toEqual([{ text: 'Done.', complete: true, update: false }]);
});

it('without a spoken paragraph it says the plain sentences, never code or formulas', () => {
  const reply = [
    'The cache was stale, so I cleared it.',
    'Run `npm test` to check.',
    'The ratio is x = a / b here.',
    '',
    '- item one',
    '- item two',
    '',
    '```sh',
    'rm -rf cache',
    '```',
    'It works again now.',
  ].join('\n');
  expect(spokenFallback(reply, 0)).toBe(
    'The cache was stale, so I cleared it. It works again now. The rest is on screen.',
  );
});

it('with nothing sayable it points at the screen', () => {
  expect(spokenFallback('```js\nx\n```', 0)).toBe('Done. The reply is on screen.');
  expect(spokenFallback('| a | b |', 3)).toBe('Done. I used 3 tools, and the details are on screen.');
});

it('speechForReply prefers the spoken paragraph', () => {
  expect(speechForReply(EDIT_REPLY, 2)).toBe('I fixed the hook and its test, both suites pass now.');
  expect(speechForReply('No marker here.', 2)).toBe('No marker here.');
});

it('old talk-mode messages show without the voice note', () => {
  const old =
    'run the tests\n\n[voice mode: end your reply with one final line starting with "SPEECH: " containing one or two short spoken sentences that summarize the reply for audio, with no code, no file paths, and no markdown]';
  expect(stripVoiceSuffix(old)).toBe('run the tests');
  expect(stripVoiceSuffix('plain [voice mode] text')).toBe('plain [voice mode] text');
});

it('send errors are said with what to do next', () => {
  expect(spokenSendError('Network request failed')).toMatch(/can't reach the Mac/);
  expect(spokenSendError('401 Unauthorized')).toMatch(/key/);
  expect(spokenSendError('boom')).toMatch(/didn't send/);
});

it('an update is read aloud but never counts as the answer', () => {
  const reply = 'SPEECH UPDATE: Starting now.\n\nReading.\n\nSPEECH: Done.\n\nMore';
  expect(speechParagraphs(reply).map((p) => [p.text, p.update])).toEqual([
    ['Starting now.', true],
    ['Done.', false],
  ]);
  expect(parseSpeechMarker(reply)).toBe('Done.');
  expect(spokenFallback('SPEECH UPDATE: Starting now.\n\nAll tests pass.', 0)).toBe('All tests pass.');
});
