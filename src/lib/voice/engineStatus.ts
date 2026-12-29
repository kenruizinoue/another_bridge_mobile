// Which voice and which transcription are really in use (1.28.0). Both
// routers quietly take another engine when the chosen one can't run, so Ken
// thought he heard Ryan and used Whisper when neither was on the phone.
import { useSyncExternalStore } from 'react';
import { getOpenAiApiKey } from '../env';
import { LEVEL_NAME, refreshVoices, voiceFor } from '../speech/appleVoices';
import { bridgeVoiceWorks } from '../speech/synthesizers';
import { isVoiceReady } from '../speech/neural/neuralModel';
import { getVoice } from '../speech/neural/voices';
import { getNeuralVoiceId, getOpenAiVoice, getSpeechEngine, type SpeechEngine } from '../speech/preference';
import { getTranscribePreference, getVoiceLanguage } from '../transcription/preference';
import { parakeetModel } from '../transcription/parakeetModel';
import type { TranscriptionEngine } from '../transcription/types';
import { whisperModel } from '../transcription/whisperModel';

/** `problem`: why it isn't the chosen one, null when it is. */
export type InUse = { name: string; problem: string | null };
export type EngineStatus = { voice: InUse; writing: InUse };

const WRITING: Record<TranscriptionEngine, string> = {
  apple: 'Apple',
  whisper: 'Whisper',
  parakeet: 'Parakeet',
  openai: 'OpenAI',
};

let status: EngineStatus | null = null;
let round = 0;
const listeners = new Set<() => void>();
function set(next: EngineStatus): void {
  status = next;
  listeners.forEach((f) => f());
}

async function appleVoiceName(): Promise<string> {
  await refreshVoices();
  const v = voiceFor(await getVoiceLanguage());
  return v ? `${v.name} (${LEVEL_NAME[v.level]})` : 'the basic iPhone voice';
}

export async function checkVoice(): Promise<InUse> {
  const engine = await getSpeechEngine();
  if (engine === 'neural') {
    const id = await getNeuralVoiceId();
    if (await isVoiceReady(id)) return { name: getVoice(id).label, problem: null };
    return { name: await appleVoiceName(), problem: `${getVoice(id).label} isn't downloaded` };
  }
  if (engine === 'bridge') {
    if (await bridgeVoiceWorks()) return { name: 'Kokoro on the Mac', problem: null };
    return { name: await appleVoiceName(), problem: 'Kokoro on the Mac is off or out of reach' };
  }
  if (engine === 'openai') {
    if (getOpenAiApiKey()) return { name: `OpenAI ${await getOpenAiVoice()}`, problem: null };
    return { name: await appleVoiceName(), problem: 'There is no OpenAI key' };
  }
  return { name: await appleVoiceName(), problem: null };
}

export async function checkWriting(): Promise<InUse> {
  const engine = await getTranscribePreference();
  if (engine === 'whisper' && !(await whisperModel.isReady())) {
    return { name: 'Apple', problem: "Whisper isn't downloaded" };
  }
  if (engine === 'parakeet' && !(await parakeetModel.isReady())) {
    return { name: 'Apple', problem: "Parakeet isn't downloaded" };
  }
  if (engine === 'openai' && !getOpenAiApiKey()) return { name: 'Apple', problem: 'There is no OpenAI key' };
  return { name: WRITING[engine], problem: null };
}

/** Look again: talk mode starts, or something changed in Settings. */
export async function refreshEngines(): Promise<void> {
  const mine = (round += 1);
  const [voice, writing] = await Promise.all([checkVoice(), checkWriting()]);
  if (mine === round) set({ voice, writing });
}

/** What a router ended up using. */
export function reportVoice(used: SpeechEngine, chosen: SpeechEngine): void {
  if (!status || used === chosen || status.voice.problem) return;
  void appleVoiceName().then((name) => {
    if (status) set({ ...status, voice: { name, problem: `${status.voice.name} failed` } });
  });
}
export function reportWriting(used: TranscriptionEngine, chosen: TranscriptionEngine): void {
  if (!status) return;
  // "X failed" is one bad turn and goes away when X writes again. Any other
  // problem means the chosen engine can't run at all.
  const failed = status.writing.problem?.endsWith(' failed') ?? false;
  if (status.writing.problem && !failed) return;
  if (used === chosen && status.writing.name === WRITING[used] && !failed) return;
  set({ ...status, writing: { name: WRITING[used], problem: used === chosen ? null : `${WRITING[chosen]} failed` } });
}
/** Apple's live words were sent as they are, so Apple works again. */
export function reportLiveWrote(): void {
  if (status?.writing.problem === 'Apple failed') set({ ...status, writing: { name: 'Apple', problem: null } });
}

export const useEngineStatus = () =>
  useSyncExternalStore(
    (f) => {
      listeners.add(f);
      return () => void listeners.delete(f);
    },
    () => status,
  );
