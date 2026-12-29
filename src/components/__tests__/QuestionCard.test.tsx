// 1.18.0: what the Mac tab asks, answered with a tap.
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import QuestionCard from '../QuestionCard';
import type { TabQuestion } from '../../api/sessions';

const option = (label: string, over = {}) => ({ label, detail: '', checked: null, typed: false, ...over });
const trust: TabQuestion = {
  id: 'q1', kind: 'trust', text: 'Trust this folder?', cut: false,
  options: [option('No, exit'), option('Yes, I trust this folder')],
};

it('a tap sends that choice', async () => {
  const onAnswer = jest.fn(async () => null);
  await render(<QuestionCard question={trust} onAnswer={onAnswer} />);
  expect(screen.getByTestId('question-text')).toHaveTextContent('Trust this folder?');
  await fireEvent.press(screen.getByText('Yes, I trust this folder'));
  expect(onAnswer).toHaveBeenCalledWith(1, undefined, undefined);
});

it('one tap at a time, and a refusal is shown', async () => {
  let finish: (e: string | null) => void = () => {};
  const onAnswer = jest.fn(() => new Promise<string | null>((r) => (finish = r)));
  await render(<QuestionCard question={trust} onAnswer={onAnswer} />);
  await fireEvent.press(screen.getByTestId('question-option-1'));
  await fireEvent.press(screen.getByTestId('question-option-0'));
  expect(onAnswer).toHaveBeenCalledTimes(1);
  finish('the question changed');
  await waitFor(() => expect(screen.getByTestId('question-error')).toHaveTextContent('the question changed'));
});

it('Claude’s own field for an answer is always open', async () => {
  const onAnswer = jest.fn(async () => null);
  const q = { ...trust, kind: 'question' as const, options: [option('Red'), option('Type something else', { typed: true })] };
  await render(<QuestionCard question={q} onAnswer={onAnswer} />);
  expect(screen.queryByText('Type something else')).toBeNull(); // it is the field
  await fireEvent.changeText(screen.getByTestId('question-input'), ' violet ');
  await fireEvent.press(screen.getByTestId('question-send'));
  expect(onAnswer).toHaveBeenCalledWith(1, 'violet', undefined);
});

it('a permission can be refused with what to do instead; a folder has no field', async () => {
  const onAnswer = jest.fn(async () => null);
  const q = { ...trust, id: 'q9', kind: 'question' as const, options: [option('Yes'), option('No')] };
  const { rerender } = await render(<QuestionCard question={q} onAnswer={onAnswer} auto />);
  expect(screen.getByText(/Automatic mode answers/)).toBeOnTheScreen();
  await fireEvent.changeText(screen.getByTestId('question-input'), 'only a.txt');
  await fireEvent.press(screen.getByTestId('question-send'));
  expect(onAnswer).toHaveBeenCalledWith(1, undefined, 'only a.txt');
  await rerender(<QuestionCard question={trust} onAnswer={onAnswer} />);
  expect(screen.queryByTestId('question-input')).toBeNull();
});

it('checkboxes show their state', async () => {
  const q = { ...trust, options: [option('Cheese', { checked: true }), option('Ham', { checked: false }), option('Submit')] };
  await render(<QuestionCard question={q} onAnswer={jest.fn()} />);
  expect(screen.getByTestId('question-option-0').props.accessibilityState.checked).toBe(true);
  expect(screen.getByTestId('question-option-1').props.accessibilityState.checked).toBe(false);
});

it('says when it can only be answered at the Mac, or is cut', async () => {
  await render(<QuestionCard question={{ ...trust, options: [], cut: true }} onAnswer={jest.fn()} />);
  expect(screen.getByText(/Answer it at the Mac/)).toBeOnTheScreen();
  expect(screen.getByText(/isn’t shown here/)).toBeOnTheScreen();
});
