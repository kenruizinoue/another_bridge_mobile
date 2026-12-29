import { createLiveText } from '../liveText';

const run = (steps: [string, boolean][]) => {
  const live = createLiveText();
  steps.forEach(([t, f]) => live.push(t, f));
  return live.text();
};

it('newer words replace the guess before', () => {
  expect(run([['how', false], ['how does', false], ['How does it work?', true]])).toBe('How does it work?');
});

it('after a pause the next part is added, not swapped in', () => {
  expect(run([['Run the tests', true], [' and', false], [' and then commit', true]])).toBe('Run the tests and then commit');
});

it('a closing result that repeats is not said twice', () => {
  expect(run([['Run the tests', true], ['Run the tests', true]])).toBe('Run the tests');
  expect(run([['One', true], [' two', true], ['One two three', true]])).toBe('One two three');
});

it('a restart without a final keeps the first part', () => {
  expect(run([['please run all the tests now', false], ['then', false], ['then commit', true]])).toBe(
    'please run all the tests now then commit',
  );
});

it('an empty closing result loses nothing', () => {
  expect(run([['hello', false], ['', true]])).toBe('hello');
});
