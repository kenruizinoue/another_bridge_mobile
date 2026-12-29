// 1.19.0: the automatic mode switch.
import { Alert } from 'react-native';
import { fireEvent, render, screen } from '@testing-library/react-native';
import ChatModePicker from '../ChatModePicker';

const base = { mode: 'synced' as const, connectors: false, onPick: jest.fn(), onConnectors: jest.fn() };

it('turning it on asks first; turning it off does not', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  const onAuto = jest.fn();
  const { rerender } = await render(<ChatModePicker {...base} auto={{ on: false, answers: [] }} onAuto={onAuto} />);
  expect(screen.queryByTestId('auto-chip')).toBeNull();
  await fireEvent.press(screen.getByTestId('mode-chip'));
  await fireEvent(screen.getByTestId('mode-auto'), 'valueChange', true);
  expect(onAuto).not.toHaveBeenCalled();
  alert.mock.calls[0][2]?.[1].onPress?.();
  expect(onAuto).toHaveBeenLastCalledWith(true);

  const answers = [{ at: 0, asked: 'Bash command\nrm -rf ~', choice: 'No', refused: true }];
  await rerender(<ChatModePicker {...base} auto={{ on: true, answers }} onAuto={onAuto} />);
  expect(screen.getByTestId('auto-chip')).toBeOnTheScreen();
  expect(screen.getByText(/Refused: Bash command rm -rf ~/)).toBeOnTheScreen();
  await fireEvent(screen.getByTestId('mode-auto'), 'valueChange', false);
  expect(onAuto).toHaveBeenLastCalledWith(false);
});

it('an older bridge has no switch', async () => {
  await render(<ChatModePicker {...base} />);
  await fireEvent.press(screen.getByTestId('mode-chip'));
  expect(screen.queryByTestId('mode-auto')).toBeNull();
});
