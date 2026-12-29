// Pure end-of-speech detector for conversation mode. The caller polls the
// recorder's metering level (dBFS, negative, 0 = clipping) and pushes each
// sample with its timestamp; the detector answers with at most one event.
// No timers and no native access, so it is fully unit-testable and engine
// agnostic (works the same above Apple, Whisper, or OpenAI transcription).

export type SilenceEvent = 'speech-started' | 'end-of-speech' | 'no-speech-timeout' | null;

export type SilenceDetectorOptions = {
  /** Levels above this dBFS count as speech. */
  speechThresholdDb?: number;
  /** Silence run after speech that ends the turn. */
  silenceWindowMs?: number;
  /** Give up when no speech at all for this long. */
  noSpeechTimeoutMs?: number;
  /** Listen to the room this long first (ticket 38). The quietest level
   *  heard becomes the noise floor and speech must beat it by
   *  NOISE_MARGIN_DB, so road noise in a car never counts as talking.
   *  0 = fixed threshold. */
  calibrateMs?: number;
};

/** How far above the room's noise floor a level must be to count as speech. */
export const NOISE_MARGIN_DB = 10;

export const SILENCE_DEFAULTS = {
  speechThresholdDb: -35,
  silenceWindowMs: 1200,
  noSpeechTimeoutMs: 10_000,
} as const;

export function createSilenceDetector(options: SilenceDetectorOptions = {}) {
  const speechThresholdDb = options.speechThresholdDb ?? SILENCE_DEFAULTS.speechThresholdDb;
  const silenceWindowMs = options.silenceWindowMs ?? SILENCE_DEFAULTS.silenceWindowMs;
  const noSpeechTimeoutMs = options.noSpeechTimeoutMs ?? SILENCE_DEFAULTS.noSpeechTimeoutMs;
  const calibrateMs = options.calibrateMs ?? 0;

  let firstSampleAt: number | null = null;
  let speechSeen = false;
  let silenceSince: number | null = null;
  let done = false;
  let threshold = speechThresholdDb;
  let calibrated = calibrateMs === 0;
  let quietest: number | null = null;

  return {
    /** Feed one metering sample; undefined metering counts as silence. */
    push(meteringDb: number | undefined, nowMs: number): SilenceEvent {
      if (done) return null;
      if (firstSampleAt === null) firstSampleAt = nowMs;

      if (!calibrated) {
        if (meteringDb !== undefined) quietest = quietest === null ? meteringDb : Math.min(quietest, meteringDb);
        if (nowMs - firstSampleAt < calibrateMs) return null;
        calibrated = true;
        if (quietest !== null) threshold = Math.max(speechThresholdDb, quietest + NOISE_MARGIN_DB);
      }

      const speaking = meteringDb !== undefined && meteringDb > threshold;

      if (speaking) {
        silenceSince = null;
        if (!speechSeen) {
          speechSeen = true;
          return 'speech-started';
        }
        return null;
      }

      if (!speechSeen) {
        if (nowMs - firstSampleAt >= noSpeechTimeoutMs) {
          done = true;
          return 'no-speech-timeout';
        }
        return null;
      }

      if (silenceSince === null) {
        silenceSince = nowMs;
        return null;
      }
      if (nowMs - silenceSince >= silenceWindowMs) {
        done = true;
        return 'end-of-speech';
      }
      return null;
    },

    /** Start a fresh capture (new listening turn). */
    reset(): void {
      firstSampleAt = null;
      speechSeen = false;
      silenceSince = null;
      done = false;
      threshold = speechThresholdDb;
      calibrated = calibrateMs === 0;
      quietest = null;
    },

    /** The speech threshold in use (after calibration). */
    threshold(): number {
      return threshold;
    },
  };
}
