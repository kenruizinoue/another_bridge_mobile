import { act, renderHook } from '@testing-library/react-native';
import { download, useDownloads } from '../downloads';

it('runs once however often it is asked for, and shows its progress', async () => {
  const { result } = await renderHook(() => useDownloads());
  let progress: (f: number) => void = () => {};
  let finish: (ok: boolean) => void = () => {};
  const run = jest.fn((p: (f: number) => void) => {
    progress = p;
    return new Promise<boolean>((r) => (finish = r));
  });
  let first: Promise<boolean> | undefined;
  await act(async () => {
    first = download('a', run);
    void download('a', run);
  });
  expect(run).toHaveBeenCalledTimes(1);
  await act(async () => progress(0.5));
  expect(result.current.a).toEqual({ fraction: 0.5, state: 'running' });
  await act(async () => finish(true));
  expect(await first).toBe(true);
  expect(result.current.a).toBeUndefined();
});

it('keeps a failure on show until the next try', async () => {
  const { result } = await renderHook(() => useDownloads());
  await act(async () => void (await download('b', async () => Promise.reject(new Error('offline')))));
  expect(result.current.b?.state).toBe('failed');
  await act(async () => void (await download('b', async () => true)));
  expect(result.current.b).toBeUndefined();
});
