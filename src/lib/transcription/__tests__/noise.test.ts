import { isHum, withoutSounds } from '../noise';

it('a described sound is not something Ken said', () => {
  for (const t of ['[typing sounds]', '[BLANK_AUDIO]', '(music)', '*sighs*', '♪ ♪', ' [door] . ', '']) {
    expect(withoutSounds(t)).toBe('');
  }
  expect(withoutSounds(' Use the list [a, b] here. ')).toBe('Use the list [a, b] here.');
});

it('a hum is not an answer, a short word is', () => {
  for (const t of ['Mm-hmm.', 'Uh', 'Hmm, um.', '', '...']) expect(isHum(t)).toBe(true);
  for (const t of ['Yes.', 'No', 'Ok', 'Um, stop', 'sí']) expect(isHum(t)).toBe(false);
});
