import type { ParakeetNative } from '../../../../modules/parakeet';
import { ParakeetModel } from '../parakeetModel';

function fakeNative(overrides: Partial<ParakeetNative> = {}): ParakeetNative {
  return {
    isDownloaded: jest.fn(() => false),
    download: jest.fn(async () => {}),
    transcribe: jest.fn(async () => ''),
    remove: jest.fn(async () => {}),
    addListener: jest.fn(() => ({ remove: jest.fn() })),
    ...overrides,
  };
}

it('is ready when the model is on the phone, without downloading', async () => {
  const native = fakeNative({ isDownloaded: jest.fn(() => true) });
  const model = new ParakeetModel(native);
  expect(await model.isReady()).toBe(true);
  expect(model.getState()).toBe('ready');
  expect(await model.ensureReady()).toBe(true);
  expect(native.download).not.toHaveBeenCalled();
});

it('downloads once with progress and becomes ready', async () => {
  let there = false;
  let report: (event: { fraction: number }) => void = () => {};
  const remove = jest.fn();
  const native = fakeNative({
    isDownloaded: jest.fn(() => there),
    addListener: jest.fn((_name, listener) => {
      report = listener;
      return { remove };
    }),
    download: jest.fn(async () => {
      report({ fraction: 0.5 });
      there = true;
    }),
  });
  const model = new ParakeetModel(native);
  const progress: number[] = [];
  expect(await model.ensureReady((f) => progress.push(f))).toBe(true);
  expect(progress).toEqual([0.5]);
  expect(model.getState()).toBe('ready');
  expect(remove).toHaveBeenCalled();
});

it('a failed download leaves state error and isReady false', async () => {
  const native = fakeNative({ download: jest.fn(async () => Promise.reject(new Error('offline'))) });
  const model = new ParakeetModel(native);
  expect(await model.ensureReady()).toBe(false);
  expect(model.getState()).toBe('error');
  expect(await model.isReady()).toBe(false);
});

it('a build without the native module is never ready', async () => {
  const model = new ParakeetModel(null);
  expect(model.supported).toBe(false);
  expect(await model.isReady()).toBe(false);
  expect(await model.ensureReady()).toBe(false);
  expect(model.getState()).toBe('error');
});

it('removing the model makes it not downloaded', async () => {
  const native = fakeNative({ isDownloaded: jest.fn(() => true) });
  const model = new ParakeetModel(native);
  await model.isReady();
  await model.remove();
  expect(native.remove).toHaveBeenCalled();
  expect(model.getState()).toBe('not-downloaded');
});
