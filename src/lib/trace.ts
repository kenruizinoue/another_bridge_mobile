// The phone's part of the timeline (1.35.0, bridge ticket 52): what the app
// did and when, sent to the bridge in small batches, so a slow or strange
// moment can be looked at afterwards. It holds what Ken said and goes only to
// his own Mac. Nothing waits for it and nothing breaks when it fails.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { AppState } from 'react-native';

export type TraceEvent = { t: number; n: number; e: string; s?: string } & Record<string, unknown>;
export type TraceBatch = { run: string; app: string; sent_at: number; events: TraceEvent[] };

export const FLUSH_MS = 2000;
const RETRY_MS = 15_000;
const BATCH = 100;
/** The bridge takes 64 KB at once. */
const BATCH_CHARS = 40_000;
const KEEP = 2000;
const TEXT = 400;
const STORE = 'trace-pending';

let waiting: TraceEvent[] = [];
let count = 0;
let session = '';
let post: ((batch: TraceBatch) => Promise<unknown>) | null = null;
let run = '';
let app = '';
let timer: ReturnType<typeof setTimeout> | null = null;
let sending = false;

const short = (value: unknown): unknown => {
  if (typeof value === 'string') return value.length > TEXT ? `${value.slice(0, TEXT)}…` : value;
  if (value instanceof Error) return short(value.message);
  return value;
};

/** The chat on screen; events from now on belong to it. */
export function traceSession(id: string | null): void {
  session = id ?? '';
  trace('screen', { chat: id ? 'open' : 'closed' });
}

export function trace(e: string, data: Record<string, unknown> = {}): void {
  const event: TraceEvent = { t: Date.now() / 1000, n: (count += 1), e, ...(session && { s: session }) };
  for (const [key, value] of Object.entries(data)) if (!(key in event)) event[key] = short(value);
  waiting.push(event);
  if (waiting.length > KEEP) waiting = waiting.slice(-KEEP);
  arm(FLUSH_MS);
}

/** Trace how long `job` takes, and whether it failed. */
export async function traced<T>(e: string, data: Record<string, unknown>, job: () => Promise<T>): Promise<T> {
  const began = Date.now();
  try {
    const result = await job();
    trace(e, { ...data, ms: Date.now() - began, ...(typeof result === 'string' || result === null ? { result } : {}) });
    return result;
  } catch (error) {
    trace(e, { ...data, ms: Date.now() - began, error });
    throw error;
  }
}

function arm(ms: number): void {
  if (!post || timer || sending) return;
  timer = setTimeout(() => {
    timer = null;
    void flush();
  }, ms);
}

function nextBatch(): TraceEvent[] {
  let chars = 0;
  const end = waiting.findIndex((event, i) => {
    chars += JSON.stringify(event).length;
    return i > 0 && (i >= BATCH || chars > BATCH_CHARS);
  });
  return end < 0 ? [...waiting] : waiting.slice(0, end);
}

async function flush(): Promise<void> {
  if (!post || sending || !waiting.length) return;
  sending = true;
  let failed = false;
  try {
    while (waiting.length) {
      const events = nextBatch();
      await post({ run, app, sent_at: Date.now() / 1000, events });
      const last = events[events.length - 1];
      // By identity: the oldest may have been dropped meanwhile.
      waiting = waiting.slice(waiting.indexOf(last) + 1);
    }
    await AsyncStorage.removeItem(STORE);
  } catch {
    failed = true;
    await keep();
  } finally {
    sending = false;
  }
  if (failed) arm(RETRY_MS);
  else if (waiting.length) arm(FLUSH_MS);
}

/** Kept for the next start, in case iOS ends the app before they are sent. */
async function keep(): Promise<void> {
  await AsyncStorage.setItem(STORE, JSON.stringify(waiting.slice(-500))).catch(() => {});
}

type Handler = (error: unknown, isFatal?: boolean) => void;
type ErrorUtilsType = { getGlobalHandler(): Handler; setGlobalHandler(handler: Handler): void };

/** Start sending. Called once, by App. Returns how to stop. */
export function startTrace(version: string, send: (batch: TraceBatch) => Promise<unknown>): () => void {
  run = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  app = version;
  post = send;
  void (async () => {
    try {
      const kept = JSON.parse((await AsyncStorage.getItem(STORE)) ?? '[]') as TraceEvent[];
      await AsyncStorage.removeItem(STORE);
      if (kept.length) waiting = [...kept.map((event) => ({ ...event, kept: true })), ...waiting];
    } catch {
      // nothing kept
    }
    trace('app.start');
  })();
  const sub = AppState.addEventListener('change', (state) => {
    trace('app', { state });
    if (state === 'background') void keep().then(flush);
  });
  const errors = (globalThis as { ErrorUtils?: ErrorUtilsType }).ErrorUtils;
  const before = errors?.getGlobalHandler();
  errors?.setGlobalHandler((error, isFatal) => {
    trace('app.error', { error, fatal: !!isFatal, stack: error instanceof Error ? error.stack : undefined });
    void keep();
    before?.(error, isFatal);
  });
  return () => {
    sub.remove();
    if (before) errors?.setGlobalHandler(before);
    if (timer) clearTimeout(timer);
    timer = null;
    post = null;
  };
}

/** For tests. */
export function resetTrace(): void {
  if (timer) clearTimeout(timer);
  waiting = [];
  count = 0;
  session = '';
  timer = null;
  post = null;
  sending = false;
}
export const pendingTrace = () => waiting;
