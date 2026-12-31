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

it('gives null on an error, so another engine can try, and empty text when nobody spoke', async () => {
  const failing = createParakeetTranscriber(model(true), native(jest.fn(async () => Promise.reject(new Error('x')))));
  expect(await failing.transcribe('file://a.wav')).toBeNull();
  const silent = createParakeetTranscriber(model(true), native(jest.fn(async () => '  ')));
  expect(await silent.transcribe('file://a.wav')).toBe('');
});

it('is not available without the native module', async () => {
  const engine = createParakeetTranscriber(model(true), null);
  expect(await engine.isAvailable()).toBe(false);
  expect(await engine.transcribe('file://a.wav')).toBeNull();
});

it('writes a recording that still goes on, one job at a time', async () => {
  const order: string[] = [];
  const job = (name: string) => jest.fn(async () => {
    order.push(`${name} starts`);
    await new Promise((r) => setTimeout(r, 5));
    order.push(`${name} ends`);
    return ` ${name} `;
  });
  const both = { transcribe: job('whole'), transcribeOpen: job('early') } as never;
  const engine = createParakeetTranscriber(model(true), both);
  expect(await Promise.all([engine.draft?.('file://a.wav'), engine.transcribe('file://a.wav')])).toEqual(['early', 'whole']);
  expect(order).toEqual(['early starts', 'early ends', 'whole starts', 'whole ends']);
  // A build made before it was added.
  expect(await createParakeetTranscriber(model(true), native(jest.fn())).draft?.('file://a.wav')).toBeNull();
});
