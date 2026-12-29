// The live reply renders markdown while it streams (1.14.1): no raw `**`
// or table pipes on screen before the turn ends.
import { render, screen } from '@testing-library/react-native';
import StreamingTurn from '../StreamingTurn';

it('renders streamed markdown, a half-sent table included, with the cursor', async () => {
  await render(<StreamingTurn text={'**Done.** Sizes:\n\n| App | GB |\n|---|---|\n| sdk | 4.7'} tools={[]} />);
  expect(screen.getByText('Done.')).toBeOnTheScreen();
  expect(screen.getByTestId('md-table')).toBeOnTheScreen();
  expect(screen.getByText('4.7')).toBeOnTheScreen();
  expect(screen.getByText('▋')).toBeOnTheScreen();
  expect(screen.queryByText(/\*\*/)).toBeNull();
});
