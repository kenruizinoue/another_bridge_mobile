import { Platform } from 'react-native';
import { createParakeetTranscriber } from '../parakeetTranscriber';
import type { ParakeetModel } from '../parakeetModel';

const model = (ready: boolean) => ({ isReady: jest.fn(async () => ready) }) as unknown as ParakeetModel;
const native = (transcribe: jest.Mock) => ({ transcribe }) as never;

beforeEach(() => {
  Platform.OS = 'ios';
});

it('writes a recording down with the model on the phone', async () => {
  const transcribe = jest.fn(async () => '  Hello from Parakeet. ');
  const engine = createParakeetTranscriber(model(true), native(transcribe));
  expect(engine.engine).toBe('parakeet');
  expect(await engine.isAvailable()).toBe(true);
  expect(await engine.transcribe('file://a.wav')).toBe('Hello from Parakeet.');
  expect(transcribe).toHaveBeenCalledWith('file://a.wav');
});

it('is skipped until its model is downloaded', async () => {
  const transcribe = jest.fn();
  const engine = createParakeetTranscriber(model(false), native(transcribe));
  expect(await engine.isAvailable()).toBe(false);
  expect(await engine.transcribe('file://a.wav')).toBeNull();
  expect(transcribe).not.toHaveBeenCalled();
});

it('gives nothing on an error or empty text, so another engine can try', async () => {
  const failing = createParakeetTranscriber(model(true), native(jest.fn(async () => Promise.reject(new Error('x')))));
  expect(await failing.transcribe('file://a.wav')).toBeNull();
  const silent = createParakeetTranscriber(model(true), native(jest.fn(async () => '  ')));
  expect(await silent.transcribe('file://a.wav')).toBeNull();
});

it('is not available without the native module', async () => {
  const engine = createParakeetTranscriber(model(true), null);
  expect(await engine.isAvailable()).toBe(false);
  expect(await engine.transcribe('file://a.wav')).toBeNull();
});
