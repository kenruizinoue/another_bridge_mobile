import { isJustStop, ownWordsStart, wordsFrom } from '../overVoice';

const ALOUD = 'A car engine burns tiny amounts of fuel inside sealed cylinders.';
const own = (heard: string, aloud = ALOUD, talking = true) => {
  const start = ownWordsStart(heard, aloud, talking);
  return start < 0 ? null : wordsFrom(heard, start);
};

it("the phone's own voice is not Ken", () => {
  expect(own('a car engine burns tiny')).toBeNull();
  expect(own('fuel')).toBeNull();
  expect(own('burns tiny amounts often fuel inside')).toBeNull();
});

it('his words count, without what the phone said before them', () => {
  expect(own('no tell me about bridges')).toBe('no tell me about bridges');
  expect(own('a car engine burns no tell me about bridges')).toBe('no tell me about bridges');
});

it('a scrap is not enough, fewer words are when nothing is said', () => {
  expect(own('uh huh')).toBeNull();
  expect(own('hm', '', false)).toBeNull();
  expect(own('actually use blue', '', false)).toBe('actually use blue');
});

it('stop works alone, in both languages', () => {
  expect(own('Stop')).toBe('Stop');
  expect(own('sealed cylinders espera')).toBe('espera');
  expect(['Stop.', 'ya para', 'Párale', '¡Detente!'].every(isJustStop)).toBe(true);
  expect(isJustStop('stop the server')).toBe(false);
});
