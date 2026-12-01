import { createTextThrottle, STREAM_FLUSH_MS } from '../streamThrottle';

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

it('shows the first chunk at once and batches the rest about 10 times a second', () => {
  const publish = jest.fn();
  const buffer = createTextThrottle(publish);

  buffer.push('Hel');
  expect(publish).toHaveBeenCalledTimes(1);
  expect(publish).toHaveBeenLastCalledWith('Hel');

  // 30 chunks within the next 90 ms: nothing new shows yet
  for (let i = 0; i < 30; i++) {
    jest.advanceTimersByTime(3);
    buffer.push('l');
  }
  expect(publish).toHaveBeenCalledTimes(1);

  // they show together at the 100 ms mark
  jest.advanceTimersByTime(STREAM_FLUSH_MS);
  expect(publish).toHaveBeenCalledTimes(2);
  expect(publish).toHaveBeenLastCalledWith('l'.repeat(30));
});

it('never publishes more than once per interval while chunks keep coming', () => {
  const publish = jest.fn();
  const buffer = createTextThrottle(publish);
  for (let ms = 0; ms < 1000; ms += 5) {
    buffer.push('x');
    jest.advanceTimersByTime(5);
  }
  jest.advanceTimersByTime(STREAM_FLUSH_MS);
  expect(publish.mock.calls.length).toBeLessThanOrEqual(11);
  expect(publish.mock.calls.map((c) => c[0]).join('')).toBe('x'.repeat(200)); // nothing lost
});

it('flush shows the waiting text right away (done, drop, Stop)', () => {
  const publish = jest.fn();
  const buffer = createTextThrottle(publish);
  buffer.push('first ');
  buffer.push('second ');
  buffer.push('last');
  expect(publish).toHaveBeenCalledTimes(1);

  buffer.flush();
  expect(publish).toHaveBeenCalledTimes(2);
  expect(publish).toHaveBeenLastCalledWith('second last');

  // nothing left: the timer that was due publishes nothing more
  jest.advanceTimersByTime(STREAM_FLUSH_MS * 2);
  expect(publish).toHaveBeenCalledTimes(2);
  buffer.flush();
  expect(publish).toHaveBeenCalledTimes(2);
});

it('cancel drops the waiting text, and the next stream starts at once', () => {
  const publish = jest.fn();
  const buffer = createTextThrottle(publish);
  buffer.push('old ');
  buffer.push('stale');
  buffer.cancel();
  jest.advanceTimersByTime(STREAM_FLUSH_MS * 2);
  expect(publish).toHaveBeenCalledTimes(1);

  buffer.push('new');
  expect(publish).toHaveBeenLastCalledWith('new');
});

it('ignores empty chunks', () => {
  const publish = jest.fn();
  createTextThrottle(publish).push('');
  expect(publish).not.toHaveBeenCalled();
});
