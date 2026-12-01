// 1.13.0: catch-up with `after` and merge by index, the chat kept on the
// phone, and batched streaming, with the API module mocked at the seam.
import { act, renderHook, waitFor } from '@testing-library/react-native';
import useChatSession from '../useChatSession';
import {
  attachResumeStream,
  fetchMessages,
  resumeSessionStream,
  resumeStatus,
  type ResumeStatus,
  type StreamHandlers,
} from '../../api/sessions';
import type { MessagesPage, Turn } from '../../api/types';
import { clearMemoryCache, loadCachedChat, saveCachedChat } from '../../lib/localCache';

jest.mock('../../api/sessions', () => ({
  attachResumeStream: jest.fn(),
  enqueueResume: jest.fn(),
  fetchMessages: jest.fn(),
  releaseQueue: jest.fn(),
  resumeSessionStream: jest.fn(),
  resumeStatus: jest.fn(),
}));

const fetchMessagesMock = fetchMessages as jest.MockedFunction<typeof fetchMessages>;
const resumeStatusMock = resumeStatus as jest.MockedFunction<typeof resumeStatus>;
const streamMock = resumeSessionStream as jest.MockedFunction<typeof resumeSessionStream>;
const attachMock = attachResumeStream as jest.MockedFunction<typeof attachResumeStream>;

const turn = (index: number, text = `turn ${index}`): Turn => ({
  index,
  uuid: `u${index}`,
  role: index % 2 ? 'assistant' : 'user',
  text,
  tool_calls: 0,
  tools: [],
  timestamp: null,
});

// Newest-first turns from `newest` down to `oldest`.
const range = (newest: number, oldest: number) =>
  Array.from({ length: newest - oldest + 1 }, (_, i) => turn(newest - i));

// As the bridge sends it: index = position from the start.
const page = (messages: Turn[], after?: number): MessagesPage => {
  const oldest = messages.length ? messages[messages.length - 1].index : 0;
  return {
    messages,
    total: messages.length ? messages[0].index + 1 : 0,
    has_more: oldest > 0,
    next_before: oldest > 0 ? oldest : null,
    ...(after !== undefined && { after }),
  };
};

const idleStatus: ResumeStatus = { running: false, started_at: null, queued: [], queue_count: 0 };

function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

beforeEach(() => {
  jest.clearAllMocks();
  resumeStatusMock.mockResolvedValue(idleStatus);
  streamMock.mockReturnValue(() => {});
  attachMock.mockReturnValue(() => {});
});

async function open(first: MessagesPage) {
  fetchMessagesMock.mockResolvedValue(first);
  const hook = await renderHook(() => useChatSession('sid'));
  await waitFor(() => expect(hook.result.current.loading).toBe(false));
  return hook;
}

async function refreshWith(hook: Awaited<ReturnType<typeof open>>, next: MessagesPage) {
  fetchMessagesMock.mockResolvedValue(next);
  await act(async () => {
    await hook.result.current.refresh();
  });
}

describe('catch-up with after (bridge ticket 35)', () => {
  it('asks only for the turns after the newest one on screen', async () => {
    const hook = await open(page(range(59, 10)));
    await refreshWith(hook, page([], 59));
    expect(fetchMessagesMock).toHaveBeenLastCalledWith('sid', null, 50, 59, true);
  });

  it('asks for the latest page when the chat has no turns yet', async () => {
    const hook = await open(page([]));
    await refreshWith(hook, page([]));
    expect(fetchMessagesMock).toHaveBeenLastCalledWith('sid', null, 50, null, true);
  });

  it('nothing newer: the list stays the very same', async () => {
    const hook = await open(page(range(59, 10)));
    const before = hook.result.current.turns;
    await refreshWith(hook, page([], 59));
    expect(hook.result.current.turns).toBe(before);
    expect(hook.result.current.hasMore).toBe(true);
  });

  it('new turns right after the screen merge in, the rows on screen keep their objects', async () => {
    const hook = await open(page(range(59, 10)));
    const before = hook.result.current.turns;
    await refreshWith(hook, page(range(61, 60), 59));

    const after = hook.result.current.turns;
    expect(after.map((t) => t.index)).toEqual(range(61, 10).map((t) => t.index));
    before.forEach((t, i) => expect(after[i + 2]).toBe(t));
    expect(hook.result.current.hasMore).toBe(true);

    // loadOlder still continues from the oldest turn on screen
    fetchMessagesMock.mockResolvedValue(page(range(9, 0)));
    await act(async () => {
      await hook.result.current.loadOlder();
    });
    expect(fetchMessagesMock).toHaveBeenLastCalledWith('sid', 10);
    expect(hook.result.current.turns).toHaveLength(62);
  });

  it('a hole after the screen replaces the list and resets paging, even past loaded older pages', async () => {
    const hook = await open(page(range(59, 10)));
    fetchMessagesMock.mockResolvedValue(page(range(9, 0)));
    await act(async () => {
      await hook.result.current.loadOlder();
    });
    expect(hook.result.current.hasMore).toBe(false);

    await refreshWith(hook, page(range(199, 150), 59));
    expect(hook.result.current.turns.map((t) => t.index)).toEqual(range(199, 150).map((t) => t.index));
    expect(hook.result.current.hasMore).toBe(true);

    fetchMessagesMock.mockResolvedValue(page(range(149, 100)));
    await act(async () => {
      await hook.result.current.loadOlder();
    });
    expect(fetchMessagesMock).toHaveBeenLastCalledWith('sid', 150);
  });

  it('an older bridge (no after echo) merges its latest page by index', async () => {
    const hook = await open(page(range(59, 10)));
    const before = hook.result.current.turns;

    await refreshWith(hook, page(range(59, 10))); // same page again
    expect(hook.result.current.turns).toBe(before);

    await refreshWith(hook, page(range(60, 11)));
    const after = hook.result.current.turns;
    expect(after[0].index).toBe(60);
    expect(after[1]).toBe(before[0]);
    expect(after[after.length - 1]).toBe(before[before.length - 1]); // turn 10 stays
  });

  it('a poll while a Mac tab works sends after and changes nothing when it is quiet', async () => {
    jest.useFakeTimers();
    try {
      const working = { ...idleStatus, terminal: { open: true, busy: true, active: true, agents: 0 } };
      resumeStatusMock.mockResolvedValue(working);
      fetchMessagesMock.mockResolvedValue(page(range(5, 0)));
      const { result, unmount } = await renderHook(() => useChatSession('sid'));
      await waitFor(() => expect(result.current.terminal?.active).toBe(true));
      const before = result.current.turns;

      fetchMessagesMock.mockResolvedValue(page([], 5));
      await act(async () => {
        jest.advanceTimersByTime(3000);
      });
      await waitFor(() => expect(fetchMessagesMock).toHaveBeenLastCalledWith('sid', null, 50, 5, true));
      expect(result.current.turns).toBe(before);
      await unmount();
    } finally {
      jest.useRealTimers();
    }
  });
});

describe('the chat kept on the phone', () => {
  it('opens at once from memory, with no spinner, then merges the Mac page', async () => {
    await saveCachedChat('sid', { turns: range(5, 0), nextBefore: null, hasMore: false });
    const latest = deferred<MessagesPage>();
    fetchMessagesMock.mockReturnValue(latest.promise);

    const { result } = await renderHook(() => useChatSession('sid'));
    // the very first render already has the turns
    expect(result.current.loading).toBe(false);
    expect(result.current.restoring).toBe(false);
    expect(result.current.turns.map((t) => t.index)).toEqual([5, 4, 3, 2, 1, 0]);
    const cached = result.current.turns;

    await act(async () => latest.resolve(page(range(6, 0))));
    await waitFor(() => expect(result.current.turns[0].index).toBe(6));
    expect(result.current.turns[1]).toBe(cached[0]);

    // the new newest page is kept for the next open
    clearMemoryCache();
    expect((await loadCachedChat('sid'))!.turns[0].index).toBe(6);
  });

  it('opens from storage before the Mac answers (blank while reading, no spinner)', async () => {
    await saveCachedChat('sid', { turns: range(5, 0), nextBefore: null, hasMore: false });
    clearMemoryCache(); // a fresh launch: only storage has it
    const latest = deferred<MessagesPage>();
    fetchMessagesMock.mockReturnValue(latest.promise);

    const { result } = await renderHook(() => useChatSession('sid'));
    await waitFor(() => expect(result.current.turns).toHaveLength(6));
    expect(result.current.loading).toBe(false);
    expect(result.current.restoring).toBe(false);

    await act(async () => latest.resolve(page(range(5, 0))));
    await waitFor(() => expect(fetchMessagesMock).toHaveBeenCalledWith('sid'));
  });

  it('a failed load keeps the kept chat and shows the error in the bar, not full screen', async () => {
    await saveCachedChat('sid', { turns: range(5, 0), nextBefore: null, hasMore: false });
    fetchMessagesMock.mockRejectedValue(new Error('Can’t reach the bridge'));
    resumeStatusMock.mockRejectedValue(new Error('Can’t reach the bridge'));

    const { result } = await renderHook(() => useChatSession('sid'));
    await waitFor(() => expect(result.current.sendError).toMatch(/reach the bridge/));
    expect(result.current.error).toBeNull();
    expect(result.current.turns).toHaveLength(6);

    // the Mac is back: a refresh clears it
    resumeStatusMock.mockResolvedValue(idleStatus);
    fetchMessagesMock.mockResolvedValue(page([], 5));
    await act(async () => {
      await result.current.refresh();
    });
    expect(result.current.sendError).toBeNull();
  });

  it('without a kept chat, the spinner waits on the Mac', async () => {
    const latest = deferred<MessagesPage>();
    fetchMessagesMock.mockReturnValue(latest.promise);
    const { result } = await renderHook(() => useChatSession('sid'));
    expect(result.current.loading).toBe(true);
    await waitFor(() => expect(result.current.restoring).toBe(false));
    expect(result.current.loading).toBe(true); // nothing kept: spinner

    await act(async () => latest.resolve(page(range(1, 0))));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.turns).toHaveLength(2);
  });
});

describe('one request per check (bridge ticket 36)', () => {
  it('uses the status that comes with the page and asks for nothing else', async () => {
    const hook = await open({ ...page(range(3, 0)), status: idleStatus });
    resumeStatusMock.mockClear();
    fetchMessagesMock.mockClear();
    await refreshWith(hook, { ...page([], 3), status: idleStatus });
    expect(fetchMessagesMock).toHaveBeenCalledTimes(1);
    expect(fetchMessagesMock).toHaveBeenLastCalledWith('sid', null, 50, 3, true);
    expect(resumeStatusMock).not.toHaveBeenCalled();
  });

  it('a running status in the page keeps the chat busy', async () => {
    const running: ResumeStatus = { ...idleStatus, running: true, started_at: 1 };
    const hook = await open(page(range(3, 0)));
    await refreshWith(hook, { ...page([], 3), status: running });
    expect(hook.result.current.syncing).toBe(true);
    expect(attachMock).toHaveBeenCalled();
  });

  it('asks for the status separately when an older bridge leaves it out', async () => {
    const hook = await open(page(range(3, 0)));
    resumeStatusMock.mockClear();
    await refreshWith(hook, page([], 3));
    expect(resumeStatusMock).toHaveBeenCalledTimes(1);
    expect(hook.result.current.syncing).toBe(false);
  });
});

describe('batched streaming', () => {
  it('shows chunks about 10 times a second and done flushes the rest at once', async () => {
    const hook = await open(page(range(1, 0)));
    let handlers!: StreamHandlers;
    streamMock.mockImplementation((_sid, _msg, h) => {
      handlers = h;
      return () => {};
    });
    await act(async () => {
      await hook.result.current.send('go', [], [], jest.fn());
    });

    await act(async () => {
      handlers.onText('The ');
      handlers.onText('whole ');
      handlers.onText('reply');
    });
    expect(hook.result.current.streamText).toBe('The '); // the rest waits for the batch

    // done: the catch-up waits on the Mac, but every word is already shown
    const next = deferred<MessagesPage>();
    fetchMessagesMock.mockReturnValue(next.promise);
    await act(async () => {
      void handlers.onDone();
    });
    expect(hook.result.current.streamText).toBe('The whole reply');

    await act(async () => next.resolve({ ...page(range(3, 0), 1), status: idleStatus }));
    await waitFor(() => expect(hook.result.current.sending).toBe(false));
    expect(hook.result.current.streamText).toBe('');
    expect(hook.result.current.turns[0].index).toBe(3);
  });

  it('a waiting batch never lands after the view cleared', async () => {
    jest.useFakeTimers();
    try {
      fetchMessagesMock.mockResolvedValue(page(range(1, 0)));
      const { result, unmount } = await renderHook(() => useChatSession('sid'));
      await waitFor(() => expect(result.current.loading).toBe(false));
      let handlers!: StreamHandlers;
      streamMock.mockImplementation((_sid, _msg, h) => {
        handlers = h;
        return () => {};
      });
      await act(async () => {
        await result.current.send('go', [], [], jest.fn());
      });
      await act(async () => {
        handlers.onText('one ');
        handlers.onText('two');
        handlers.onError('Bridge returned 500.'); // rollback clears the view
      });
      await act(async () => {
        jest.advanceTimersByTime(500);
      });
      expect(result.current.streamText).toBe('');
      await unmount();
    } finally {
      jest.useRealTimers();
    }
  });
});
