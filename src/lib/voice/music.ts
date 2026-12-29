// Music from another app (Spotify) goes on during talk mode, quieter
// (1.30.0). Off by default: talk mode then has the audio to itself. Meant
// for headphones; from the speaker the mic takes lyrics for Ken's words.
//
// Bluetooth has two ways to work: good sound without its mic, or its mic
// with everything sounding like a phone call. So Ken picks the mic.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { AVAudioSessionCategory, AVAudioSessionCategoryOptions, AVAudioSessionMode } from 'expo-speech-recognition';

export type MusicMode = 'off' | 'phoneMic' | 'headsetMic';
const KEY = 'talk-music';

export async function getMusicMode(): Promise<MusicMode> {
  const value = await AsyncStorage.getItem(KEY);
  return value === 'phoneMic' || value === 'headsetMic' ? value : 'off';
}
export async function setMusicMode(mode: MusicMode): Promise<void> {
  await AsyncStorage.setItem(KEY, mode);
}

/** The iPhone's audio session for talk mode. Everything in talk mode asks
 *  for the same one, so nothing switches between turns. */
export function talkSession(mode: MusicMode) {
  const o = AVAudioSessionCategoryOptions;
  return {
    category: AVAudioSessionCategory.playAndRecord,
    categoryOptions: [
      o.defaultToSpeaker,
      mode === 'phoneMic' ? o.allowBluetoothA2DP : o.allowBluetooth,
      // Lowered for the whole talk: iOS brings the volume back only when
      // the audio is let go, and that would close the mic.
      ...(mode === 'off' ? [] : [o.mixWithOthers, o.duckOthers]),
    ],
    mode: AVAudioSessionMode.default,
  };
}
