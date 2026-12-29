import AsyncStorage from '@react-native-async-storage/async-storage';
import { setAudioModeAsync, setIsAudioActiveAsync } from 'expo-audio';
import { ExpoSpeechRecognitionModule } from 'expo-speech-recognition';
import { configureTalkAudioSession } from '../../transcription/recording';
import { holdAudio } from '../audioHold';
import { getMusicMode, setMusicMode, talkSession } from '../music';

const m = ExpoSpeechRecognitionModule as unknown as Record<string, jest.Mock>;
const mode = setAudioModeAsync as jest.Mock;
let now: ReturnType<typeof talkSession>;

beforeEach(async () => {
  await AsyncStorage.clear();
  jest.clearAllMocks();
  now = { ...talkSession('off'), categoryOptions: [] };
  m.getAudioSessionCategoryAndOptionsIOS = jest.fn(() => now);
  m.setCategoryIOS = jest.fn((s) => (now = s));
});

it('is off until Ken turns it on, and talk mode then has the audio alone', async () => {
  expect(await getMusicMode()).toBe('off');
  await configureTalkAudioSession();
  expect(mode).toHaveBeenCalledWith(expect.objectContaining({ interruptionMode: 'doNotMix' }));
  expect(m.setCategoryIOS).not.toHaveBeenCalled();
});

it('with the iPhone mic, Bluetooth keeps its good sound', async () => {
  await setMusicMode('phoneMic');
  await configureTalkAudioSession();
  const { categoryOptions } = m.setCategoryIOS.mock.calls[0][0];
  expect(categoryOptions).toEqual(expect.arrayContaining(['mixWithOthers', 'duckOthers', 'allowBluetoothA2DP']));
  expect(categoryOptions).not.toContain('allowBluetooth');
  expect(talkSession('headsetMic').categoryOptions).toContain('allowBluetooth');
});

it('sets the audio once, not every turn', async () => {
  await setMusicMode('phoneMic');
  await Promise.all([configureTalkAudioSession(), configureTalkAudioSession()]);
  expect(mode).toHaveBeenCalledTimes(1);
  expect(m.setCategoryIOS).toHaveBeenCalledTimes(1);
});

it('shares the audio before switching it on, or iOS stops the music', async () => {
  await setMusicMode('headsetMic');
  await holdAudio(true);
  expect(m.setCategoryIOS.mock.invocationCallOrder[0]).toBeLessThan(
    (setIsAudioActiveAsync as jest.Mock).mock.invocationCallOrder[0],
  );
});
