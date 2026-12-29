// Which of the iPhone's own voices speaks (1.25.0). iOS gives apps the small
// basic voice unless they name another one. The Enhanced and Premium voices
// are free, but only Ken can download them, in iOS Settings; once there, the
// best one is used by itself.
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Speech from 'expo-speech';

export type AppleVoice = {
  id: string;
  name: string;
  language: string;
  /** 3 Premium, 2 Enhanced, 1 basic. */
  level: 1 | 2 | 3;
};
export const LEVEL_NAME = { 1: 'basic', 2: 'Enhanced', 3: 'Premium' } as const;

/** Where the accents are the same quality, this one goes first. */
const HOME: Record<string, string> = { en: 'en-US', es: 'es-MX' };
const short = (language: string) => language.slice(0, 2).toLowerCase();
const keyFor = (language: string) => `speech-apple-voice:${short(language)}`;

let voices: AppleVoice[] = [];
const chosen: Record<string, string | null> = {};

/** The usable voices of a list from iOS, best first. The library reports
 *  Premium as "Default", so the level comes from the voice's id. */
export function usable(list: { identifier: string; name: string; language: string; quality?: string }[]): AppleVoice[] {
  const out = list.flatMap((v): AppleVoice[] => {
    // Robot and joke voices have other ids.
    if (!v.identifier.startsWith('com.apple.voice.')) return [];
    const level = v.identifier.includes('.premium.')
      ? 3
      : v.identifier.includes('.enhanced.') || v.quality === 'Enhanced'
        ? 2
        : 1;
    return [{ id: v.identifier, name: v.name.replace(/\s*\(.*\)$/, ''), language: v.language, level }];
  });
  const home = (v: AppleVoice) => (v.language === HOME[short(v.language)] ? 0 : 1);
  return out.sort((a, b) => b.level - a.level || home(a) - home(b) || a.name.localeCompare(b.name));
}

/** Read what is installed now: a download in iOS Settings shows up here. */
export async function refreshVoices(): Promise<void> {
  try {
    voices = usable(await Speech.getAvailableVoicesAsync());
    for (const language of Object.keys(HOME)) chosen[language] = await AsyncStorage.getItem(keyFor(language));
  } catch {
    // iOS picks its own voice
  }
}

export const voicesFor = (language: string) => voices.filter((v) => short(v.language) === short(language));

/** Ken's pick while it is installed, else the best. Undefined = let iOS pick:
 *  a basic voice is no better than its own choice. */
export function voiceFor(language: string): AppleVoice | undefined {
  const mine = voicesFor(language);
  return mine.find((v) => v.id === chosen[short(language)]) ?? mine.find((v) => v.level > 1);
}

export async function chooseVoice(voice: AppleVoice): Promise<void> {
  chosen[short(voice.language)] = voice.id;
  await AsyncStorage.setItem(keyFor(voice.language), voice.id);
}
