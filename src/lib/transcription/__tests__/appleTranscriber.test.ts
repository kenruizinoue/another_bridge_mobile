import { ExpoSpeechRecognitionModule } from 'expo-speech-recognition';
import { appleTranscriber } from '../appleTranscriber';

const m = ExpoSpeechRecognitionModule as unknown as Record<'addListener' | 'start' | 'abort', jest.Mock>;
let on: Record<string, ((e?: unknown) => void)[]>;
const emit = (name: string, e?: unknown) => [...(on[name] ?? [])].forEach((f) => f(e));
const flush = () => new Promise((r) => setImmediate(r));

beforeEach(() => {
  jest.clearAllMocks();
  on = {};
  m.addListener.mockImplementation((name: string, f: (e?: unknown) => void) => {
    (on[name] ??= []).push(f);
    return { remove: () => (on[name] = on[name].filter((x) => x !== f)) };
  });
});

async function run() {
  const writing = appleTranscriber.transcribe('file://a.wav', { language: 'en-US' });
  await flush(); // the permission check
  return writing;
}

it('writes the words of a recording', async () => {
  const writing = run();
  await flush();
  emit('start');
  emit('result', { results: [{ transcript: 'hello there' }] });
  emit('end');
  expect(await writing).toBe('hello there');
});

it('is not ended by the mic that was open before it', async () => {
  const writing = run();
  await flush();
  emit('error', { error: 'aborted' }); // the live mic, closing late
  emit('end');
  emit('start');
  emit('result', { results: [{ transcript: 'still here' }] });
  emit('end');
  expect(await writing).toBe('still here');
});

it('gives nothing when the recognizer fails', async () => {
  const writing = run();
  await flush();
  emit('error', { error: 'audio-capture' });
  expect(await writing).toBeNull();
});
