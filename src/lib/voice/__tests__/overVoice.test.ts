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

it('a misheard echo is not Ken either', () => {
  // December 30, 2026: the phone sent its own warning as his message.
  const hold = 'The Mac tab has unsent text, so your message is waiting. Clear it there, or switch to Phone mode.';
  for (const talking of [true, false]) {
    expect(own("The max tap hasn't sent text", hold, talking)).toBeNull();
    expect(own("the max tap hasn't sent text so your massage is wading", hold, talking)).toBeNull();
    expect(own("The max tap hasn't sent text no tell me about bridges", hold, talking)).toBe('no tell me about bridges');
    expect(own('can you show me the files from yesterday', hold, talking)).toBe('can you show me the files from yesterday');
    expect(own('stop', hold, talking)).toBe('stop');
  }
});

it('a half written word and a misheard short sentence are not Ken (December 31, 2026)', () => {
  const said = "Let me look. I'll check what happened on your drive in the trace, and what stops talk mode when Waze or Maps is";
  expect(own("Let me look I'll check what happened on your drive in the trace and what stop", said)).toBeNull();
  expect(own("Let me look I'll check what happened on your drive in the trace and what stops talk mode", said)).toBeNull();
  expect(own('stop', said)).toBe('stop');
  expect(ownWordsStart("I'm almost", "I'm on it.", false, true)).toBe(-1);
  expect(ownWordsStart("I'm almost home now", "I'm on it.", false, true)).toBe(0);
  expect(ownWordsStart("I'm almost", "I'm on it.", false, false)).toBe(0);
});
