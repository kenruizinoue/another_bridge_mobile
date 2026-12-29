import { captionPage } from '../captionPage';

const TEXT = 'One two three four';

it('marks the word being said', () => {
  expect(captionPage(TEXT, null)).toEqual({ said: '', now: '', rest: TEXT });
  expect(captionPage(TEXT, 0)).toEqual({ said: '', now: 'One', rest: 'two three four' });
  expect(captionPage(TEXT, 5)).toEqual({ said: 'One', now: 'two', rest: 'three four' });
  expect(captionPage(TEXT, 99)).toEqual({ said: 'One two three', now: 'four', rest: '' });
});

it('turns the page when the voice gets there', () => {
  expect(captionPage(TEXT, 4, 8)).toEqual({ said: 'One', now: 'two', rest: '' });
  expect(captionPage(TEXT, 8, 8)).toEqual({ said: '', now: 'three', rest: '' });
  expect(captionPage('', 0)).toEqual({ said: '', now: '', rest: '' });
});
