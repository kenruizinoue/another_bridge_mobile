// The parser is unit-tested in lib/__tests__/markdown.test.ts; these pin
// the AST → RN mapping: markers, code verbatimness, and inline splitting.
import { fireEvent, render, screen } from '@testing-library/react-native';
import Markdown from '../Markdown';

it('renders headings, paragraphs, and both list markers', async () => {
  await render(<Markdown content={'# Title\n\nbody text\n\n- item one\n2) item two'} />);
  expect(screen.getByText('Title')).toBeOnTheScreen();
  expect(screen.getByText('body text')).toBeOnTheScreen();
  expect(screen.getByText('•')).toBeOnTheScreen();
  expect(screen.getByText('item one')).toBeOnTheScreen();
  expect(screen.getByText('2.')).toBeOnTheScreen();
  expect(screen.getByText('item two')).toBeOnTheScreen();
});

it('keeps fenced code verbatim, markdown markers included', async () => {
  await render(<Markdown content={'```py\nx = "**not bold**"\n- not a list\n```'} />);
  expect(screen.getByText('x = "**not bold**"\n- not a list')).toBeOnTheScreen();
});

it('scrolls a code block sideways instead of wrapping its lines', async () => {
  const line = '[x * x for x in nums]                      # [1, 4, 9, 16]   list';
  await render(<Markdown content={'```py\n' + line + '\n```'} />);
  const box = screen.getByTestId('md-code');
  expect(box.props.horizontal).toBe(true);
  expect(screen.getByText(line)).toBeOnTheScreen();
});

it('splits inline tokens out of the surrounding text', async () => {
  await render(<Markdown content={'use `npm test` to *verify* the **suite**'} />);
  expect(screen.getByText('npm test')).toBeOnTheScreen();
  expect(screen.getByText('verify')).toBeOnTheScreen();
  expect(screen.getByText('suite')).toBeOnTheScreen();
  // the raw marked-up string never renders
  expect(screen.queryByText(/\*\*suite\*\*/)).toBeNull();
});

it('renders empty content as nothing', async () => {
  await render(<Markdown content="" />);
  const root = screen.toJSON() as { type: string; children: unknown[] | null };
  expect(root.type).toBe('View');
  expect(root.children ?? []).toHaveLength(0);
});

it('renders every heading level with a distinct size', async () => {
  await render(<Markdown content={'# One\n## Two\n### Three'} />);
  expect(screen.getByText('One')).toBeOnTheScreen();
  expect(screen.getByText('Two')).toBeOnTheScreen();
  expect(screen.getByText('Three')).toBeOnTheScreen();
  // h1 > h2 > h3 sizes from the theme all appear in the tree
  const json = JSON.stringify(screen.toJSON());
  for (const px of [20, 17, 15]) expect(json).toContain(`"fontSize":${px}`);
});

it('turns file paths into links only when a handler is given', async () => {
  const onPathPress = jest.fn();
  const text = 'Done. Video at `~/agent_outputs/a/gpt.mp4` and cover ~/agent_outputs/a/cover.png.';
  await render(<Markdown content={text} onPathPress={onPathPress} />);
  await fireEvent.press(screen.getByTestId('path-link-~/agent_outputs/a/gpt.mp4'));
  expect(onPathPress).toHaveBeenCalledWith('~/agent_outputs/a/gpt.mp4');
  await fireEvent.press(screen.getByTestId('path-link-~/agent_outputs/a/cover.png'));
  expect(onPathPress).toHaveBeenLastCalledWith('~/agent_outputs/a/cover.png');
});

it('leaves paths as plain text without a handler', async () => {
  await render(<Markdown content={'See ~/agent_outputs/a/gpt.mp4'} />);
  expect(screen.queryByTestId('path-link-~/agent_outputs/a/gpt.mp4')).toBeNull();
});

describe('1.14.1: tables, rules, quotes, tasks and links', () => {
  const { Linking } = require('react-native');

  it('draws a table as a grid of cells with no pipe characters left', async () => {
    await render(<Markdown content={'| Name | Size |\n|---|--:|\n| **app** | 3.0 GB |\n| sdk | 4.7 GB |'} />);
    expect(screen.getByTestId('md-table')).toBeOnTheScreen();
    for (const cell of ['Name', 'Size', 'app', '3.0 GB', 'sdk', '4.7 GB']) {
      expect(screen.getByText(cell)).toBeOnTheScreen();
    }
    expect(screen.queryByText(/\|/)).toBeNull();
    expect(screen.queryByText(/---/)).toBeNull();
  });

  it('draws rules and quotes instead of their markers', async () => {
    await render(<Markdown content={'one\n\n---\n\n> quoted'} />);
    expect(screen.getByTestId('md-rule')).toBeOnTheScreen();
    expect(screen.getByTestId('md-quote')).toBeOnTheScreen();
    expect(screen.getByText('quoted')).toBeOnTheScreen();
    expect(screen.queryByText(/^---$/)).toBeNull();
  });

  it('shows task boxes and nested bullets', async () => {
    await render(<Markdown content={'- [x] done\n- [ ] todo\n- top\n  - child'} />);
    expect(screen.getByText('[x]')).toBeOnTheScreen();
    expect(screen.getByText('[ ]')).toBeOnTheScreen();
    expect(screen.getByText('◦')).toBeOnTheScreen();
    expect(screen.getByText('child')).toBeOnTheScreen();
  });

  it('draws code inside bold as code, without backticks', async () => {
    await render(<Markdown content={'**open `a.py` now**'} />);
    expect(screen.getByText('a.py')).toBeOnTheScreen();
    expect(screen.queryByText(/`/)).toBeNull();
  });

  it('opens web links outside and file links in the Files view', async () => {
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
    const onPathPress = jest.fn();
    await render(
      <Markdown content={'[docs](https://x.dev/a) and [cover](~/agent_outputs/a/c.png)'} onPathPress={onPathPress} />,
    );
    await fireEvent.press(screen.getByTestId('md-link-https://x.dev/a'));
    expect(open).toHaveBeenCalledWith('https://x.dev/a');
    await fireEvent.press(screen.getByTestId('md-link-~/agent_outputs/a/c.png'));
    expect(onPathPress).toHaveBeenCalledWith('~/agent_outputs/a/c.png');
    expect(screen.queryByText(/\]\(/)).toBeNull();
    open.mockRestore();
  });
});

it('shows the spoken part of a talk-mode reply as its own row (ticket 38)', async () => {
  await render(<Markdown content={'SPEECH: The build is done.\n\nDetails here.'} />);
  expect(screen.getByTestId('md-spoken')).toHaveTextContent(/The build is done\./);
  expect(screen.queryByText(/SPEECH:/)).toBeNull();
});
