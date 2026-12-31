import { createTranscriptionRouter } from '../router';
import type { Transcriber, TranscriptionEngine } from '../types';

function fake(
  engine: TranscriptionEngine,
  available: boolean,
  text: string | null,
): Transcriber & { transcribe: jest.Mock } {
  return {
    engine,
    isAvailable: jest.fn(async () => available),
    transcribe: jest.fn(async () => text),
  };
}

function makeRouter(
  adapters: Partial<Record<TranscriptionEngine, Transcriber>>,
  preferred: TranscriptionEngine,
) {
  return createTranscriptionRouter({ adapters, getPreference: async () => preferred });
}

it('uses the preferred engine when it succeeds', async () => {
  const apple = fake('apple', true, 'from apple');
  const whisper = fake('whisper', true, 'from whisper');
  const openai = fake('openai', true, 'from openai');
  const router = makeRouter({ apple, whisper, openai }, 'apple');

  expect(await router.transcribe('file://a.wav')).toEqual({
    text: 'from apple',
    engine: 'apple',
  });
  expect(whisper.transcribe).not.toHaveBeenCalled();
  expect(openai.transcribe).not.toHaveBeenCalled();
});

it('skips unavailable engines and falls back in order', async () => {
  const apple = fake('apple', false, 'never');
  const whisper = fake('whisper', true, 'from whisper');
  const openai = fake('openai', true, 'from openai');
  const router = makeRouter({ apple, whisper, openai }, 'apple');

  expect(await router.transcribe('file://a.wav')).toEqual({
    text: 'from whisper',
    engine: 'whisper',
  });
  expect(apple.transcribe).not.toHaveBeenCalled();
});

it('falls back when the preferred engine returns null', async () => {
  const apple = fake('apple', true, null);
  const whisper = fake('whisper', true, null);
  const openai = fake('openai', true, 'cloud text');
  const router = makeRouter({ apple, whisper, openai }, 'apple');

  expect(await router.transcribe('file://a.wav')).toEqual({
    text: 'cloud text',
    engine: 'openai',
  });
});

it('returns a null result when every engine fails', async () => {
  const apple = fake('apple', true, null);
  const whisper = fake('whisper', false, null);
  const openai = fake('openai', false, null);
  const router = makeRouter({ apple, whisper, openai }, 'whisper');

  expect(await router.transcribe('file://a.wav')).toEqual({ text: null, engine: null });
});

it('a non-apple preference goes first', async () => {
  const apple = fake('apple', true, 'from apple');
  const whisper = fake('whisper', true, 'from whisper');
  const openai = fake('openai', true, 'from openai');
  const router = makeRouter({ apple, whisper, openai }, 'openai');

  expect(await router.transcribe('file://a.wav')).toEqual({
    text: 'from openai',
    engine: 'openai',
  });
});

it('Parakeet is tried first when the chosen engine fails', async () => {
  const apple = fake('apple', true, null);
  const parakeet = fake('parakeet', true, 'from parakeet');
  const whisper = fake('whisper', true, 'from whisper');
  const router = makeRouter({ apple, parakeet, whisper }, 'apple');
  expect(await router.transcribe('file://a.wav')).toEqual({ text: 'from parakeet', engine: 'parakeet' });
  expect(whisper.transcribe).not.toHaveBeenCalled();
});

it('when nobody spoke, no other engine makes something up', async () => {
  // December 30, 2026: Ken typed, Parakeet wrote nothing, and Whisper's
  // "[typing sounds]" was sent as his message.
  const whisper = fake('whisper', true, '[typing sounds]');
  const parakeet = fake('parakeet', true, '');
  expect(await makeRouter({ parakeet, whisper }, 'parakeet').transcribe('file://a.wav')).toEqual({ text: null, engine: null });
  expect(whisper.transcribe).not.toHaveBeenCalled();
  expect(await makeRouter({ whisper }, 'whisper').transcribe('file://a.wav')).toEqual({ text: null, engine: null });
});
