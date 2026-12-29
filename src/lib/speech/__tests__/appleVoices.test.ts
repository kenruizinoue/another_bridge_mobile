import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Speech from 'expo-speech';
import { chooseVoice, refreshVoices, usable, voiceFor, voicesFor } from '../appleVoices';
import { expoSpeaker } from '../expoSpeaker';

const v = (identifier: string, language: string, quality = 'Default') => ({
  identifier,
  language,
  quality,
  name: identifier.split('.').pop() ?? '',
});
const BASIC = v('com.apple.voice.compact.en-US.Samantha', 'en-US');
const ENHANCED = v('com.apple.voice.enhanced.en-US.Evan', 'en-US', 'Enhanced');
const PREMIUM_GB = v('com.apple.voice.premium.en-GB.Serena', 'en-GB');
const PREMIUM = v('com.apple.voice.premium.en-US.Zoe', 'en-US');
const SPANISH = v('com.apple.voice.enhanced.es-MX.Paulina', 'es-MX', 'Enhanced');
const JOKE = v('com.apple.speech.synthesis.voice.Bubbles', 'en-US');

const installed = async (...list: ReturnType<typeof v>[]) => {
  (Speech.getAvailableVoicesAsync as jest.Mock).mockResolvedValue(list);
  await refreshVoices();
};
beforeEach(() => AsyncStorage.clear());

it('puts the best first, without the joke voices', () => {
  expect(usable([JOKE, BASIC, ENHANCED, PREMIUM_GB, PREMIUM]).map((x) => [x.name, x.level])).toEqual([
    ['Zoe', 3],
    ['Serena', 3],
    ['Evan', 2],
    ['Samantha', 1],
  ]);
});

it('uses the best installed voice of the language, any accent', async () => {
  await installed(BASIC, ENHANCED, PREMIUM, SPANISH);
  expect(voiceFor('en-US')?.name).toBe('Zoe');
  expect(voiceFor('es-ES')?.name).toBe('Paulina');
});

it('leaves it to iOS when only basic ones are there', async () => {
  await installed(BASIC);
  expect(voiceFor('en-US')).toBeUndefined();
});

it("keeps Ken's pick, until he deletes that voice", async () => {
  await installed(BASIC, ENHANCED, PREMIUM);
  await chooseVoice(voicesFor('en-US')[1]);
  await refreshVoices();
  expect(voiceFor('en-US')?.name).toBe('Evan');
  await installed(BASIC, PREMIUM);
  expect(voiceFor('en-US')?.name).toBe('Zoe');
});

it('speaks with it', async () => {
  (Speech.getAvailableVoicesAsync as jest.Mock).mockResolvedValue([PREMIUM]);
  await expoSpeaker.prewarm?.();
  void expoSpeaker.speak('hi', { language: 'en-US' });
  expect((Speech.speak as jest.Mock).mock.lastCall[1]).toMatchObject({ voice: PREMIUM.identifier });
});
