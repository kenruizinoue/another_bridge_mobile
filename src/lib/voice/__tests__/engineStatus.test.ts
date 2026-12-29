import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, renderHook } from '@testing-library/react-native';
import { whisperModel } from '../../transcription/whisperModel';
import { liveIsFinal } from '../../transcription/liveCapture';
import { checkVoice, checkWriting, refreshEngines, reportWriting, useEngineStatus } from '../engineStatus';

const fetchMock = jest.fn();
beforeEach(async () => {
  await AsyncStorage.clear();
  global.fetch = fetchMock as never;
});
afterEach(() => jest.restoreAllMocks());

it('the Mac voice counts only when it makes a sound', async () => {
  await AsyncStorage.setItem('speech-engine', 'bridge');
  fetchMock.mockResolvedValue({ ok: false });
  expect(await checkVoice()).toEqual({
    name: 'the basic iPhone voice',
    problem: 'Kokoro on the Mac is off or out of reach',
  });
  fetchMock.mockResolvedValue({ ok: true });
  expect(await checkVoice()).toEqual({ name: 'Kokoro on the Mac', problem: null });
});

it('Whisper without its model: Apple writes, and its live words are final', async () => {
  await AsyncStorage.setItem('transcribe-engine', 'whisper');
  const ready = jest.spyOn(whisperModel, 'isReady').mockResolvedValue(false);
  expect(await checkWriting()).toEqual({ name: 'Apple', problem: "Whisper isn't downloaded" });
  expect(await liveIsFinal()).toBe(true);
  ready.mockResolvedValue(true);
  expect(await checkWriting()).toEqual({ name: 'Whisper', problem: null });
  expect(await liveIsFinal()).toBe(false);
});

it('an engine that fails while in use is reported', async () => {
  await AsyncStorage.setItem('transcribe-engine', 'whisper');
  jest.spyOn(whisperModel, 'isReady').mockResolvedValue(true);
  const { result } = await renderHook(() => useEngineStatus());
  await act(async () => refreshEngines());
  await act(async () => reportWriting('whisper', 'whisper'));
  expect(result.current?.writing.problem).toBeNull();
  await act(async () => reportWriting('apple', 'whisper'));
  expect(result.current?.writing).toEqual({ name: 'Apple', problem: 'Whisper failed' });
});
