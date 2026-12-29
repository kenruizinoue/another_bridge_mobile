// 1.13.0: what redraws. Markdown is swapped for a render counter, so each
// count is one redraw of an assistant row (TurnRow draws Markdown every
// time it renders). The rest is the real screen, hooks and list.
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import ChatScreen from '../ChatScreen';
import { fetchMessages, resumeSessionStream, resumeStatus, type StreamHandlers } from '../../api/sessions';
import type { MessagesPage, SessionCard, Turn } from '../../api/types';
import { saveCachedChat } from '../../lib/localCache';

jest.mock('../../api/sessions', () => ({
  enqueueResume: jest.fn(),
  openOnMac: jest.fn(),
  fetchMessages: jest.fn(),
  resumeSessionStream: jest.fn(),
  resumeStatus: jest.fn(),
}));
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);
jest.mock('../../components/Markdown', () => {
  const React = require('react');
  const { Text } = require('react-native');
  const renders: Record<string, number> = {};
  // Counts saved turns only: the live reply (1.14.1) is markdown too and
  // is meant to redraw on every chunk.
  const CountingMarkdown = ({ content, live }: { content: string; live?: boolean }) => {
    if (!live) renders[content] = (renders[content] ?? 0) + 1;
    return React.createElement(Text, null, content);
  };
  return { __esModule: true, default: CountingMarkdown, renders };
});

const { renders } = require('../../components/Markdown') as { renders: Record<string, number> };
const fetchMessagesMock = fetchMessages as jest.MockedFunction<typeof fetchMessages>;
const resumeStatusMock = resumeStatus as jest.MockedFunction<typeof resumeStatus>;
const streamMock = resumeSessionStream as jest.MockedFunction<typeof resumeSessionStream>;

const session: SessionCard = {
  session_id: 'sid',
  title: 'A session',
  cwd: '/repo',
  project: 'repo',
  message_count: 4,
  created_at: null,
  last_activity: 1,
  size_bytes: 1,
};

const turn = (index: number, role: Turn['role'], text: string): Turn => ({
  index,
  uuid: `u${index}`,
  role,
  text,
  tool_calls: 0,
  tools: [],
  timestamp: null,
});

const page = (messages: Turn[], after?: number): MessagesPage => ({
  messages,
  total: messages.length,
  has_more: false,
  next_before: null,
  ...(after !== undefined && { after }),
});

const history = [
  turn(3, 'assistant', 'second reply'),
  turn(2, 'user', 'second question'),
  turn(1, 'assistant', 'first reply'),
  turn(0, 'user', 'first question'),
];

beforeEach(() => {
  jest.clearAllMocks();
  for (const key of Object.keys(renders)) delete renders[key];
  resumeStatusMock.mockResolvedValue({ running: false, started_at: null, queued: [], queue_count: 0 });
});

it('a streamed chunk redraws only the live reply, never the rows above it', async () => {
  fetchMessagesMock.mockResolvedValue(page(history));
  let handlers!: StreamHandlers;
  streamMock.mockImplementation((_sid, _msg, h) => {
    handlers = h;
    return () => {};
  });
  await render(<ChatScreen session={session} onBack={jest.fn()} />);
  await screen.findByText('second reply');

  await fireEvent.changeText(screen.getByTestId('composer-input'), 'go on');
  await fireEvent.press(screen.getByTestId('composer-send'));
  await act(async () => handlers.onText('Working'));
  expect(screen.getByText(/Working/)).toBeOnTheScreen();
  const settled = { ...renders };

  // a long reply streams in, chunk by chunk
  let shown = 'Working';
  for (const w of ['on', 'it', 'now', 'and', 'still', 'going']) {
    shown += ` ${w}`;
    await act(async () => handlers.onText(` ${w}`));
    await waitFor(() => expect(screen.getByText(new RegExp(shown))).toBeOnTheScreen());
  }
  expect(screen.getByText(/Working on it now and still going/)).toBeOnTheScreen();
  expect(renders).toEqual(settled);
  expect(renders['second reply']).toBe(1);
  expect(renders['first reply']).toBe(1);
});

it('a quiet catch-up redraws nothing, and new turns draw only themselves', async () => {
  fetchMessagesMock.mockResolvedValue(page(history));
  await render(<ChatScreen session={session} onBack={jest.fn()} />);
  await screen.findByText('second reply');

  fetchMessagesMock.mockResolvedValue(page([], 3));
  await fireEvent.press(screen.getByTestId('chat-refresh'));
  await waitFor(() => expect(fetchMessagesMock).toHaveBeenLastCalledWith('sid', null, 50, 3, true));
  expect(renders).toEqual({ 'second reply': 1, 'first reply': 1 });

  fetchMessagesMock.mockResolvedValue(page([turn(5, 'assistant', 'third reply'), turn(4, 'user', 'third question')], 3));
  await fireEvent.press(screen.getByTestId('chat-refresh'));
  await screen.findByText('third reply');
  expect(renders).toEqual({ 'third reply': 1, 'second reply': 1, 'first reply': 1 });
});

it('a chat kept on the phone opens without the loading spinner', async () => {
  await saveCachedChat('sid', { turns: history, nextBefore: null, hasMore: false });
  fetchMessagesMock.mockReturnValue(new Promise(() => {})); // the Mac hasn't answered
  await render(<ChatScreen session={session} onBack={jest.fn()} />);

  expect(screen.getByText('second reply')).toBeOnTheScreen();
  expect(screen.queryByText('Loading conversation…')).toBeNull();
});
