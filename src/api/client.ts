// Base HTTP client: config from EXPO_PUBLIC_* env (see .env.local), the
// shared X-Coder-Key auth header, and one place that maps transport /
// status failures to friendly Error messages. Endpoint modules build on
// apiGet / apiPost rather than calling fetch directly.

import { trace, type TraceBatch } from '../lib/trace';

export const BRIDGE_URL = process.env.EXPO_PUBLIC_BRIDGE_URL ?? 'http://localhost:8000';

// Shown when no request gets through (1.14.0). The bridge answers only on
// the tailnet (bridge ticket 31), and iOS runs one VPN at a time, so
// another VPN being on is the usual cause.
export const UNREACHABLE_HINT = 'Is Tailscale on? It stops while another VPN is on.';
const CODER_KEY = process.env.EXPO_PUBLIC_CODER_KEY ?? '';

function ensureConfigured(): void {
  if (!CODER_KEY || CODER_KEY.startsWith('replace-with')) {
    throw new Error('Set EXPO_PUBLIC_CODER_KEY in .env.local, then restart Expo.');
  }
}

/** Auth headers for callers that fetch non-JSON bodies (audio) directly. */
export function bridgeHeaders(): Record<string, string> {
  return { 'X-Coder-Key': CODER_KEY, 'ngrok-skip-browser-warning': 'true' };
}

// Turn a non-OK response into an Error, preferring the bridge's own
// `detail` string (FastAPI's HTTPException shape) over a bare status.
async function toError(res: Response): Promise<Error> {
  // Prefer the bridge's own `detail` string (FastAPI HTTPException) so
  // precise messages like "session is live in a terminal" reach the user.
  let detail = '';
  try {
    const body = await res.json();
    if (body?.detail) detail = String(body.detail);
  } catch {
    // no JSON body; fall back to status-based messages
  }
  if (res.status === 401) return new Error('401 Unauthorized — EXPO_PUBLIC_CODER_KEY does not match the bridge.');
  if (detail) return new Error(detail);
  if (res.status === 404) return new Error('Not found on the bridge.');
  return new Error(`Bridge returned ${res.status}.`);
}

async function send<T>(path: string, init?: RequestInit): Promise<T> {
  ensureConfigured();
  const began = Date.now();
  // Its own requests are left out, or each batch would make the next one.
  const note = (data: Record<string, unknown>) => {
    if (path !== '/trace') trace('http', { method: init?.method ?? 'GET', path, ms: Date.now() - began, ...data });
  };
  let res: Response;
  try {
    res = await fetch(`${BRIDGE_URL}${path}`, {
      ...init,
      headers: {
        'X-Coder-Key': CODER_KEY,
        // Skip ngrok's free-tier browser-warning interstitial so API
        // calls get JSON, not HTML. Kept for an ngrok fallback; harmless
        // on Tailscale.
        'ngrok-skip-browser-warning': 'true',
        ...(init?.headers ?? {}),
      },
    });
  } catch (error) {
    note({ status: 0, error });
    throw new Error(`Can't reach the bridge at ${BRIDGE_URL}. ${UNREACHABLE_HINT}`);
  }
  note({ status: res.status });
  if (!res.ok) throw await toError(res);
  return (await res.json()) as T;
}

export function apiGet<T>(path: string): Promise<T> {
  return send<T>(path);
}

// DELETE or PATCH (with an optional JSON body).
export function apiSend<T>(path: string, method: 'DELETE' | 'PATCH', body?: unknown): Promise<T> {
  return send<T>(path, {
    method,
    ...(body !== undefined && { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
  });
}

export function apiPost<T>(path: string, body: unknown): Promise<T> {
  return send<T>(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

// Streaming request that parses Server-Sent Events incrementally. RN's
// default fetch buffers the whole body, so we use XMLHttpRequest, whose
// `onprogress` delivers `responseText` as chunks arrive: reliable on
// both platforms and dependency-free (no expo/fetch, no TextDecoder).
// POSTs `body` as JSON, or GETs when `body` is undefined.
// `onEvent(type, data)` fires per SSE frame; `onEnd(err?, status?)` fires
// once at completion. `err` is set only when the bridge never accepted
// the request (unreachable, HTTP error with its status). A connection
// that drops after the bridge answered ends WITHOUT an error: the turn is
// still running on the Mac. So does a stream silent for `idleMs` (the
// bridge sends a keepalive every 10 s, so silence means a dead socket,
// e.g. after iOS froze the app). Returns a cancel fn; a cancelled stream
// reports nothing.
export const STREAM_IDLE_MS = 60_000;

export function streamSSE(
  path: string,
  body: unknown,
  onEvent: (event: string, data: any) => void,
  onEnd: (err?: string, status?: number) => void,
  idleMs: number = STREAM_IDLE_MS,
): () => void {
  if (!CODER_KEY || CODER_KEY.startsWith('replace-with')) {
    onEnd('Set EXPO_PUBLIC_CODER_KEY in .env.local, then restart Expo.');
    return () => {};
  }

  const xhr = new XMLHttpRequest();
  const began = Date.now();
  trace('stream.open', { path });
  xhr.open(body === undefined ? 'GET' : 'POST', `${BRIDGE_URL}${path}`);
  xhr.setRequestHeader('X-Coder-Key', CODER_KEY);
  if (body !== undefined) xhr.setRequestHeader('Content-Type', 'application/json');
  xhr.setRequestHeader('ngrok-skip-browser-warning', 'true');

  let seen = 0; // chars of responseText already consumed
  let buffer = '';
  let ended = false;
  let accepted = false; // the bridge answered 2xx
  let idleTimer: ReturnType<typeof setTimeout> | null = null;

  const clearIdle = () => {
    if (idleTimer) clearTimeout(idleTimer);
    idleTimer = null;
  };
  const end = (err?: string, status?: number) => {
    clearIdle();
    if (!ended) {
      ended = true;
      trace('stream.end', { path, ms: Date.now() - began, status: xhr.status, error: err });
      onEnd(err, status);
    }
  };
  const armIdle = () => {
    if (!idleMs || ended) return;
    clearIdle();
    idleTimer = setTimeout(() => {
      try {
        xhr.abort();
      } catch {
        // already finished
      }
      end(accepted ? undefined : `No answer from the bridge at ${BRIDGE_URL}.`);
    }, idleMs);
  };
  const markAccepted = () => {
    if (xhr.status >= 200 && xhr.status < 300) accepted = true;
  };

  const pump = () => {
    if (ended) return;
    markAccepted();
    armIdle();
    const text = xhr.responseText || '';
    buffer += text.slice(seen);
    seen = text.length;
    let sep: number;
    while (!ended && (sep = buffer.indexOf('\n\n')) !== -1) {
      const frame = buffer.slice(0, sep);
      buffer = buffer.slice(sep + 2);
      let ev = 'message';
      let data = '';
      for (const line of frame.split('\n')) {
        if (line.startsWith('event:')) ev = line.slice(6).trim();
        else if (line.startsWith('data:')) data += line.slice(5).trim();
      }
      if (!data) continue;
      try {
        onEvent(ev, JSON.parse(data));
      } catch {
        // ignore a malformed frame
      }
    }
  };

  xhr.onreadystatechange = () => {
    if (xhr.readyState >= 2) markAccepted(); // headers in: the bridge took it
  };
  xhr.onprogress = pump;
  xhr.onload = () => {
    if (xhr.status >= 400) {
      end(xhr.status === 401 ? '401 Unauthorized, key mismatch.' : `Bridge returned ${xhr.status}.`, xhr.status);
      return;
    }
    pump();
    end();
  };
  xhr.onerror = () => end(accepted ? undefined : `Can't reach the bridge at ${BRIDGE_URL}. ${UNREACHABLE_HINT}`);
  xhr.send(body === undefined ? null : JSON.stringify(body));
  armIdle();

  return () => {
    ended = true;
    clearIdle();
    try {
      xhr.abort();
    } catch {
      // already finished
    }
  };
}

/** The app's events for the timeline on the Mac (lib/trace). */
export const sendTrace = (batch: TraceBatch) => apiPost('/trace', batch);
