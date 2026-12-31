import AsyncStorage from '@react-native-async-storage/async-storage';
import { FLUSH_MS, pendingTrace, resetTrace, startTrace, trace, traced, traceSession, type TraceBatch } from '../trace';

jest.useFakeTimers();
beforeEach(resetTrace);

const tick = (ms: number) => jest.advanceTimersByTimeAsync(ms);

it('sends what happened in one batch, with the chat it belongs to', async () => {
  const send = jest.fn(async (_batch: TraceBatch) => {});
  const stop = startTrace('1.35.0', send);
  await tick(0);
  traceSession('abc');
  trace('talk.send', { text: 'hello', t: 'not the time' });
  await tick(FLUSH_MS + 10);
  expect(send).toHaveBeenCalledTimes(1);
  const batch = send.mock.calls[0][0];
  expect(batch.app).toBe('1.35.0');
  expect(batch.events.map((e) => e.e)).toEqual(['app.start', 'screen', 'talk.send']);
  expect(batch.events[2]).toMatchObject({ s: 'abc', text: 'hello', n: 3 });
  expect(typeof batch.events[2].t).toBe('number');
  expect(pendingTrace()).toEqual([]);
  stop();
});

it('keeps events when the Mac is away, and sends them after the next start', async () => {
  const stop = startTrace('1', jest.fn(async () => Promise.reject(new Error('offline'))));
  await tick(0);
  trace('a');
  await tick(FLUSH_MS + 10);
  stop();
  expect(await AsyncStorage.getItem('trace-pending')).toContain('"e":"a"');
  resetTrace(); // iOS ended the app
  const send = jest.fn(async (_batch: TraceBatch) => {});
  const stopAgain = startTrace('1', send);
  await tick(FLUSH_MS + 10);
  expect(send.mock.calls[0][0].events.map((e) => [e.e, e.kept])).toEqual([['app.start', true], ['a', true], ['app.start', undefined]]);
  stopAgain();
});

it('splits a big backlog and never grows without end', async () => {
  for (let i = 0; i < 2300; i += 1) trace('w', { text: 'x'.repeat(1000) });
  expect(pendingTrace()).toHaveLength(2000);
  const send = jest.fn(async (_batch: TraceBatch) => {});
  const stop = startTrace('1', send);
  await tick(FLUSH_MS + 100);
  expect(Math.max(...send.mock.calls.map(([b]) => JSON.stringify(b).length))).toBeLessThan(60_000);
  expect(pendingTrace()).toEqual([]);
  stop();
});

it('times a job and passes on its result or its error', async () => {
  expect(await traced('write', { engine: 'parakeet' }, async () => 'words')).toBe('words');
  await expect(traced('write', {}, async () => Promise.reject(new Error('no')))).rejects.toThrow('no');
  expect(pendingTrace()).toMatchObject([{ e: 'write', engine: 'parakeet', result: 'words' }, { error: 'no' }]);
});
