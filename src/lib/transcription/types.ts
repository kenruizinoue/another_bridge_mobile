// Transcription domain contracts. Concrete engines live in this folder
// and are selected by the router. Every engine returns a string on
// success or null on ANY failure so the router can fall back to the
// next engine instead of surfacing partial errors.

export type TranscriptionEngine = 'apple' | 'whisper' | 'parakeet' | 'openai';

// Dictation languages offered in settings. Pinning the language (instead
// of letting engines auto-detect) is what stops Whisper from hearing
// Spanish and answering in Portuguese.
export type VoiceLanguage = 'en-US' | 'es-ES';

export type TranscribeOptions = {
  /** BCP-47 language tag, e.g. "en-US". */
  language?: string;
};

export interface Transcriber {
  /** Get ready ahead of the first transcription. */
  warm?(): Promise<void>;
  readonly engine: TranscriptionEngine;
  /** Whether this engine can run on the current device/config. */
  isAvailable(): Promise<boolean>;
  /** The words so far in a recording that still goes on, null on any failure. */
  draft?(fileUri: string): Promise<string | null>;
  /** Resolves '' when it listened and nobody said anything, which is final:
   *  another engine would only make something up.
   *  Transcribe an audio file. Resolves null on any failure. */
  transcribe(fileUri: string, options?: TranscribeOptions): Promise<string | null>;
}
