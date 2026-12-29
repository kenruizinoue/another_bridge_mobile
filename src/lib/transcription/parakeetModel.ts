import { parakeetNative, type ParakeetNative } from '../../../modules/parakeet';

export type ParakeetModelState = 'unknown' | 'not-downloaded' | 'downloading' | 'ready' | 'error';

/** Preprocessor, encoder, decoder and joint model of Parakeet TDT v3. */
export const PARAKEET_MODEL_SIZE_MB = 480;

/**
 * The Parakeet model on the phone: whether it is there, downloading it once
 * with progress, and removing it. The native module (modules/parakeet) keeps
 * the files; a build without it is never ready, so the router takes another
 * engine.
 */
export class ParakeetModel {
  private state: ParakeetModelState = 'unknown';

  constructor(private readonly native: ParakeetNative | null) {}

  /** False in a build made before the native module was added. */
  get supported(): boolean {
    return this.native !== null;
  }

  getState(): ParakeetModelState {
    return this.state;
  }

  async isReady(): Promise<boolean> {
    if (this.state === 'ready') return true;
    if (this.state === 'downloading') return false;
    let there = false;
    try {
      there = this.native?.isDownloaded() ?? false;
    } catch {
      there = false;
    }
    if (this.state !== 'error' || there) this.state = there ? 'ready' : 'not-downloaded';
    return there;
  }

  async ensureReady(onProgress?: (fraction: number) => void): Promise<boolean> {
    if (await this.isReady()) return true;
    if (!this.native) {
      this.state = 'error';
      return false;
    }
    this.state = 'downloading';
    const progress = this.native.addListener('progress', (event) => onProgress?.(event.fraction));
    try {
      await this.native.download();
      this.state = this.native.isDownloaded() ? 'ready' : 'error';
    } catch {
      this.state = 'error';
    } finally {
      progress.remove();
    }
    return this.state === 'ready';
  }

  async remove(): Promise<void> {
    await this.native?.remove();
    this.state = 'not-downloaded';
  }
}

// App-wide singleton: Settings drives the download through the same
// instance the transcriber checks.
export const parakeetModel = new ParakeetModel(parakeetNative);
