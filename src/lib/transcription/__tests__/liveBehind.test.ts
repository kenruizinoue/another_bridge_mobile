import { ExpoSpeechRecognitionModule } from 'expo-speech-recognition';
import { micNative } from '../../../../modules/mic';
import { configureTalkAudioSession } from '../recording';
import { startLive } from '../liveCapture';

jest.mock('../../../../modules/mic', () => ({
  micNative: { held: jest.fn(() => true), start: jest.fn(), stop: jest.fn(), abort: jest.fn(), addListener: jest.fn(), arm: jest.fn() },
}));
const mic = micNative as unknown as Record<'held' | 'start' | 'stop' | 'abort' | 'addListener', jest.Mock>;
const expo = ExpoSpeechRecognitionModule as unknown as Record<'start' | 'setCategoryIOS', jest.Mock>;
let on: Record<string, ((e?: unknown) => void)[]> = {};
const emit = (name: string, e?: unknown) => [...(on[name] ?? [])].forEach((f) => f(e));

beforeEach(() => {
  jest.clearAllMocks();
  on = {};
  mic.held.mockReturnValue(true);
  mic.addListener.mockImplementation((name: string, f: (e?: unknown) => void) => {
    (on[name] ??= []).push(f);
    return { remove: () => (on[name] = on[name].filter((x) => x !== f)) };
  });
  mic.start.mockImplementation(() => {
    emit('start');
    emit('audiostart', { uri: 'file://b.wav' });
  });
});

it('every turn uses the one open mic, and the audio is left alone', async () => {
  await configureTalkAudioSession();
  const onText = jest.fn();
  const capture = await startLive('en-US', { onText, onEnded: jest.fn() });
  expect(mic.start).toHaveBeenCalledWith('en-US', true);
  emit('result', { isFinal: false, results: [{ transcript: 'hello' }] });
  expect(onText).toHaveBeenLastCalledWith('hello');
  mic.stop.mockImplementation(() => emit('end'));
  expect(await capture.stop()).toEqual({ text: 'hello', uri: 'file://b.wav' });
  await startLive('en-US', { onText, onEnded: jest.fn() }, { overVoice: true });
  expect(mic.start).toHaveBeenLastCalledWith('en-US', false);
  expect(expo.start).not.toHaveBeenCalled();
  expect(expo.setCategoryIOS).not.toHaveBeenCalled();
});

it('without it, every turn has its own', async () => {
  mic.held.mockReturnValue(false);
  void startLive('en-US', { onText: jest.fn(), onEnded: jest.fn() }).catch(() => {});
  await new Promise((r) => setTimeout(r, 10));
  expect(expo.start).toHaveBeenCalled();
  expect(mic.start).not.toHaveBeenCalled();
});
