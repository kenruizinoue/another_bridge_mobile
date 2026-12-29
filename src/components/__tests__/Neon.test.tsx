import { act, fireEvent, render, screen } from '@testing-library/react-native';
import SessionCard from '../SessionCard';
import { NeonSpinner } from '../Neon';

jest.mock('../../../modules/neon', () => {
  const { View } = require('react-native');
  return { NeonNativeView: (props: object) => <View testID="neon" {...props} /> };
});

const card = (active: boolean) => ({
  session_id: 's1',
  title: 'Demo',
  cwd: null,
  project: 'demo',
  message_count: 2,
  created_at: null,
  last_activity: 0,
  size_bytes: 1,
  terminal: { open: true, busy: active, active, agents: 0 },
});

it('circles the card of a working chat, and only frames the others', async () => {
  const view = await render(<SessionCard card={card(true)} />);
  expect(screen.getByTestId('neon').props).toMatchObject({ light: 'card', halo: 0.6 });
  await view.rerender(<SessionCard card={card(false)} />);
  expect(screen.getByTestId('neon').props).toMatchObject({ light: 'none', frame: 'faint', halo: 0 });
});

it('lights a touched card, and lets go a moment later', async () => {
  jest.useFakeTimers();
  await render(<SessionCard card={card(false)} />);
  await fireEvent(screen.getByTestId('session-card-s1'), 'pressIn');
  expect(screen.getByTestId('neon').props.light).toBe('card');
  await fireEvent(screen.getByTestId('session-card-s1'), 'pressOut');
  expect(screen.getByTestId('neon').props.light).toBe('card');
  await act(async () => {
    jest.advanceTimersByTime(700);
  });
  expect(screen.getByTestId('neon').props.light).toBe('none');
  jest.useRealTimers();
});

it('spins in its own color when it has one', async () => {
  await render(<NeonSpinner color="#ff6b6b" />);
  expect(screen.getByTestId('neon').props).toMatchObject({ light: 'track', tint: '#ff6b6b' });
});
