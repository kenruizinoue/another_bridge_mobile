import { ExpoSpeechRecognitionModule } from 'expo-speech-recognition';
import { dbFromVolume, FINAL_WAIT_MS, START_WAIT_MS, startLive } from '../liveCapture';

jest.useFakeTimers();
const m = ExpoSpeechRecognitionModule as unknown as Record<'addListener' | 'start' | 'stop' | 'abort', jest.Mock>;
let on: Record<string, ((e?: unknown) => void)[]>;
const emit = (name: string, e?: unknown) => [...(on[name] ?? [])].forEach((f) => f(e));
const result = (transcript: string, isFinal = false) => emit('result', { isFinal, results: [{ transcript }] });

beforeEach(() => {
  jest.clearAllMocks();
  on = {};
  m.addListener.mockImplementation((name: string, f: (e?: unknown) => void) => {
    (on[name] ??= []).push(f);
    return { remove: () => (on[name] = on[name].filter((x) => x !== f)) };
  });
});

async function open() {
  const handlers = { onText: jest.fn(), onEnded: jest.fn() };
  const started = startLive('en-US', handlers);
  emit('end'); // the turn before, closing late
  emit('start');
  emit('audiostart', { uri: 'file://a.wav' });
  return { handlers, capture: await started };
}

it('gives the words while talking, and all of them at the end', async () => {
  const { handlers, capture } = await open();
  emit('volumechange', { value: 10 });
  expect(capture.level()).toBe(0);
  result('hello');
  expect(handlers.onText).toHaveBeenLastCalledWith('hello');
  const stopped = capture.stop();
  result('hello there', true);
  emit('end');
  expect(await stopped).toEqual({ text: 'hello there', uri: 'file://a.wav' });
  expect(handlers.onEnded).not.toHaveBeenCalled();
});

it('does not wait forever for the last words', async () => {
  const { capture } = await open();
  result('hello');
  const stopped = capture.stop();
  await jest.advanceTimersByTimeAsync(FINAL_WAIT_MS);
  expect((await stopped).text).toBe('hello');
  expect(m.abort).toHaveBeenCalled();
});

it('says when it ended by itself', async () => {
  const { handlers } = await open();
  emit('error', { error: 'no-speech' });
  emit('end');
  expect(handlers.onEnded).toHaveBeenCalledWith('no-speech');
});

it('refuses when the mic does not open', async () => {
  const handlers = { onText: jest.fn(), onEnded: jest.fn() };
  const failed = startLive('en-US', handlers);
  emit('error', { error: 'audio-capture' });
  await expect(failed).rejects.toThrow('audio-capture');
  const slow = startLive('en-US', handlers);
  const check = expect(slow).rejects.toThrow('too long');
  await jest.advanceTimersByTimeAsync(START_WAIT_MS);
  await check;
});

it('opens even when the turn before says "aborted" late', async () => {
  const started = startLive('en-US', { onText: jest.fn(), onEnded: jest.fn() });
  emit('error', { error: 'aborted' });
  emit('start');
  expect(await started).toBeDefined();
});

it('reads the level', () => {
  expect(dbFromVolume(-2)).toBe(-60);
  expect(dbFromVolume(4)).toBe(-30);
});

it("over the phone's voice it cancels the echo and records nothing", () => {
  void startLive('en-US', { onText: jest.fn(), onEnded: jest.fn() }, { overVoice: true }).catch(() => {});
  const asked = m.start.mock.calls[0][0];
  expect(asked.iosVoiceProcessingEnabled).toBe(true);
  expect(asked.recordingOptions).toBeUndefined();
});
