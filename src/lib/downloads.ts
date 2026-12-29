// The big one-time downloads (Whisper, Parakeet, the Neural voices), kept outside the
// Settings sheet so closing it loses nothing (1.28.0). iOS goes on with them
// while another app is open; closing this app, or updating it, stops them.
import { useSyncExternalStore } from 'react';

export type Download = { fraction: number; state: 'running' | 'failed' };
export const WHISPER_DOWNLOAD = 'whisper';
export const PARAKEET_DOWNLOAD = 'parakeet';
export const voiceDownload = (id: string) => `voice:${id}`;

let all: Record<string, Download> = {};
const running = new Map<string, Promise<boolean>>();
const listeners = new Set<() => void>();

function set(id: string, next: Download | null): void {
  const { [id]: _old, ...rest } = all;
  all = next ? { ...rest, [id]: next } : rest;
  listeners.forEach((f) => f());
}

/** Run a download once, however often it is asked for. */
export function download(id: string, run: (onProgress: (fraction: number) => void) => Promise<boolean>): Promise<boolean> {
  const already = running.get(id);
  if (already) return already;
  set(id, { fraction: 0, state: 'running' });
  let shown = 0;
  const job = run((fraction) => {
    if (fraction - shown < 0.01) return; // not a redraw for every packet
    shown = fraction;
    set(id, { fraction, state: 'running' });
  })
    .catch(() => false)
    .then((ok) => {
      running.delete(id);
      set(id, ok ? null : { fraction: 0, state: 'failed' });
      return ok;
    });
  running.set(id, job);
  return job;
}

export const subscribe = (f: () => void) => {
  listeners.add(f);
  return () => void listeners.delete(f);
};
export const useDownloads = () => useSyncExternalStore(subscribe, () => all);
