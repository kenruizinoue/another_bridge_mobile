import { canStart, createNeuralSpeaker, segmentize } from '../neuralSpeaker';
import { openerOf, OPENERS } from '../openers';
import type { PlayHandle } from '../remoteSpeaker';

function fakeTts() {
  return {
    initialize: jest.fn(async () => {}),
    deinitialize: jest.fn(),
    generateAndSave: jest.fn(async (_text: string, path: string) => path),
  };
}

// Plays every segment instantly unless told to hang.
function instantPlayer() {
  const played: string[] = [];
  const play = jest.fn((uri: string, onFinish: (r: 'done' | 'stopped' | 'error') => void) => {
    played.push(uri);
    onFinish('done');
    return { stop: jest.fn() } as PlayHandle;
  });
  return { play, played };
}

function speaker(overrides: Parameters<typeof createNeuralSpeaker>[0] = {}) {
  return createNeuralSpeaker({
    tts: fakeTts(),
    play: instantPlayer().play,
    isReady: async () => true,
    paths: () => ({ modelPath: '/m', tokensPath: '/t', dataDirPath: '/d' }),
    getVoiceId: async () => 'lessac-high',
    ensureCacheDir: async () => '/cache/',
    ...overrides,
  });
}

it('segmentize splits long text at sentence boundaries', () => {
  const segs = segmentize(
    'One two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen. ' +
      'Sixteen seventeen eighteen nineteen twenty twentyone twentytwo twentythree twentyfour twentyfive twentysix twentyseven twentyeight twentynine thirty.',
  );
  expect(segs.length).toBeGreaterThan(1);
  expect(segs.join(' ')).toContain('thirty');
});

it('synthesizes each segment and plays them in order', async () => {
  const tts = fakeTts();
  const { play, played } = instantPlayer();
  const s = createNeuralSpeaker({
    tts,
    play,
    isReady: async () => true,
    paths: () => ({ modelPath: '/m', tokensPath: '/t', dataDirPath: '/d' }),
    getVoiceId: async () => 'lessac-high',
    ensureCacheDir: async () => '/cache/',
  });
  expect(await s.speak('Short reply. Nothing fancy.')).toBe('done');
  expect(tts.initialize).toHaveBeenCalledTimes(1);
  expect(tts.generateAndSave).toHaveBeenCalled();
  expect(played.length).toBeGreaterThan(0);
});

it('errors when the voice is not downloaded so the router can fall back', async () => {
  const s = speaker({ isReady: async () => false });
  expect(await s.speak('hello')).toBe('error');
});

it('errors when synthesis fails before anything was spoken', async () => {
  const tts = fakeTts();
  tts.generateAndSave.mockRejectedValue(new Error('engine'));
  const s = speaker({ tts });
  expect(await s.speak('hello there')).toBe('error');
});

it('stop during playback resolves stopped', async () => {
  let finishRef: ((r: 'done' | 'stopped' | 'error') => void) | null = null;
  const play = jest.fn((_uri: string, onFinish: (r: 'done' | 'stopped' | 'error') => void) => {
    finishRef = onFinish;
    return { stop: jest.fn(() => finishRef?.('stopped')) } as PlayHandle;
  });
  const s = speaker({ play });
  const result = s.speak('A reply that keeps playing.');
  await new Promise((r) => setTimeout(r, 10));
  s.stop();
  expect(await result).toBe('stopped');
});

it('re-initializes the engine when the voice changes', async () => {
  const tts = fakeTts();
  let voice = 'lessac-high';
  const s = speaker({ tts, getVoiceId: async () => voice });
  await s.speak('first');
  voice = 'ryan-high';
  await s.speak('second');
  expect(tts.initialize).toHaveBeenCalledTimes(2);
  expect(tts.deinitialize).toHaveBeenCalledTimes(1);
});

it('blank text is done without engine work', async () => {
  const tts = fakeTts();
  const s = speaker({ tts });
  expect(await s.speak('   ')).toBe('done');
  expect(tts.initialize).not.toHaveBeenCalled();
});

it('cuts where a person would breathe, and never leaves a scrap alone', () => {
  expect(
    segmentize(
      'Yes, that line is exactly the place to look. It means Whisper is writing your words and Ryan is the voice you hear. Sure. It is 3.5 seconds.',
    ),
  ).toEqual([
    'Yes, that line is exactly the place to look.',
    'It means Whisper is writing your words and Ryan is the voice you hear. Sure.',
    'It is 3.5 seconds.',
  ]);
  const long = segmentize(
    'You download one in the settings of your iPhone, and it only takes up some storage there, so there is nothing to pay.',
  );
  expect(long).toEqual([
    'You download one in the settings of your iPhone,',
    'and it only takes up some storage there,',
    'so there is nothing to pay.',
  ]);
});

it('starts only when the voice will not run out halfway', () => {
  expect(canStart([40, 80], 0, 10, 0)).toBe(false);
  expect(canStart([40, 80], 1, 10, 0)).toBe(true); // made fast: start at once
  expect(canStart([4, 200], 1, 30, 0)).toBe(false); // "Yes," and then a gap
  expect(canStart([4, 200], 1, 30, 7400)).toBe(true); // nearly made
  expect(canStart([40, 80, 80], 1, 70, 0)).toBe(false); // slower than speech
  expect(canStart([40, 80, 80], 3, 70, 0)).toBe(true); // all made
});

it('with a slow engine there is no gap once it talks', async () => {
  const at: number[] = [];
  const tts = fakeTts();
  tts.generateAndSave.mockImplementation(async (text: string, path: string) => {
    await new Promise((r) => setTimeout(r, text.length * 4));
    at.push(Date.now());
    return path;
  });
  const started: number[] = [];
  const play = jest.fn((_uri: string, onFinish: (r: 'done' | 'stopped' | 'error') => void) => {
    started.push(Date.now());
    setTimeout(() => onFinish('done'), 5);
    return { stop: jest.fn() } as PlayHandle;
  });
  // 4 ms a letter is far faster than speech, so it starts after the first.
  expect(await speaker({ tts, play }).speak('This is the first sentence here. And this is the second one.')).toBe('done');
  expect(play).toHaveBeenCalledTimes(2);
  expect(started[0]).toBeLessThan(at[1]);
});

it('prewarm loads the engine once and speak skips re-init', async () => {
  const tts = fakeTts();
  const s = speaker({ tts });
  await s.prewarm?.();
  expect(tts.initialize).toHaveBeenCalledTimes(1);
  await s.speak('hello there.');
  expect(tts.initialize).toHaveBeenCalledTimes(1);
});

it('prewarm is a no-op when the voice is not downloaded', async () => {
  const tts = fakeTts();
  const s = speaker({ tts, isReady: async () => false });
  await s.prewarm?.();
  expect(tts.initialize).not.toHaveBeenCalled();
});

it('a long first piece is cut at a comma, so the voice starts sooner', () => {
  expect(segmentize('Yes, I found the slow part, and the fix is on its way. It is small, really, so wait a bit.')).toEqual([
    'Yes, I found the slow part,',
    'and the fix is on its way.',
    'It is small, really, so wait a bit.',
  ]);
  // December 30, 2026: the second piece was 94 letters and took 2.9 s.
  expect(
    segmentize("Glad you like it now. That message went out with Apple's words, because Parakeet was still loading after the update, so it waited."),
  ).toEqual([
    'Glad you like it now.',
    "That message went out with Apple's words,",
    'because Parakeet was still loading after the update,',
    'so it waited.',
  ]);
  expect(segmentize('It works fine now, thanks.')).toEqual(['It works fine now, thanks.']);
});

describe('made ahead (1.37.0)', () => {
  const setup = async () => {
    const tts = fakeTts();
    const ends: ((r: 'done' | 'stopped' | 'error') => void)[] = [];
    const play = jest.fn((_uri: string, onFinish: (r: 'done' | 'stopped' | 'error') => void) => {
      ends.push(onFinish);
      return { stop: () => onFinish('stopped') };
    });
    const s = createNeuralSpeaker({
      tts,
      openers: { load: async () => new Map(OPENERS.map((o) => [o, o])), keep: async (_v, _o, f) => f },
      play: play as never,
      isReady: async () => true,
      paths: () => ({ modelPath: 'm', tokensPath: 't', dataDirPath: 'd' }),
      getVoiceId: async () => 'ryan',
      ensureCacheDir: async () => 'file:///cache/',
    });
    await s.prewarm?.();
    const made = () => tts.generateAndSave.mock.calls.map(([text]) => text);
    return { s, ends, play, made };
  };
  const settle = () => new Promise((r) => setTimeout(r, 60));

  it('the next text is made while this one plays, and only once', async () => {
    const { s, ends, play, made } = await setup();
    const first = s.speak('The first one plays.');
    await settle();
    s.prepare?.('The second one comes next.');
    s.prepare?.('The second one comes next.');
    await settle();
    expect(made()).toEqual(['The first one plays.', 'The second one comes next.']);
    ends[0]('done');
    await first;
    const second = s.speak('The second one comes next.');
    await settle();
    expect(play).toHaveBeenCalledTimes(2);
    expect(made()).toHaveLength(2);
    ends[1]('done');
    expect(await second).toBe('done');
  });

  it('stop throws it away, and the same text can be said later', async () => {
    const { s, ends, made } = await setup();
    const first = s.speak('The first one plays.');
    await settle();
    s.prepare?.('The second one comes next.');
    await settle();
    s.stop();
    expect(await first).toBe('stopped');
    const again = s.speak('The second one comes next.');
    await settle();
    expect(made().filter((t) => t.startsWith('The second'))).toHaveLength(2);
    ends[ends.length - 1]('done');
    expect(await again).toBe('done');
  });
});

describe('ready openers and what comes first (1.38.0)', () => {
  const tick = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const setup = (there: string[] = []) => {
    const tts = fakeTts();
    tts.generateAndSave.mockImplementation(async (_text: string, path: string) => {
      await tick(10);
      return path;
    });
    const files = new Map(there.map((o) => [o, `file:///kept/${o}`]));
    const openers = {
      load: jest.fn(async () => new Map(files)),
      keep: jest.fn(async (_v: string, o: string) => `file:///kept/${o}`),
    };
    const played: string[] = [];
    const play = jest.fn((uri: string, onFinish: (r: 'done' | 'stopped' | 'error') => void) => {
      played.push(uri);
      setTimeout(() => onFinish('done'), 5);
      return { stop: jest.fn() } as PlayHandle;
    });
    const s = createNeuralSpeaker({
      tts, play, openers,
      isReady: async () => true,
      paths: () => ({ modelPath: 'm', tokensPath: 't', dataDirPath: 'd' }),
      getVoiceId: async () => 'ryan',
      ensureCacheDir: async () => 'file:///cache/',
    });
    return { s, tts, played, openers, made: () => tts.generateAndSave.mock.calls.map(([text]) => text) };
  };

  it('a kept opener plays without being made', async () => {
    const { s, played, made } = setup(OPENERS);
    await s.prewarm?.();
    await tick(5);
    const onStart = jest.fn();
    expect(await s.speak('Got it. The rest of it comes after.', { onStart })).toBe('done');
    expect(onStart).toHaveBeenCalledTimes(1);
    expect(played[0]).toBe('file:///kept/Got it.');
    expect(made()).toEqual(['The rest of it comes after.']);
  });

  it('the missing ones are made once and kept', async () => {
    const { s, openers, made } = setup(OPENERS.slice(2));
    await s.prewarm?.();
    await tick(80);
    expect(made()).toEqual(OPENERS.slice(0, 2));
    expect(openers.keep).toHaveBeenCalledTimes(2);
    await s.prewarm?.();
    await tick(40);
    expect(made()).toHaveLength(2);
  });

  it('a text prepared too early does not go before the one to be said', async () => {
    const { s, made } = setup(OPENERS);
    await s.prewarm?.();
    s.prepare?.('This long one comes second, after the first.');
    await tick(20);
    await s.speak('The first words are short.');
    await tick(60);
    expect(made()).toEqual(['The first words are short.', 'This long one comes second, after the first.']);
  });

  it('only a whole opener counts', () => {
    expect(openerOf('Got it. Now more')).toBe('Got it.');
    expect(openerOf('I’m on it.')).toBe("I'm on it.");
    expect(openerOf('Got it.5')).toBeNull();
    expect(openerOf('Forgot it. No')).toBeNull();
    expect(segmentize('Good idea. I start now with the phone.')).toEqual(['Good idea.', 'I start now with the phone.']);
  });

  it('a short wait after a sentence is allowed', () => {
    expect(canStart([22, 80], 1, 20, 0)).toBe(false);
    expect(canStart([22, 80], 1, 20, 0, 800)).toBe(true);
  });
});
