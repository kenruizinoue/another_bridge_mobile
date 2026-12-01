// Batches streamed text so the live reply updates about 10 times a second
// instead of once per chunk (1.13.0). The bridge can send dozens of small
// chunks a second; each one used to redraw the chat. The first chunk after
// a quiet spell shows at once, the rest are joined and shown together at
// most every `intervalMs`. `flush` shows what is waiting right away (on
// done, a dropped stream or Stop, so no text is lost); `cancel` drops it
// (a new stream replaces the old one).

export const STREAM_FLUSH_MS = 100;

export type TextThrottle = {
  push: (chunk: string) => void;
  flush: () => void;
  cancel: () => void;
};

export function createTextThrottle(
  publish: (text: string) => void,
  intervalMs: number = STREAM_FLUSH_MS,
): TextThrottle {
  let pending = '';
  let lastPublish = -Infinity;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const clearTimer = () => {
    if (timer) clearTimeout(timer);
    timer = null;
  };

  const flush = () => {
    clearTimer();
    if (!pending) return;
    const text = pending;
    pending = '';
    lastPublish = Date.now();
    publish(text);
  };

  return {
    push(chunk) {
      if (!chunk) return;
      pending += chunk;
      if (timer) return; // already due
      const wait = lastPublish + intervalMs - Date.now();
      if (wait <= 0) flush();
      else timer = setTimeout(flush, wait);
    },
    flush,
    cancel() {
      clearTimer();
      pending = '';
      lastPublish = -Infinity;
    },
  };
}
