import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { ActionSheetIOS, Alert, AppState } from 'react-native';
import SessionListScreen from '../SessionListScreen';
import { deleteSession, fetchLive, fetchSessions, openOnMac } from '../../api/sessions';
import type { SessionCard } from '../../api/types';
import {
  clearMemoryCache,
  loadCachedChat,
  loadCachedSessions,
  saveCachedChat,
  saveCachedSessions,
} from '../../lib/localCache';

jest.mock('../../api/sessions', () => ({
  fetchLive: jest.fn(),
  fetchSessions: jest.fn(), openOnMac: jest.fn(), deleteSession: jest.fn() }));
jest.mock('react-native-safe-area-context', () =>
  require('react-native-safe-area-context/jest/mock').default,
);

const fetchSessionsMock = fetchSessions as jest.MockedFunction<typeof fetchSessions>;

const card = (id: string, title: string): SessionCard => ({
  session_id: id,
  title,
  cwd: `/repos/${id}`,
  project: id,
  message_count: 4,
  created_at: null,
  last_activity: Date.now() / 1000,
  size_bytes: 1024,
});

const fetchLiveMock = fetchLive as jest.MockedFunction<typeof fetchLive>;
const never = () => new Promise<never>(() => {});

beforeEach(() => {
  jest.clearAllMocks();
  fetchLiveMock.mockReset().mockImplementation(never);
});

it('renders the fetched session cards', async () => {
  fetchSessionsMock.mockResolvedValue([card('a', 'Fix the composer'), card('b', 'Add tests')]);
  await render(<SessionListScreen onOpen={jest.fn()} />);

  expect(await screen.findByText('Fix the composer')).toBeOnTheScreen();
  expect(screen.getByText('Add tests')).toBeOnTheScreen();
  expect(screen.getByText('2')).toBeOnTheScreen(); // header count
});

it('opens a session when its card is tapped', async () => {
  const sessions = [card('a', 'Fix the composer')];
  fetchSessionsMock.mockResolvedValue(sessions);
  const onOpen = jest.fn();
  await render(<SessionListScreen onOpen={onOpen} />);

  await fireEvent.press(await screen.findByTestId('session-card-a'));
  expect(onOpen).toHaveBeenCalledWith(sessions[0]);
});

it('shows the error state when loading fails', async () => {
  fetchSessionsMock.mockRejectedValue(new Error('Can’t reach the bridge at http://x.'));
  await render(<SessionListScreen onOpen={jest.fn()} />);

  await waitFor(() => expect(screen.getByText('Couldn’t load')).toBeOnTheScreen());
  expect(screen.getByText(/reach the bridge/)).toBeOnTheScreen();
});

it('pull-to-refresh reloads the list in place', async () => {
  fetchSessionsMock.mockResolvedValue([card('a', 'Before refresh')]);
  await render(<SessionListScreen onOpen={jest.fn()} />);
  await screen.findByText('Before refresh');

  fetchSessionsMock.mockResolvedValue([card('a', 'Before refresh'), card('b', 'Just created')]);
  const refreshControl = screen.getByTestId('session-list').props.refreshControl;
  await waitFor(async () => refreshControl.props.onRefresh());

  expect(await screen.findByText('Just created')).toBeOnTheScreen();
  expect(screen.getByText('2')).toBeOnTheScreen(); // header count updated
});

it('the error screen can be pulled down to retry', async () => {
  fetchSessionsMock.mockRejectedValue(new Error('Can’t reach the bridge at http://x.'));
  await render(<SessionListScreen onOpen={jest.fn()} />);
  await screen.findByText('Couldn’t load');

  fetchSessionsMock.mockResolvedValue([card('a', 'Back online')]);
  const refreshControl = screen.getByTestId('session-error').props.refreshControl;
  await waitFor(async () => refreshControl.props.onRefresh());

  expect(await screen.findByText('Back online')).toBeOnTheScreen();
  expect(screen.queryByText('Couldn’t load')).toBeNull();
});

it('the Retry button reloads, and a failed retry keeps the error', async () => {
  fetchSessionsMock.mockRejectedValue(new Error('Can’t reach the bridge at http://x.'));
  await render(<SessionListScreen onOpen={jest.fn()} />);
  await fireEvent.press(await screen.findByTestId('sessions-retry'));
  await waitFor(() => expect(fetchSessionsMock).toHaveBeenCalledTimes(2));
  expect(screen.getByText('Couldn’t load')).toBeOnTheScreen();
  expect(screen.queryByText('No conversations found.')).toBeNull();

  fetchSessionsMock.mockResolvedValue([card('a', 'Back online')]);
  await fireEvent.press(screen.getByTestId('sessions-retry'));
  expect(await screen.findByText('Back online')).toBeOnTheScreen();
});

it('returning to the app retries by itself only while the error shows', async () => {
  // AppState is a jest mock in this preset: take the screen's listener from it.
  const addListener = AppState.addEventListener as unknown as jest.Mock;
  fetchSessionsMock.mockRejectedValue(new Error('Can’t reach the bridge at http://x.'));
  await render(<SessionListScreen onOpen={jest.fn()} />);
  await screen.findByText('Couldn’t load');

  fetchSessionsMock.mockResolvedValue([card('a', 'Back online')]);
  const onChange = addListener.mock.calls.filter((c) => c[0] === 'change').pop()![1];
  await act(async () => {
    onChange('active');
  });
  expect(await screen.findByText('Back online')).toBeOnTheScreen();

  const calls = fetchSessionsMock.mock.calls.length;
  await act(async () => {
    onChange('active');
  });
  expect(fetchSessionsMock).toHaveBeenCalledTimes(calls);
});

it('the folder button opens Files', async () => {
  fetchSessionsMock.mockResolvedValue([card('a', 'Fix the composer')]);
  const onOpenFiles = jest.fn();
  await render(<SessionListScreen onOpen={jest.fn()} onOpenFiles={onOpenFiles} />);
  await fireEvent.press(await screen.findByTestId('open-files'));
  expect(onOpenFiles).toHaveBeenCalledTimes(1);
});

// ── + menu: new session or resume on Mac ──────────────────────────────

function chooseFromMenu(index: number) {
  const sheet = jest
    .spyOn(ActionSheetIOS, 'showActionSheetWithOptions')
    .mockImplementation((_opts, cb) => cb(index));
  return sheet;
}

it('the + menu starts a new session', async () => {
  fetchSessionsMock.mockResolvedValue([card('a', 'Fix the composer')]);
  const onNew = jest.fn();
  await render(<SessionListScreen onOpen={jest.fn()} onNew={onNew} />);
  const sheet = chooseFromMenu(0);
  await fireEvent.press(await screen.findByTestId('open-new-menu'));
  expect(sheet.mock.calls[0][0].options).toEqual(['New session', 'Resume on Mac', 'Cancel']);
  expect(onNew).toHaveBeenCalled();
  sheet.mockRestore();
});

it('resume on Mac opens the tapped session on the Mac instead of the chat', async () => {
  const openOnMacMock = openOnMac as jest.MockedFunction<typeof openOnMac>;
  openOnMacMock.mockResolvedValue({ ok: true, status: 'opened', app: 'iterm' });
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  fetchSessionsMock.mockResolvedValue([card('a', 'Fix the composer')]);
  const onOpen = jest.fn();
  await render(<SessionListScreen onOpen={onOpen} onNew={jest.fn()} />);
  const sheet = chooseFromMenu(1);
  await fireEvent.press(await screen.findByTestId('open-new-menu'));
  expect(screen.getByTestId('mac-pick-banner')).toBeOnTheScreen();

  await fireEvent.press(screen.getByTestId('session-card-a'));
  await waitFor(() => expect(openOnMacMock).toHaveBeenCalledWith('a'));
  expect(onOpen).not.toHaveBeenCalled();
  await waitFor(() => expect(alert).toHaveBeenCalledWith('Fix the composer', 'Opened in a new iTerm tab on your Mac.'));
  expect(screen.queryByTestId('mac-pick-banner')).toBeNull();
  sheet.mockRestore();
  alert.mockRestore();
});

it('cancelling resume on Mac goes back to opening chats', async () => {
  fetchSessionsMock.mockResolvedValue([card('a', 'Fix the composer')]);
  const onOpen = jest.fn();
  await render(<SessionListScreen onOpen={onOpen} onNew={jest.fn()} />);
  const sheet = chooseFromMenu(1);
  await fireEvent.press(await screen.findByTestId('open-new-menu'));
  await fireEvent.press(screen.getByTestId('mac-pick-cancel'));
  await fireEvent.press(screen.getByTestId('session-card-a'));
  expect(onOpen).toHaveBeenCalled();
  sheet.mockRestore();
});

// ── Delete: long-press, then two checks ───────────────────────────────

function pressButton(buttons: any[] | undefined, text: string, value?: string) {
  const b = (buttons ?? []).find((x: any) => x.text === text);
  b?.onPress?.(value);
}

async function longPressDelete(typed: string) {
  const deleteMock = deleteSession as jest.MockedFunction<typeof deleteSession>;
  deleteMock.mockResolvedValue({ ok: true, trash: '/trash/x' });
  fetchSessionsMock.mockResolvedValue([card('a', 'Fix the composer'), card('b', 'Keep me')]);
  const sheet = jest.spyOn(ActionSheetIOS, 'showActionSheetWithOptions').mockImplementation((opts, cb) => {
    expect(opts.options).toEqual(['Open on Mac', 'Delete session…', 'Cancel']);
    expect(opts.destructiveButtonIndex).toBe(1);
    cb(1);
  });
  const alert = jest.spyOn(Alert, 'alert').mockImplementation((title, _msg, buttons) => {
    if (String(title).startsWith('Delete')) pressButton(buttons as any[], 'Delete…');
  });
  const prompt = jest.spyOn(Alert, 'prompt').mockImplementation((_t, _m, buttons) => {
    pressButton(buttons as any[], 'Delete', typed);
  });
  await render(<SessionListScreen onOpen={jest.fn()} onNew={jest.fn()} />);
  await fireEvent(await screen.findByTestId('session-card-a'), 'longPress');
  return { deleteMock, sheet, alert, prompt };
}

it('deletes a session only after the warning and typing DELETE', async () => {
  const { deleteMock, sheet, alert, prompt } = await longPressDelete('delete ');
  await waitFor(() => expect(deleteMock).toHaveBeenCalledWith('a'));
  await waitFor(() => expect(screen.queryByText('Fix the composer')).toBeNull());
  expect(screen.getByText('Keep me')).toBeOnTheScreen();
  expect(alert).toHaveBeenCalledWith(expect.stringContaining('Fix the composer'), expect.any(String), expect.any(Array));
  expect(prompt).toHaveBeenCalled();
  sheet.mockRestore();
  alert.mockRestore();
  prompt.mockRestore();
});

it('does not delete when the typed word is wrong', async () => {
  const { deleteMock, sheet, alert, prompt } = await longPressDelete('yes');
  expect(deleteMock).not.toHaveBeenCalled();
  expect(alert).toHaveBeenCalledWith('Not deleted', expect.stringContaining('DELETE'));
  expect(screen.getByText('Fix the composer')).toBeOnTheScreen();
  sheet.mockRestore();
  alert.mockRestore();
  prompt.mockRestore();
});

// ── The list kept on the phone (1.13.0) ───────────────────────────────

it('shows the kept list at once, without the spinner, and refreshes it from the Mac', async () => {
  await saveCachedSessions([card('a', 'Kept from last time')]);
  clearMemoryCache(); // a fresh launch: only storage has it
  let answer!: (list: SessionCard[]) => void;
  fetchSessionsMock.mockReturnValue(new Promise((res) => (answer = res)));
  await render(<SessionListScreen onOpen={jest.fn()} />);

  expect(screen.queryByText('Loading sessions…')).toBeNull();
  expect(await screen.findByText('Kept from last time')).toBeOnTheScreen();

  await act(async () => answer([card('a', 'Kept from last time'), card('b', 'New on the Mac')]));
  expect(await screen.findByText('New on the Mac')).toBeOnTheScreen();
  expect((await loadCachedSessions())!.map((c) => c.session_id)).toEqual(['a', 'b']);
});

it('the spinner shows only when no list is kept', async () => {
  fetchSessionsMock.mockReturnValue(new Promise(() => {}));
  await render(<SessionListScreen onOpen={jest.fn()} />);
  expect(await screen.findByText('Loading sessions…')).toBeOnTheScreen();
});

it('a failed refresh keeps the kept list and says it is the last one', async () => {
  await saveCachedSessions([card('a', 'Kept from last time')]);
  fetchSessionsMock.mockRejectedValue(new Error('Can’t reach the bridge at http://x.'));
  await render(<SessionListScreen onOpen={jest.fn()} />);

  expect(await screen.findByTestId('session-stale')).toBeOnTheScreen();
  expect(screen.getByText('Kept from last time')).toBeOnTheScreen();
  expect(screen.queryByText('Couldn’t load')).toBeNull();

  // pulling down retries; success clears the note
  fetchSessionsMock.mockResolvedValue([card('a', 'Kept from last time')]);
  const refreshControl = screen.getByTestId('session-list').props.refreshControl;
  await waitFor(async () => refreshControl.props.onRefresh());
  await waitFor(() => expect(screen.queryByTestId('session-stale')).toBeNull());
});

it('deleting a session drops its kept chat and its card from the kept list', async () => {
  await saveCachedChat('a', {
    turns: [{ index: 0, uuid: 'u0', role: 'user', text: 'hi', tool_calls: 0, tools: [], timestamp: null }],
    nextBefore: null,
    hasMore: false,
  });
  const { deleteMock, sheet, alert, prompt } = await longPressDelete('DELETE');
  await waitFor(() => expect(deleteMock).toHaveBeenCalledWith('a'));
  await waitFor(() => expect(screen.queryByText('Fix the composer')).toBeNull());

  clearMemoryCache();
  expect(await loadCachedChat('a')).toBeNull();
  expect((await loadCachedSessions())!.map((c) => c.session_id)).toEqual(['b']);
  sheet.mockRestore();
  alert.mockRestore();
  prompt.mockRestore();
});

// Following the Mac tabs (1.33.0): one request stays open on the bridge.
describe('live tabs', () => {
  const tab = (active: boolean) => ({ open: true, busy: active, active, agents: 0 });
  const answers: ((v: Awaited<ReturnType<typeof fetchLive>>) => void)[] = [];
  const answer = async (version: string, active: boolean) =>
    act(async () => answers.shift()!({ version, terminals: { a: tab(active) } }));
  const light = () => screen.queryByTestId('session-terminal-a');

  beforeEach(() => {
    answers.length = 0;
    fetchLiveMock.mockImplementation(() => new Promise((done) => answers.push(done)));
  });

  it('shows a tab start and stop without being touched, asking once per change', async () => {
    fetchSessionsMock.mockResolvedValue([{ ...card('a', 'Chat'), terminal: tab(true) }]);
    await render(<SessionListScreen onOpen={jest.fn()} />);
    await screen.findByText('Chat');
    await answer('v1', true);
    expect(light()).toBeOnTheScreen();
    expect(fetchSessionsMock).toHaveBeenCalledTimes(1);
    expect(fetchLiveMock.mock.calls).toEqual([[''], ['v1']]);

    // The list read after the change is older than the answer: the answer wins.
    await answer('v2', false);
    expect(light()).toBeNull();
    expect(fetchSessionsMock).toHaveBeenCalledTimes(2);

    await answer('v3', true);
    expect(light()).toBeOnTheScreen();
  });

  it('stops in the background and reads everything again on return', async () => {
    const addListener = AppState.addEventListener as unknown as jest.Mock;
    fetchSessionsMock.mockResolvedValue([{ ...card('a', 'Chat'), terminal: tab(true) }]);
    await render(<SessionListScreen onOpen={jest.fn()} />);
    await screen.findByText('Chat');
    await answer('v1', true);
    const onChange = addListener.mock.calls.filter((c) => c[0] === 'change').pop()![1];
    await act(async () => onChange('background'));
    await answer('v2', false); // too late, dropped
    expect(light()).toBeOnTheScreen();
    expect(fetchLiveMock).toHaveBeenCalledTimes(2);

    fetchSessionsMock.mockResolvedValue([{ ...card('a', 'Chat'), terminal: tab(false) }]);
    await act(async () => onChange('active'));
    expect(light()).toBeNull();
    expect(fetchLiveMock).toHaveBeenLastCalledWith('');
  });

  it('reads the list again, slowly, when the bridge has no live answer', async () => {
    jest.useFakeTimers();
    try {
      fetchLiveMock.mockRejectedValue(new Error('session not found: live'));
      fetchSessionsMock.mockResolvedValue([card('a', 'Chat')]);
      const view = await render(<SessionListScreen onOpen={jest.fn()} />);
      await act(async () => jest.advanceTimersByTimeAsync(4000));
      expect(fetchSessionsMock).toHaveBeenCalledTimes(1);
      await act(async () => jest.advanceTimersByTimeAsync(2000));
      expect(fetchSessionsMock).toHaveBeenCalledTimes(2);
      await view.unmount();
      await jest.advanceTimersByTimeAsync(60000);
      expect(fetchSessionsMock).toHaveBeenCalledTimes(2);
    } finally {
      jest.useRealTimers();
    }
  });
});
