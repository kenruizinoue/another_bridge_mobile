import { createStreamReader, extractSpeakableSentences } from '../streamReader';

it('speaks only the SPEECH paragraph, never the screen text or code', () => {
  const text = 'Checking the logs now.\n\nSPEECH: Found it. The cache was stale.\n\n```js\nconst x = 1.\n```\nMore detail here.';
  expect(extractSpeakableSentences(text)).toEqual(['Found it.', 'The cache was stale.']);
});

it('waits for the unfinished end of a paragraph that is still streaming', () => {
  expect(extractSpeakableSentences('SPEECH: Found it. The cache was st')).toEqual(['Found it.']);
  expect(extractSpeakableSentences('SPEECH: Found it. The cache was stale', true)).toEqual([
    'Found it.',
    'The cache was stale',
  ]);
});

it('a decimal number is not a sentence end', () => {
  expect(extractSpeakableSentences('SPEECH: It took 3.5 seconds. Done.\n\n')).toEqual([
    'It took 3.5 seconds.',
    'Done.',
  ]);
  // "3." at the very end may still become "3.5": it waits.
  expect(extractSpeakableSentences('SPEECH: It took 3.')).toEqual([]);
});

it('strips markdown noise from spoken sentences', () => {
  expect(extractSpeakableSentences('SPEECH: The **bold** fix works.\n\n')).toEqual(['The bold fix works.']);
});

function fakeSpeak() {
  const spoken: string[] = [];
  const speak = jest.fn(async (s: string) => {
    spoken.push(s);
    return 'done' as const;
  });
  return { speak, spoken };
}

it('queues new sentences incrementally and speaks them in order', async () => {
  const { speak, spoken } = fakeSpeak();
  const reader = createStreamReader(speak);
  reader.update('SPEECH: Hello there.');
  reader.update('SPEECH: Hello there. Second sen');
  reader.update('SPEECH: Hello there. Second sentence done. Third');
  await reader.drain();
  expect(spoken).toEqual(['Hello there.', 'Second sentence done.']);
  expect(reader.spoke()).toBe(true);
});

it('never re-speaks sentences already queued', async () => {
  const { speak } = fakeSpeak();
  const reader = createStreamReader(speak);
  reader.update('SPEECH: One done. Two done.\n\n');
  reader.update('SPEECH: One done. Two done.\n\n');
  await reader.drain();
  expect(speak).toHaveBeenCalledTimes(2);
});

it('cancel stops future sentences from being spoken', async () => {
  const { speak, spoken } = fakeSpeak();
  const reader = createStreamReader(speak);
  reader.update('SPEECH: First one done.');
  reader.cancel();
  reader.update('SPEECH: First one done. Second one done.');
  await reader.drain();
  expect(spoken).toEqual([]);
});

it('reset starts a clean turn', async () => {
  const { speak, spoken } = fakeSpeak();
  const reader = createStreamReader(speak);
  reader.update('SPEECH: Old turn sentence.', true);
  await reader.drain();
  reader.reset();
  reader.update('SPEECH: New turn sentence.', true);
  await reader.drain();
  expect(spoken).toEqual(['Old turn sentence.', 'New turn sentence.']);
});

it('announcements are spoken in order but do not count as the reply', async () => {
  const { speak, spoken } = fakeSpeak();
  const captions: (string | null)[] = [];
  const reader = createStreamReader(speak, (c) => captions.push(c));
  reader.announce("It's queued.");
  await reader.drain();
  expect(spoken).toEqual(["It's queued."]);
  expect(reader.spoke()).toBe(false);
  expect(captions).toEqual(["It's queued.", null]);
  reader.update('SPEECH: Now the answer.', true);
  await reader.drain();
  expect(reader.spoke()).toBe(true);
});

it('hush drops what is queued, and later sentences are read', async () => {
  const said: string[] = [];
  let finish: () => void = () => {};
  const reader = createStreamReader((s) => {
    said.push(s);
    return new Promise((r) => (finish = () => r('stopped')));
  });
  reader.update('SPEECH: One. Two. Th');
  await Promise.resolve();
  reader.hush();
  finish();
  reader.update('SPEECH: One. Two. Three. x');
  await new Promise((r) => setTimeout(r, 0));
  expect(said).toEqual(['One.', 'Three.']);
});

it('an announcement that is old news by its turn is left out', async () => {
  // December 30, 2026: the same question was said 15 times, also after it was
  // answered, because each one had queued up.
  const said: string[] = [];
  let open = true;
  const reader = createStreamReader(async (s) => {
    said.push(s);
    open = false; // answered while the first one is said
    return 'done';
  });
  for (let i = 0; i < 5; i += 1) reader.announce(`Claude asks ${i}`, () => open);
  await reader.drain();
  expect(said).toEqual(['Claude asks 0']);
});

it('what comes next is prepared while the one before is said, the first is not', async () => {
  const prepared: string[] = [];
  const reader = createStreamReader(async () => 'done', () => {}, (s) => prepared.push(s));
  reader.announce('One.');
  reader.announce('Two.');
  await reader.drain();
  reader.announce('Three.');
  await reader.drain();
  expect(prepared).toEqual(['Two.']);
});
