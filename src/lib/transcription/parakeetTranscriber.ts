import { Platform } from 'react-native';
import type { ParakeetNative } from '../../../modules/parakeet';
import type { ParakeetModel } from './parakeetModel';
import type { Transcriber } from './types';

/**
 * On-device Parakeet TDT v3 through the app's native module (FluidAudio,
 * CoreML). It finds the language by itself among its 25 European ones, so
 * the dictation language is not passed. Any failure resolves to null so the
 * router can fall back.
 */
export function createParakeetTranscriber(model: ParakeetModel, native: ParakeetNative | null): Transcriber {
  // The model writes one recording at a time.
  let last: Promise<unknown> = Promise.resolve();
  const write = async (job: () => Promise<string>): Promise<string | null> => {
    try {
      if (!(await model.isReady())) return null;
      const mine = last.then(job);
      last = mine.catch(() => {});
      return (await mine).trim();
    } catch {
      return null;
    }
  };
  return {
    engine: 'parakeet',

    async isAvailable(): Promise<boolean> {
      return Platform.OS === 'ios' && native !== null && (await model.isReady());
    },

    async warm(): Promise<void> {
      if (native?.warm && (await model.isReady())) await native.warm();
    },

    async transcribe(fileUri: string): Promise<string | null> {
      if (!native || !fileUri) return null;
      return write(() => native.transcribe(fileUri));
    },

    async draft(fileUri: string): Promise<string | null> {
      if (!native?.transcribeOpen || !fileUri) return null;
      return write(async () => (await native.transcribeOpen?.(fileUri)) ?? '');
    },
  };
}
