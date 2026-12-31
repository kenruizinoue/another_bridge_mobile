// On-device TTS via expo-speech (AVSpeechSynthesizer on iOS). Free and
// offline, good enough for the short conversation summaries; higher
// quality engines can implement Speaker later without touching callers.
import * as Speech from 'expo-speech';
import { refreshVoices, voiceFor } from './appleVoices';
import type { SpeakOptions, Speaker, SpeakResult } from './types';

export const expoSpeaker: Speaker = {
  /** Talk mode starts: see which voices are installed. */
  prewarm: refreshVoices,

  speak(text: string, options?: SpeakOptions): Promise<SpeakResult> {
    if (!text.trim()) return Promise.resolve('done');
    return new Promise((resolve) => {
      let settled = false;
      const settle = (result: SpeakResult) => {
        if (settled) return;
        settled = true;
        resolve(result);
      };
      const voice = options?.language ? voiceFor(options.language) : undefined;
      Speech.speak(text, {
        language: options?.language,
        ...(voice && { voice: voice.id }),
        rate: options?.rate,
        onStart: () => options?.onStart?.(),
        // iOS names each word as it says it.
        onBoundary: (e: { charIndex: number }) => {
          if (!settled) options?.onWord?.(e.charIndex);
        },
        onDone: () => settle('done'),
        onStopped: () => settle('stopped'),
        onError: () => settle('error'),
      });
    });
  },

  stop(): void {
    Speech.stop();
  },
};
