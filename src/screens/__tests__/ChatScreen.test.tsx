// Screen-level integration: real ChatScreen + real hooks + real
// components, mocked only at the API seam. Drives a full send round-trip
// through the composer UI.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import ChatScreen from '../ChatScreen';
import {
  fetchMessages,
  resumeSessionStream,
  resumeStatus,
  type StreamHandlers,
} from '../../api/sessions';
import type { MessagesPage, SessionCard, Turn } from '../../api/types';

// Talk-mode sounds play through the native player; silent and instant here.
jest.mock('../../lib/voice/cues', () => ({ playCue: jest.fn(async () => {}) }));
jest.mock('../../api/sessions', () => ({
  setQueueMode: jest.fn(),
  enqueueResume: jest.fn(),
  openOnMac: jest.fn(),
  fetchMessages: jest.fn(),
  resumeSessionStream: jest.fn(),
  resumeStatus: jest.fn(),
  fetchModels: jest.fn(),
  pickModel: jest.fn(),
}));
jest.mock('react-native-safe-area-context', () =>
  require('react-native-safe-area-context/jest/mock').default,
);
jest.mock('expo-image-picker', () => ({
  requestMediaLibraryPermissionsAsync: jest.fn(),
  launchImageLibraryAsync: jest.fn(),
}));
jest.mock('expo-image-manipulator', () => ({
  manipulateAsync: jest.fn(),
  SaveFormat: { JPEG: 'jpeg' },
}));

const ImagePicker = require('expo-image-picker');
const ImageManipulator = require('expo-image-manipulator');

const fetchMessagesMock = fetchMessages as jest.MockedFunction<typeof fetchMessages>;
const resumeStatusMock = resumeStatus as jest.MockedFunction<typeof resumeStatus>;
const streamMock = resumeSessionStream as jest.MockedFunction<typeof resumeSessionStream>;

const session: SessionCard = {
  session_id: 'sid',
  title: 'A session',
  cwd: '/repo',
  project: 'repo',
  message_count: 2,
  created_at: null,
  last_activity: Date.now() / 1000,
  size_bytes: 1,
};

const turn = (index: number, role: Turn['role'], text: string): Turn => ({
  index,
  uuid: String(index),
  role,
  text,
  tool_calls: 0,
  tools: [],
  timestamp: null,
});

const page = (messages: Turn[]): MessagesPage => ({
  messages,
  total: messages.length,
  has_more: false,
  next_before: null,
});

beforeEach(async () => {
  jest.clearAllMocks();
  await AsyncStorage.clear();
  // the + button opens an iOS action sheet; auto-pick "Photo Library"
  jest
    .spyOn(require('react-native').ActionSheetIOS, 'showActionSheetWithOptions')
    .mockImplementation(((...args: unknown[]) => (args[1] as (i: number) => void)(0)));
  resumeStatusMock.mockResolvedValue({ running: false, started_at: null, queued: [], queue_count: 0 });
  ImagePicker.requestMediaLibraryPermissionsAsync.mockResolvedValue({ granted: true });
  ImagePicker.launchImageLibraryAsync.mockResolvedValue({ canceled: true });
  ImageManipulator.manipulateAsync.mockImplementation(async (uri: string) => ({
    uri: `${uri}-small`,
    base64: `b64-of-${uri}`,
  }));
});

it('renders the transcript and the start-of-conversation marker', async () => {
  fetchMessagesMock.mockResolvedValue(
    page([turn(2, 'assistant', 'sure thing'), turn(1, 'user', 'help me')]),
  );
  await render(<ChatScreen session={session} onBack={jest.fn()} />);

  expect(await screen.findByText('sure thing')).toBeOnTheScreen();
  expect(screen.getByText('help me')).toBeOnTheScreen();
  expect(screen.getByText('— start of conversation —')).toBeOnTheScreen();
});

it('shows the title on its own row above the back button and the folder line', async () => {
  fetchMessagesMock.mockResolvedValue(page([]));
  await render(<ChatScreen session={session} onBack={jest.fn()} />);
  await waitFor(() => expect(fetchMessagesMock).toHaveBeenCalled());

  expect(screen.getByTestId('chat-title')).toHaveTextContent('A session');
  expect(screen.getByText('repo · 2 msgs')).toBeOnTheScreen();
});

it('keeps an unsent draft per session and clears it on send', async () => {
  jest.useFakeTimers();
  try {
    fetchMessagesMock.mockResolvedValue(page([]));
    streamMock.mockReturnValue(() => {});
    const first = await render(<ChatScreen session={session} onBack={jest.fn()} />);
    await fireEvent.changeText(screen.getByTestId('composer-input'), 'half written');
    await act(async () => {
      jest.advanceTimersByTime(400);
    });
    expect(await AsyncStorage.getItem('draft:sid')).toBe('half written');
    await first.unmount();

    // Another session starts empty; its own draft key is untouched.
    await render(<ChatScreen session={{ ...session, session_id: 'other' }} onBack={jest.fn()} />);
    await waitFor(() => expect(screen.getByTestId('composer-input').props.value).toBe(''));
    expect(await AsyncStorage.getItem('draft:other')).toBeNull();
    await screen.unmount();

    // Reopening (or a new install) brings the draft back; sending clears it.
    await render(<ChatScreen session={session} onBack={jest.fn()} />);
    await waitFor(() => expect(screen.getByTestId('composer-input').props.value).toBe('half written'));
    await fireEvent.press(screen.getByTestId('composer-send'));
    await act(async () => {
      jest.advanceTimersByTime(400);
    });
    expect(await AsyncStorage.getItem('draft:sid')).toBeNull();
  } finally {
    jest.useRealTimers();
  }
});

it('calls onBack from the header back button', async () => {
  fetchMessagesMock.mockResolvedValue(page([]));
  const onBack = jest.fn();
  await render(<ChatScreen session={session} onBack={onBack} />);
  await waitFor(() => expect(fetchMessagesMock).toHaveBeenCalled());

  await fireEvent.press(screen.getByTestId('chat-back'));
  expect(onBack).toHaveBeenCalledTimes(1);
});

it('opens the session on the Mac from the header and says what happened', async () => {
  const { openOnMac } = require('../../api/sessions');
  openOnMac.mockResolvedValue({ ok: true, status: 'waiting', app: 'iterm' });
  const alert = jest.spyOn(require('react-native').Alert, 'alert').mockImplementation(() => {});
  fetchMessagesMock.mockResolvedValue(page([]));
  await render(<ChatScreen session={session} onBack={jest.fn()} />);
  await waitFor(() => expect(fetchMessagesMock).toHaveBeenCalled());

  await fireEvent.press(screen.getByTestId('chat-open-on-mac'));
  await waitFor(() => expect(openOnMac).toHaveBeenCalledWith(session.session_id));
  await waitFor(() => expect(alert).toHaveBeenCalledWith('Open on Mac', expect.stringMatching(/when that turn ends/)));
  alert.mockRestore();
});

it('shows why opening on the Mac failed', async () => {
  const { openOnMac } = require('../../api/sessions');
  openOnMac.mockRejectedValue(new Error('osascript exited 1: Not authorized (-1743)'));
  const alert = jest.spyOn(require('react-native').Alert, 'alert').mockImplementation(() => {});
  fetchMessagesMock.mockResolvedValue(page([]));
  await render(<ChatScreen session={session} onBack={jest.fn()} />);
  await waitFor(() => expect(fetchMessagesMock).toHaveBeenCalled());

  await fireEvent.press(screen.getByTestId('chat-open-on-mac'));
  await waitFor(() =>
    expect(alert).toHaveBeenCalledWith("Couldn't open it on the Mac", 'osascript exited 1: Not authorized (-1743)'),
  );
  alert.mockRestore();
});

it('sends a typed message and shows the streaming reply until done', async () => {
  fetchMessagesMock.mockResolvedValue(page([turn(1, 'user', 'earlier')]));
  let handlers!: StreamHandlers;
  streamMock.mockImplementation((_sid, _msg, h) => {
    handlers = h;
    return () => {};
  });
  await render(<ChatScreen session={session} onBack={jest.fn()} />);
  await screen.findByText('earlier');

  await fireEvent.changeText(screen.getByTestId('composer-input'), 'run the tests');
  await fireEvent.press(screen.getByTestId('composer-send'));

  // optimistic user turn + working indicator
  expect(await screen.findByText('run the tests')).toBeOnTheScreen();
  expect(streamMock).toHaveBeenCalledWith('sid', 'run the tests', expect.anything(), [], [], false, false, false);
  expect(screen.getByText(/working on the Mac/)).toBeOnTheScreen();

  // chunks arrive → live monospace turn with cursor
  await waitFor(() => handlers.onText('they pass'));
  expect(screen.getByText(/they pass/)).toBeOnTheScreen();

  // done → canonical transcript replaces the stream
  fetchMessagesMock.mockResolvedValue(
    page([turn(3, 'assistant', 'they pass ✅'), turn(2, 'user', 'run the tests')]),
  );
  await waitFor(async () => handlers.onDone());
  expect(await screen.findByText('they pass ✅')).toBeOnTheScreen();

  // input was cleared on send
  expect(screen.getByTestId('composer-input').props.value).toBe('');
});

it('shows the jump-to-latest pill only when scrolled up during a stream', async () => {
  fetchMessagesMock.mockResolvedValue(page([turn(1, 'user', 'earlier')]));
  let handlers!: StreamHandlers;
  streamMock.mockImplementation((_sid, _msg, h) => {
    handlers = h;
    return () => {};
  });
  await render(<ChatScreen session={session} onBack={jest.fn()} />);
  await screen.findByText('earlier');

  await fireEvent.changeText(screen.getByTestId('composer-input'), 'go');
  await fireEvent.press(screen.getByTestId('composer-send'));
  await waitFor(() => handlers.onText('streaming…'));

  // at the bottom (offset 0 in an inverted list) → no pill
  expect(screen.queryByTestId('jump-to-latest')).not.toBeOnTheScreen();

  // reader scrolls up into history while the reply streams → pill appears
  await fireEvent.scroll(screen.getByTestId('chat-list'), {
    nativeEvent: { contentOffset: { y: 300 } },
  });
  expect(screen.getByTestId('jump-to-latest')).toBeOnTheScreen();

  // back near the bottom → pill hides
  await fireEvent.scroll(screen.getByTestId('chat-list'), {
    nativeEvent: { contentOffset: { y: 0 } },
  });
  expect(screen.queryByTestId('jump-to-latest')).not.toBeOnTheScreen();

  // pill never shows when nothing is streaming
  await fireEvent.scroll(screen.getByTestId('chat-list'), {
    nativeEvent: { contentOffset: { y: 300 } },
  });
  fetchMessagesMock.mockResolvedValue(
    page([turn(3, 'assistant', 'done'), turn(2, 'user', 'go')]),
  );
  await waitFor(async () => handlers.onDone());
  await screen.findByText('done');
  expect(screen.queryByTestId('jump-to-latest')).not.toBeOnTheScreen();
});

it('restores the draft and the attachments when a send fails to start', async () => {
  fetchMessagesMock.mockResolvedValue(page([]));
  let handlers!: StreamHandlers;
  streamMock.mockImplementation((_sid, _msg, h) => {
    handlers = h;
    return () => {};
  });
  await render(<ChatScreen session={session} onBack={jest.fn()} />);
  await waitFor(() => expect(fetchMessagesMock).toHaveBeenCalled());

  // attach one image + type a message
  ImagePicker.launchImageLibraryAsync.mockResolvedValue({
    canceled: false,
    assets: [{ uri: 'pic.png' }],
  });
  await fireEvent.press(screen.getByTestId('composer-attach'));
  await screen.findByTestId('thumb-remove-pic.png-small');
  await fireEvent.changeText(screen.getByTestId('composer-input'), 'take this image');

  // send clears the composer…
  await fireEvent.press(screen.getByTestId('composer-send'));
  expect(screen.getByTestId('composer-input').props.value).toBe('');
  expect(screen.queryByTestId('thumb-remove-pic.png-small')).toBeNull();
  expect(streamMock).toHaveBeenCalledWith(
    'sid',
    'take this image',
    expect.anything(),
    [{ media_type: 'image/jpeg', data: 'b64-of-pic.png' }],
    [],
    false,
    false,
    false,
  );

  // …and a failure hands everything back: text, thumbnail, and the error
  await waitFor(async () => handlers.onError('401 Unauthorized — key mismatch.'));
  expect(screen.getByTestId('composer-input').props.value).toBe('take this image');
  expect(await screen.findByTestId('thumb-remove-pic.png-small')).toBeOnTheScreen();
  expect(screen.getByText(/✕ 401 Unauthorized/)).toBeOnTheScreen();
});

it('shows the photo-permission hint and clears it on the next pick attempt', async () => {
  fetchMessagesMock.mockResolvedValue(page([]));
  await render(<ChatScreen session={session} onBack={jest.fn()} />);
  await waitFor(() => expect(fetchMessagesMock).toHaveBeenCalled());

  ImagePicker.requestMediaLibraryPermissionsAsync.mockResolvedValue({ granted: false });
  await fireEvent.press(screen.getByTestId('composer-attach'));
  expect(await screen.findByText(/Photo access is off/)).toBeOnTheScreen();

  // permission granted in Settings → the retry clears the stale hint
  ImagePicker.requestMediaLibraryPermissionsAsync.mockResolvedValue({ granted: true });
  ImagePicker.launchImageLibraryAsync.mockResolvedValue({
    canceled: false,
    assets: [{ uri: 'ok.png' }],
  });
  await fireEvent.press(screen.getByTestId('composer-attach'));
  await screen.findByTestId('thumb-remove-ok.png-small');
  expect(screen.queryByText(/Photo access is off/)).toBeNull();
});

it('loads the older page when the inverted list reaches its end', async () => {
  fetchMessagesMock.mockResolvedValue({
    messages: [turn(3, 'assistant', 'newest reply')],
    total: 3,
    has_more: true,
    next_before: 3,
  });
  await render(<ChatScreen session={session} onBack={jest.fn()} />);
  await screen.findByText('newest reply');

  fetchMessagesMock.mockResolvedValue({
    messages: [turn(2, 'assistant', 'older reply'), turn(1, 'user', 'first message')],
    total: 3,
    has_more: false,
    next_before: null,
  });
  await fireEvent(screen.getByTestId('chat-list'), 'onEndReached');

  expect(await screen.findByText('older reply')).toBeOnTheScreen();
  expect(screen.getByText('first message')).toBeOnTheScreen();
  expect(fetchMessagesMock).toHaveBeenLastCalledWith('sid', 3);
  // fully paged → the start marker appears
  expect(screen.getByText('— start of conversation —')).toBeOnTheScreen();
});

it('the waveform button enters conversation mode and exit restores the composer', async () => {
  fetchMessagesMock.mockResolvedValue(page([turn(1, 'assistant', 'earlier reply')]));
  await render(<ChatScreen session={session} onBack={jest.fn()} />);
  await waitFor(() => expect(fetchMessagesMock).toHaveBeenCalled());

  await fireEvent.press(screen.getByTestId('composer-conversation'));
  expect(await screen.findByText('Your turn, talk now')).toBeOnTheScreen();
  expect(screen.queryByTestId('composer-input')).toBeNull();

  await fireEvent.press(screen.getByTestId('conversation-exit'));
  expect(await screen.findByTestId('composer-input')).toBeOnTheScreen();
});

describe('the model (ticket 39)', () => {
  const OPUS = { id: 'claude-opus-5-6', label: 'Opus 5.6' };
  const SONNET = { id: 'claude-sonnet-5-5', label: 'Sonnet 5.5' };
  const api = require('../../api/sessions');

  beforeEach(() => {
    fetchMessagesMock.mockResolvedValue(page([]));
    api.fetchModels.mockResolvedValue({ models: [OPUS, SONNET], default: OPUS });
    resumeStatusMock.mockResolvedValue({
      running: false, started_at: null, queued: [], queue_count: 0, model: { current: OPUS, next: null },
    });
  });

  it('shows the one in use and switches to another', async () => {
    api.pickModel.mockResolvedValue({ current: OPUS, next: SONNET });
    await render(<ChatScreen session={session} onBack={jest.fn()} />);
    expect(await screen.findByText('Opus 5.6')).toBeOnTheScreen();

    await fireEvent.press(screen.getByTestId('model-chip'));
    await fireEvent.press(await screen.findByTestId('model-claude-sonnet-5-5'));
    expect(api.pickModel).toHaveBeenCalledWith('sid', 'claude-sonnet-5-5');
    expect(await screen.findByText('Opus 5.6 → Sonnet 5.5')).toBeOnTheScreen();
  });

  it('says why a switch failed and keeps the old model', async () => {
    api.pickModel.mockRejectedValue(new Error("Can't reach the bridge"));
    await render(<ChatScreen session={session} onBack={jest.fn()} />);
    await fireEvent.press(await screen.findByTestId('model-chip'));
    await fireEvent.press(await screen.findByTestId('model-claude-sonnet-5-5'));
    expect(await screen.findByTestId('model-error')).toHaveTextContent("Can't reach the bridge");
    expect(screen.queryByText('Opus 5.6 → Sonnet 5.5')).toBeNull();
  });

  it('shows nothing on a bridge that does not send it', async () => {
    resumeStatusMock.mockResolvedValue({ running: false, started_at: null, queued: [], queue_count: 0 });
    await render(<ChatScreen session={session} onBack={jest.fn()} />);
    await waitFor(() => expect(resumeStatusMock).toHaveBeenCalled());
    expect(screen.queryByTestId('model-chip')).toBeNull();
  });
});

// ── Phone and Synced (ticket 41) ─────────────────────────────────────

describe('chat mode', () => {
  const idle = { running: false, started_at: null, queued: [], queue_count: 0 };
  const openTab = { open: true, busy: false, active: false, agents: 0, waiting: false };
  const synced = { ...idle, synced: { screen: null } };

  it('has no mode label on a bridge without Synced', async () => {
    fetchMessagesMock.mockResolvedValue(page([]));
    await render(<ChatScreen session={session} onBack={jest.fn()} />);
    await waitFor(() => expect(resumeStatusMock).toHaveBeenCalled());
    expect(screen.queryByTestId('mode-chip')).toBeNull();
  });

  it('starts on Synced when a tab is open, and explains both modes', async () => {
    fetchMessagesMock.mockResolvedValue(page([]));
    resumeStatusMock.mockResolvedValue({ ...synced, terminal: openTab });
    await render(<ChatScreen session={session} onBack={jest.fn()} />);
    expect(await screen.findByTestId('mode-chip')).toHaveTextContent(/Synced/);

    await fireEvent.press(screen.getByTestId('mode-chip'));
    expect(screen.getByText(/typed into this chat's iTerm tab/)).toBeOnTheScreen();
    expect(screen.getByText(/word by word\. Claude runs apart/)).toBeOnTheScreen();
    expect(screen.queryByTestId('mode-connectors')).toBeNull(); // Phone's switch

    await fireEvent.press(screen.getByTestId('mode-phone'));
    await waitFor(() => expect(screen.getByTestId('mode-chip')).toHaveTextContent(/Phone/));
    await fireEvent.press(screen.getByTestId('mode-chip'));
    expect(screen.getByTestId('mode-connectors').props.value).toBe(false);
  });

  it('shows what the Mac tab asks while a message waits', async () => {
    fetchMessagesMock.mockResolvedValue({
      ...page([]),
      status: {
        ...synced,
        queued: ['hi'],
        queue_count: 1,
        held: 'question',
        terminal: { ...openTab, waiting: true },
        queue_items: [{ id: 'a', preview: 'hi', text: 'hi', synced: true }],
        synced: { screen: 'red or blue?' },
      },
    });
    resumeStatusMock.mockResolvedValue({ ...synced, terminal: openTab, queued: ['hi'], queue_count: 1 });
    await render(<ChatScreen session={session} onBack={jest.fn()} />);
    expect(await screen.findByTestId('synced-screen')).toHaveTextContent('red or blue?');
    expect(screen.getByText(/waiting for an answer in the Mac tab/)).toBeOnTheScreen();
  });
});
