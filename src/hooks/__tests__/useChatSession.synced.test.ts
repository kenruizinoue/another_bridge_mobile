// 1.17.0: Synced mode, messages typed into the chat's Mac tab, with the
// API module mocked at the seam.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import useChatSession from '../useChatSession';
import * as api from '../../api/sessions';
import type { ResumeStatus } from '../../api/sessions';
import { loadChatMode, saveChatMode } from '../../lib/chatMode';
import { clearMemoryCache } from '../../lib/localCache';

jest.mock('../../api/sessions', () => ({
  answerQuestion: jest.fn(),
  attachResumeStream: jest.fn(() => () => {}),
  enqueueResume: jest.fn(),
  fetchMessages: jest.fn(),
  resumeSessionStream: jest.fn(() => () => {}),
  resumeStatus: jest.fn(),
  setQueueMode: jest.fn(),
}));
const m = api as jest.Mocked<typeof api>;

const tab = { open: true, busy: false, active: false, agents: 0, waiting: false };
const status = (over: Partial<ResumeStatus> = {}): ResumeStatus => ({
  running: false, started_at: null, queued: [], queue_count: 0, terminal: tab, synced: { screen: null }, ...over,
});
let now: ResumeStatus;

beforeEach(async () => {
  jest.clearAllMocks();
  clearMemoryCache();
  await AsyncStorage.clear();
  now = status();
  m.resumeStatus.mockImplementation(async () => now);
  m.fetchMessages.mockImplementation(async () => ({
    messages: [], total: 0, has_more: false, next_before: null, status: now,
  }));
  m.enqueueResume.mockResolvedValue({ ok: true, session_id: 'sid', queued: 1 });
  m.setQueueMode.mockResolvedValue({ changed: 1 });
});
afterEach(() => jest.useRealTimers());

async function open() {
  const hook = await renderHook(() => useChatSession('sid'));
  await waitFor(() => expect(hook.result.current.syncedSupported).toBe(true));
  return hook;
}

it('types into the open tab, never starts a phone turn, and remembers Synced', async () => {
  const { result } = await open();
  expect(result.current.chatMode).toBe('synced');
  await act(async () => {
    await result.current.send('hello', [], [], jest.fn());
  });
  expect(m.enqueueResume).toHaveBeenCalledWith('sid', 'hello', [], [], false, false, { synced: true, now: false });
  expect(m.resumeSessionStream).not.toHaveBeenCalled();
  expect((await loadChatMode('sid')).mode).toBe('synced');
});

it('a message sent before the first status still takes the right way', async () => {
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  m.fetchMessages.mockImplementationOnce(async () => {
    await gate; // the chat is still loading
    return { messages: [], total: 0, has_more: false, next_before: null };
  });
  const { result } = await renderHook(() => useChatSession('sid'));
  await act(async () => {
    await result.current.send('fast', [], [], jest.fn());
  });
  expect(m.enqueueResume).toHaveBeenCalledTimes(1);
  expect(m.resumeSessionStream).not.toHaveBeenCalled();
  await act(async () => release());
});

it('talk mode types into the tab too, marked as voice', async () => {
  const { result } = await open();
  const onWay = jest.fn();
  await act(async () => {
    await result.current.send('say it', [], [], jest.fn(), { spoken: true, onWay });
  });
  expect(m.enqueueResume).toHaveBeenCalledWith('sid', 'say it 🎤', [], [], false, false, { synced: true, now: false });
  expect(m.resumeSessionStream).not.toHaveBeenCalled();
  expect(onWay).toHaveBeenCalledWith(true);
});

it('talk mode in a Phone chat streams, unmarked', async () => {
  await saveChatMode('sid', { mode: 'phone', connectors: false });
  const { result } = await open();
  const onWay = jest.fn();
  await act(async () => {
    await result.current.send('say it', [], [], jest.fn(), { spoken: true, onWay });
  });
  expect(m.enqueueResume).not.toHaveBeenCalled();
  expect(m.resumeSessionStream.mock.calls[0][1]).toBe('say it');
  expect(onWay).toHaveBeenCalledWith(false);
});

it('hands the message back when the bridge refuses it', async () => {
  const { result } = await open();
  m.enqueueResume.mockRejectedValue(new Error('/clear would leave this chat'));
  const restore = jest.fn();
  await act(async () => {
    await result.current.send('/clear', [], [], restore);
  });
  expect(restore).toHaveBeenCalled();
  expect(result.current.sendError).toMatch('/clear');
  expect(result.current.syncing).toBe(false);
});

it('switching to Phone moves waiting messages and is remembered', async () => {
  now = status({
    queued: ['hi'], queue_count: 1, held: 'draft',
    queue_items: [{ id: 'a', preview: 'hi', text: 'hi', synced: true }],
  });
  const { result } = await open();
  await waitFor(() => expect(result.current.queueItems).toHaveLength(1));
  await act(async () => result.current.setChatMode('phone'));
  expect(m.setQueueMode).toHaveBeenCalledWith('sid', { synced: false, connectors: false });
  expect(result.current.chatMode).toBe('phone');
  expect((await loadChatMode('sid')).mode).toBe('phone');
});

it('keeps reading the chat while the tab works, and slowly while it is quiet', async () => {
  jest.useFakeTimers();
  now = status({ terminal: { ...tab, busy: true, active: true } });
  const { result, unmount } = await renderHook(() => useChatSession('sid'));
  await act(async () => jest.advanceTimersByTimeAsync(50));
  expect(result.current.chatMode).toBe('synced');
  let calls = m.fetchMessages.mock.calls.length;
  await act(async () => jest.advanceTimersByTimeAsync(2600));
  expect(m.fetchMessages.mock.calls.length).toBe(calls + 1);
  now = status();
  await act(async () => jest.advanceTimersByTimeAsync(2600));
  calls = m.fetchMessages.mock.calls.length;
  await act(async () => jest.advanceTimersByTimeAsync(2000));
  expect(m.fetchMessages.mock.calls.length).toBe(calls);
  await act(async () => jest.advanceTimersByTimeAsync(3100));
  expect(m.fetchMessages.mock.calls.length).toBe(calls + 1);
  await unmount();
});

it('answers what the tab asks, and hands a refusal back', async () => {
  const asks = (id: string) => ({
    id, kind: 'question' as const, text: 'Delete it?', cut: false,
    options: [{ label: 'Yes', detail: '', checked: null, typed: false }],
  });
  now = status({ terminal: { ...tab, waiting: true }, question: asks('q1') });
  const { result } = await open();
  expect(result.current.question?.id).toBe('q1');
  m.answerQuestion.mockRejectedValueOnce(new Error('changed'));
  now = status({ terminal: { ...tab, waiting: true }, question: asks('q2') });
  let refused: string | null = null;
  await act(async () => {
    refused = await result.current.answer(0);
  });
  expect(m.answerQuestion).toHaveBeenCalledWith('sid', 'q1', 0, undefined);
  expect(refused).toBe('changed');
  expect(result.current.question?.id).toBe('q2');
  now = status();
  await act(async () => {
    expect(await result.current.answer(0)).toBeNull();
  });
  expect(result.current.question).toBeNull();
});

describe('Phone mode with the chat open in a Mac tab', () => {
  const working = () => status({ terminal: { ...tab, busy: true, active: true } });
  const step = (ms: number) => act(async () => jest.advanceTimersByTimeAsync(ms));
  beforeEach(async () => {
    await saveChatMode('sid', { mode: 'phone', connectors: false });
    jest.useFakeTimers();
  });
  afterEach(() => jest.useRealTimers());

  it('sees work start and end in the tab', async () => {
    const { result, unmount } = await renderHook(() => useChatSession('sid'));
    await step(50);
    expect(result.current.chatMode).toBe('phone');
    now = working();
    await step(5100);
    expect(result.current.terminal?.active).toBe(true);
    now = status();
    await step(2600);
    expect(result.current.terminal?.active).toBe(false);
    await unmount();
  });

  it('a failed check is tried again, so the label cannot stick', async () => {
    now = working();
    const { result, unmount } = await renderHook(() => useChatSession('sid'));
    await step(50);
    m.fetchMessages.mockRejectedValueOnce(new Error('network'));
    await step(2600);
    expect(result.current.offline).toBe(true);
    now = status();
    await step(5100);
    expect(result.current.offline).toBe(false);
    expect(result.current.terminal?.active).toBe(false);
    await unmount();
  });

  it('a check that answers after a send started leaves the live reply alone', async () => {
    const { result, unmount } = await renderHook(() => useChatSession('sid'));
    await step(50);
    const answer = await m.fetchMessages('sid');
    let finish: (page: typeof answer) => void = () => {};
    m.fetchMessages.mockReturnValueOnce(new Promise((r) => (finish = r)));
    await step(5100);
    await act(async () => {
      await result.current.send('hi', [], [], jest.fn());
    });
    expect(result.current.sending).toBe(true);
    await act(async () => finish(answer));
    expect(result.current.sending).toBe(true);
    await unmount();
  });
});

it('a saved Phone pick wins over an open tab, with its connectors setting', async () => {
  await saveChatMode('sid', { mode: 'phone', connectors: true });
  const { result } = await open();
  expect(result.current.chatMode).toBe('phone');
  await act(async () => {
    await result.current.send('hi', [], [], jest.fn());
  });
  expect(m.resumeSessionStream).toHaveBeenCalledWith('sid', 'hi', expect.anything(), [], [], false, false, true);
});
