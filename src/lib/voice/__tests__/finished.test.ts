import { soundsFinished } from '../finished';

it('a whole thought is finished, a pause inside one is not', () => {
  // What Parakeet wrote in Ken's pauses on December 30, 2026.
  expect(soundsFinished('I am seeing if the input text box for another bridge is available or not.')).toBe(true);
  expect(soundsFinished('I am testing right now. I am')).toBe(false);
  expect(soundsFinished('whatever you decide is good, and')).toBe(false);
  expect(soundsFinished('¿Puedes revisar esto por favor?')).toBe(true);
  expect(soundsFinished('OK.')).toBe(false);
  expect(soundsFinished('I was thinking about...')).toBe(false);
  expect(soundsFinished(null)).toBe(false);
});
