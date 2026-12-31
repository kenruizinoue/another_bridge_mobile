import { stillWorkingLine } from '../stillWorking';

it('starts short, then says how long it has been', () => {
  expect(stillWorkingLine(0, 9000, 'en')).toBe("I'm on it.");
  expect(stillWorkingLine(0, 50_000, 'en')).toBe('Still on it, one minute so far.');
  expect(stillWorkingLine(1, 28_000, 'en')).toBe('Still working on it.');
  expect(stillWorkingLine(3, 185_000, 'en')).toBe('Still on it, 3 minutes so far.');
  expect(stillWorkingLine(1, 60_000, 'es')).toBe('Sigo en eso, llevo un minuto.');
});
