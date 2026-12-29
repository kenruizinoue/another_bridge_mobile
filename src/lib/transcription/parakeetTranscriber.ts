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
  return {
    engine: 'parakeet',

    async isAvailable(): Promise<boolean> {
      return Platform.OS === 'ios' && native !== null && (await model.isReady());
    },

    async transcribe(fileUri: string): Promise<string | null> {
      if (!native || !fileUri) return null;
      try {
        if (!(await model.isReady())) return null;
        const text = (await native.transcribe(fileUri)).trim();
        return text || null;
      } catch {
        return null;
      }
    },
  };
}
