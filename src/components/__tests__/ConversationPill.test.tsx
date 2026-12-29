import { fireEvent, render, screen } from '@testing-library/react-native';
import ConversationPill from '../ConversationPill';

const noop = () => {};

function pill(overrides: Partial<Parameters<typeof ConversationPill>[0]> = {}) {
  return (
    <ConversationPill
      state="listening"
      transcript={null}
      onCancel={noop}
      onSendNow={noop}
      onInterrupt={noop}
      onExit={noop}
      {...overrides}
    />
  );
}

it('renders nothing when idle', async () => {
  await render(pill({ state: 'idle' }));
  expect(screen.queryByTestId('conversation-pill')).toBeNull();
});

it('says whose turn it is, with the step track and the mic level', async () => {
  await render(pill({ state: 'listening', level: 0.5 }));
  expect(screen.getByTestId('talk-title')).toHaveTextContent('Your turn, talk now');
  expect(screen.getByTestId('talk-level')).toBeTruthy();
  expect(screen.getByText('You')).toBeTruthy();
  expect(screen.getByText('Claude')).toBeTruthy();
  expect(screen.getByText('Reply')).toBeTruthy();
});

it('while Claude works it shows what it is doing', async () => {
  await render(pill({ state: 'waitingReply', wait: { queued: false, activity: 'Read ChatScreen.tsx' } }));
  expect(screen.getByTestId('talk-title')).toHaveTextContent(/Claude is working · 0:00/);
  expect(screen.getByTestId('talk-detail')).toHaveTextContent('Read ChatScreen.tsx');
});

it('a message held behind a busy Mac tab says so', async () => {
  await render(pill({ state: 'waitingReply', wait: { queued: true, activity: null } }));
  expect(screen.getByTestId('talk-title')).toHaveTextContent('Queued, the Mac is busy');
});

it('while speaking it shows the words being said', async () => {
  await render(pill({ state: 'speaking', caption: 'The build is done.' }));
  expect(screen.getByTestId('talk-caption')).toHaveTextContent('The build is done.');
});

it('confirming shows the transcript and cancel fires', async () => {
  const onCancel = jest.fn();
  await render(pill({ state: 'confirming', transcript: 'run the tests', onCancel }));
  expect(screen.getByTestId('conversation-transcript')).toHaveTextContent('“run the tests”');
  fireEvent.press(screen.getByTestId('conversation-cancel'));
  expect(onCancel).toHaveBeenCalled();
});

it('tapping the pill while listening does not interrupt', async () => {
  const onInterrupt = jest.fn();
  await render(pill({ state: 'listening', onInterrupt }));
  fireEvent.press(screen.getByTestId('conversation-pill'));
  expect(onInterrupt).not.toHaveBeenCalled();
});

it('tapping the pill while speaking interrupts', async () => {
  const onInterrupt = jest.fn();
  await render(pill({ state: 'speaking', onInterrupt }));
  fireEvent.press(screen.getByTestId('conversation-pill'));
  expect(onInterrupt).toHaveBeenCalled();
});

it('exit button fires onExit', async () => {
  const onExit = jest.fn();
  await render(pill({ state: 'waitingReply', onExit }));
  fireEvent.press(screen.getByTestId('conversation-exit'));
  expect(onExit).toHaveBeenCalled();
});

it('shows the newest words while Ken talks', async () => {
  await render(pill({ state: 'listening', heard: `start ${'word '.repeat(40)}the end` }));
  expect(screen.getByTestId('talk-heard')).toHaveTextContent(/^….*the end$/);
});

it('Send is there while Ken talks and during the countdown, not after', async () => {
  const onSendNow = jest.fn();
  const { rerender } = await render(pill({ state: 'listening', onSendNow }));
  await fireEvent.press(screen.getByTestId('conversation-send'));
  await rerender(pill({ state: 'confirming', transcript: 'hi', onSendNow }));
  await fireEvent.press(screen.getByTestId('conversation-send'));
  expect(onSendNow).toHaveBeenCalledTimes(2);
  await rerender(pill({ state: 'waitingReply', onSendNow }));
  expect(screen.queryByTestId('conversation-send')).toBeNull();
});

it('while Claude works a mic adds a message, and never mind goes back', async () => {
  const onAddMore = jest.fn();
  const onDropAdding = jest.fn();
  const onStopWork = jest.fn();
  const { rerender } = await render(pill({ state: 'waitingReply', onAddMore, onDropAdding, onStopWork, watching: true }));
  await fireEvent.press(screen.getByTestId('conversation-add'));
  expect(onAddMore).toHaveBeenCalled();
  await fireEvent.press(screen.getByTestId('conversation-stop'));
  expect(onStopWork).toHaveBeenCalled();
  expect(screen.getByTestId('talk-hint')).toHaveTextContent('Mic on: talk to interrupt');
  await rerender(pill({ state: 'listening', adding: 'extra', onAddMore, onDropAdding }));
  expect(screen.getByTestId('talk-title')).toHaveTextContent(/Claude keeps working/);
  await fireEvent.press(screen.getByTestId('conversation-drop'));
  expect(onDropAdding).toHaveBeenCalled();
});

it('while speaking a button cuts in, and a voice that cut in can be dropped', async () => {
  const onInterrupt = jest.fn();
  const onDropAdding = jest.fn();
  const { rerender } = await render(pill({ state: 'speaking', onInterrupt }));
  await fireEvent.press(screen.getByTestId('conversation-cut'));
  expect(onInterrupt).toHaveBeenCalledTimes(1);
  await rerender(pill({ state: 'listening', adding: 'instead', heard: 'some tv show', onDropAdding }));
  expect(screen.getByTestId('talk-title')).toHaveTextContent(/stops when you finish/);
  await fireEvent.press(screen.getByTestId('conversation-drop'));
  expect(onDropAdding).toHaveBeenCalled();
});

it('the subtitle points at the word being said', async () => {
  await render(pill({ state: 'speaking', caption: 'The build is done.', captionAt: 4 }));
  expect(screen.getByTestId('talk-word')).toHaveTextContent('build');
  expect(screen.getByTestId('talk-caption')).toHaveTextContent('The build is done.');
});

it('says which engines are in use, and why when they are not the chosen ones', async () => {
  const fine = { voice: { name: 'Ryan', problem: null }, writing: { name: 'Whisper', problem: null } };
  const { rerender } = await render(pill({ engines: fine }));
  expect(screen.getByTestId('talk-engines')).toHaveTextContent('Whisper writes, Ryan speaks');
  await rerender(pill({ engines: { ...fine, writing: { name: 'Apple', problem: "Whisper isn't downloaded" } } }));
  expect(screen.getByTestId('talk-engines')).toHaveTextContent("Whisper isn't downloaded, so Apple writes your words.");
});
