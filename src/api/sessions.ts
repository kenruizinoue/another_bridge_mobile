// Session endpoints. Thin wrappers over apiGet that own their URL/query
// construction and return already-typed data to the screens.
import { apiGet, apiPost, apiSend, streamSSE } from './client';
import type { MessagesPage, SessionCard, TerminalInfo, ToolRef } from './types';

// A base64 image to attach (raw base64, no data: prefix).
export type OutgoingImage = { media_type: string; data: string };

// A base64 file to attach (PDF, csv, txt, …). The bridge saves it on the
// Mac and points claude at the path — the model Reads it itself, so any
// text-readable extension works without inflating the prompt.
export type OutgoingFile = { name: string; data: string };

// Why queued messages wait: the session is working in a terminal tab on
// the Mac, or the bridge's cap on phone turns running at once is reached.
// The rest are Synced mode's (bridge ticket 40): why a message is not typed
// into the chat's Mac tab yet.
export type SyncedHold =
  | 'opening' // a tab is being opened for the chat
  | 'trust' // that tab asks "Trust this folder?"
  | 'question' // Claude waits for an answer in the tab
  | 'tab_busy' // Claude works in the tab
  | 'background' // the tab needs a reload, but a job it started still runs
  | 'draft' // unsent text in the tab
  | 'no_tab' // no iTerm tab the bridge can reach
  | 'unconfirmed'; // typed, but it never showed up in the chat
export type HoldReason = 'terminal' | 'limit' | 'paused' | SyncedHold; // paused = after Stop

// How messages are sent (ticket 41). `connectors` is Phone mode's.
export type SendHow = { synced?: boolean; connectors?: boolean; now?: boolean };

// A queued message with its id, for Send now, Delete and Edit.
// `typing` = being typed into the Mac tab right now.
export type QueueItem = { id: string; preview: string; text: string; synced?: boolean; typing?: boolean };

// A message sent into the running turn: `sent` = written to it, `read` =
// Claude picked it up at its next step.
export type SteerState = 'sending' | 'sent' | 'read';
export type Steer = { id: string; text: string; state: SteerState };

// A Claude model as the bridge names it: "claude-opus-5-6", "Opus 5.6".
export type ModelRef = { id: string; label: string };

// The model of the session's latest reply, and a pick no reply has used yet.
export type ModelStatus = { current: ModelRef; next: ModelRef | null };

export type ResumeStatus = {
  running: boolean;
  started_at: number | null;
  queued: string[]; // messages waiting to run, in order
  queue_count: number;
  held?: HoldReason | null; // missing on older bridges
  // For "limit": the other sessions holding the slots, so the bar can name
  // them instead of a vague "other turns".
  held_by?: { session_id: string; title: string }[];
  terminal?: TerminalInfo | null;
  // An "Open on Mac" tap waiting for this session's phone turn to end.
  opening_on_mac?: boolean; // missing on bridges before 1.8.0
  // Missing on bridges before 1.9.0:
  queue_items?: QueueItem[];
  can_inject?: boolean; // the running turn can take a message now
  steers?: { id: string; text: string; state: 'sent' | 'read' }[];
  paused?: boolean; // the queue waits after Stop
  model?: ModelStatus; // missing on bridges before ticket 39
  // Missing on bridges without Synced mode (ticket 40). `screen` = what the
  // tab shows while a message waits on a question there.
  synced?: { screen: string | null };
  // What the Mac tab asks right now (missing before bridge ticket 41).
  question?: TabQuestion | null;
  // Automatic mode (missing before bridge ticket 42).
  auto?: AutoStatus;
};

// The bridge answers the Mac tab's questions by itself, and what it
// answered. `refused` = a command it said no to.
export type AutoAnswer = { at: number; asked: string; choice: string; refused: boolean };
export type AutoStatus = { on: boolean; answers: AutoAnswer[] };

// A question in the Mac tab. No options = the bridge can't read its choices.
export type TabOption = {
  label: string;
  detail: string;
  checked: boolean | null; // null: not a checkbox
  typed: boolean; // takes an answer in Ken's own words
};
export type TabQuestion = {
  id: string; // changes with the question, so an old tap is refused
  kind: 'trust' | 'question';
  text: string;
  cut: boolean; // its beginning is above the tab's visible screen
  options: TabOption[];
};

// The catch-up signal: is a resume running or are messages queued on the
// Mac? Survives a dropped stream / killed app, so a reconnecting client
// polls this until BOTH running and queued are empty.
export async function resumeStatus(sessionId: string): Promise<ResumeStatus> {
  return apiGet<ResumeStatus>(`/sessions/${sessionId}/resume/status`);
}

// Answer what the Mac tab asks. The bridge refuses it when the question
// changed since it was shown.
export async function answerQuestion(sessionId: string, questionId: string, choice: number, text = ''): Promise<void> {
  await apiPost(`/sessions/${sessionId}/answer`, { question_id: questionId, choice, text });
}

// Talk mode in Synced (bridge ticket 44). A voice message's number, and the
// event after which its answer comes.
export type TalkStart = { number: number; after: number };
// `text` = the spoken part, or '' with the whole `reply` when there was
// none; `upto` = the number of the last voice message it answers.
export type TalkEvent = { id: number; text: string; upto: number; reply: string };

/** Waits on the bridge until there is something to say (up to 20 s). */
export async function fetchTalk(sessionId: string, after: number): Promise<{ known: boolean; events: TalkEvent[] }> {
  return apiGet(`/sessions/${sessionId}/talk?after=${after}&wait=20`);
}

export async function setAuto(sessionId: string, on: boolean): Promise<AutoStatus> {
  return apiPost(`/sessions/${sessionId}/auto`, { on });
}

// The models the phone can pick, and the one new sessions start on.
export async function fetchModels(): Promise<{ models: ModelRef[]; default: ModelRef }> {
  return apiGet('/sessions/models');
}

// Run the session's next messages on another model (ticket 39). A turn
// already running keeps its own.
export async function pickModel(sessionId: string, model: string): Promise<ModelStatus> {
  return apiPost(`/sessions/${sessionId}/model`, { model });
}

// Queue a message server-side. The bridge runs it (and other queued
// messages, in order) even if the phone locks or the app is killed.
export async function enqueueResume(
  sessionId: string,
  message: string,
  images: OutgoingImage[] = [],
  files: OutgoingFile[] = [],
  voice = false,
  spoken = false, // talk mode (ticket 38): ask for a spoken answer first
  how: SendHow = {},
): Promise<{ ok: boolean; session_id: string; queued: number; talk?: TalkStart | null }> {
  return apiPost(`/sessions/${sessionId}/resume/queue`, {
    message,
    images,
    files,
    ...(voice && { voice: true }),
    ...(spoken && { spoken: true }),
    ...(how.synced && { synced: true, ...(how.now && { force: true }) }),
    ...(how.connectors === false && { connectors: false }),
  });
}

// The chat's mode changed: messages still waiting go the new way too.
export async function setQueueMode(sessionId: string, how: SendHow): Promise<{ changed: number }> {
  return apiPost(`/sessions/${sessionId}/resume/queue/mode`, {
    synced: !!how.synced,
    connectors: how.connectors !== false,
  });
}

// "Send anyway": queued messages stop waiting for the terminal tab and
// the turn cap. They still run one at a time.
export async function releaseQueue(
  sessionId: string,
): Promise<{ ok: boolean; session_id: string; released: number }> {
  return apiPost(`/sessions/${sessionId}/resume/queue/release`, {});
}

export type StreamHandlers = {
  onText: (chunk: string) => void; // a token / text chunk
  onTool: (tool: ToolRef) => void; // a tool step surfaced
  onDone: () => void; // the `done` event — response truly finished
  onError: (message: string) => void; // couldn't start / bridge error
  onInterrupted: () => void; // connection dropped mid-stream; the message
  // was sent and Claude may still be finishing on the Mac
  onSpeech?: (speech: string) => void; // voice turns only: the schema-
  // guaranteed spoken summary, emitted just before `done`
  onSteer?: (id: string, state: SteerState) => void; // a message sent
  // into this turn was written (`sent`) or read by Claude (`read`)
  onQueued?: (reason: HoldReason) => void; // the bridge held the message
  // in its queue instead of running it (a working terminal tab or the
  // turn cap); `done` follows, and the queue runs it later
};

// A tool step from an SSE `tool` payload, with safe defaults.
function toTool(payload: any): ToolRef {
  return { name: payload.name ?? '', label: payload.label ?? '', stat: payload.stat ?? null };
}

// Streaming resume: reads the SSE the bridge emits and dispatches each
// event to a handler so the UI can render tokens as they arrive. Never
// throws — failures come through onError. Returns a cancel function.
export function resumeSessionStream(
  sessionId: string,
  message: string,
  h: StreamHandlers,
  images: OutgoingImage[] = [],
  files: OutgoingFile[] = [],
  voice = false,
  spoken = false, // talk mode (ticket 38): ask for a spoken answer first
  connectors = true,
): () => void {
  let errored = false;
  let gotDone = false;
  return streamSSE(
    `/sessions/${sessionId}/resume/stream`,
    { message, images, files, ...(voice && { voice: true }), ...(spoken && { spoken: true }), ...(!connectors && { connectors: false }) },
    (ev, payload) => {
      if (ev === 'text') h.onText(payload.chunk ?? '');
      else if (ev === 'tool') h.onTool(toTool(payload));
      else if (ev === 'speech') h.onSpeech?.(payload.speech ?? '');
      else if (ev === 'steer' && payload.id) h.onSteer?.(String(payload.id), payload.state === 'read' ? 'read' : 'sent');
      else if (ev === 'queued') h.onQueued?.(payload.reason === 'limit' ? 'limit' : 'terminal');
      else if (ev === 'done') {
        gotDone = true;
        h.onDone(); // the ONLY reliable "finished" signal
      } else if (ev === 'error') {
        errored = true;
        h.onError(payload.message ?? 'stream error');
      }
    },
    (err) => {
      if (gotDone || errored) return; // completion/error already delivered
      if (err) h.onError(err); // never reached the bridge / HTTP error
      else h.onInterrupted(); // closed WITHOUT a done event → dropped mid-flight
    },
  );
}

export type AttachHandlers = {
  onText: (chunk: string) => void;
  onTool: (tool: ToolRef) => void;
  onSteer?: (id: string, state: SteerState) => void;
  onDone: () => void; // the turn ended, or nothing was running
  onDropped: (status?: number) => void; // ended without done; 404 = a
  // bridge without /resume/attach
};

// Watch a turn that is already running (after leaving the chat, a dropped
// stream or a relaunch). Fetch the transcript first: the bridge replays
// only the message being written now, then streams the rest live.
export function attachResumeStream(sessionId: string, h: AttachHandlers): () => void {
  let gotDone = false;
  return streamSSE(
    `/sessions/${sessionId}/resume/attach`,
    undefined,
    (ev, payload) => {
      if (ev === 'text') h.onText(payload.chunk ?? '');
      else if (ev === 'tool') h.onTool(toTool(payload));
      else if (ev === 'steer' && payload.id) h.onSteer?.(String(payload.id), payload.state === 'read' ? 'read' : 'sent');
      else if (ev === 'done') {
        gotDone = true;
        h.onDone();
      }
    },
    (_err, status) => {
      if (!gotDone) h.onDropped(status);
    },
  );
}

export async function fetchSessions(limit = 100): Promise<SessionCard[]> {
  const data = await apiGet<{ sessions: SessionCard[] }>(`/sessions?limit=${limit}`);
  return data.sessions;
}

/** What every open Mac tab does (bridge ticket 50). The bridge answers once
 *  it differs from the `seen` version, or after 25 s. */
export async function fetchLive(
  seen: string,
): Promise<{ version: string; terminals: Record<string, TerminalInfo> }> {
  return apiGet(`/sessions/live?seen=${encodeURIComponent(seen)}`);
}

// One newest-first page of a conversation. Omit `before` for the latest
// page, then pass the returned `next_before` to walk toward the top.
// `after` (catch-up, bridge ticket 35) asks only for turns newer than that
// index; the bridge echoes it, and an older bridge ignores it and sends
// the latest page. `before` and `after` can't go together.
export async function fetchMessages(
  sessionId: string,
  before?: number | null,
  limit = 50,
  after?: number | null,
  withStatus = false,
): Promise<MessagesPage> {
  if (before != null && after != null) throw new Error('fetchMessages takes before or after, not both.');
  const q = new URLSearchParams({ limit: String(limit) });
  if (before != null) q.set('before', String(before));
  if (after != null) q.set('after', String(after));
  // One request per check (bridge ticket 36): the page carries the status.
  if (withStatus) q.set('with_status', 'true');
  return apiGet<MessagesPage>(`/sessions/${sessionId}/messages?${q}`);
}

export type NewSessionHandlers = {
  // The bridge picked the new session's id and the session exists on the
  // Mac. The first turn keeps running there; open the chat to watch it.
  onSession: (session: { session_id: string; cwd: string; name: string | null }) => void;
  onError: (message: string) => void; // couldn't start (turn cap, bridge error)
};

// Start a brand-new session from the phone. Only waits for the `session`
// event: the caller cancels the stream once it has the id and opens the
// chat, which attaches to the running first turn. Returns a cancel function.
export function newSessionStream(
  message: string,
  name: string,
  h: NewSessionHandlers,
  images: OutgoingImage[] = [],
  files: OutgoingFile[] = [],
  force = false,
  model = '', // empty = the bridge's default (ticket 39)
): () => void {
  let settled = false;
  return streamSSE(
    '/sessions/new/stream',
    { message, name, images, files, ...(force && { force: true }), ...(model && { model }) },
    (ev, payload) => {
      if (settled) return;
      if (ev === 'session' && payload.session_id) {
        settled = true;
        h.onSession({
          session_id: String(payload.session_id),
          cwd: String(payload.cwd ?? ''),
          name: payload.name ?? null,
        });
      } else if (ev === 'error') {
        settled = true;
        h.onError(payload.message ?? 'could not start the session');
      }
    },
    (err) => {
      if (settled) return;
      settled = true;
      h.onError(err ?? 'the bridge closed the stream before the session started');
    },
  );
}

// What "Open on Mac" did: opened a tab now, will open one when the phone
// turn writing the session ends, or found it already open in a tab.
export type OpenOnMacStatus = 'opened' | 'waiting' | 'already_open';

export type OpenOnMacResult = { ok: boolean; status: OpenOnMacStatus; app: 'iterm' | 'terminal' };

// Open the session in a new iTerm2 tab on the Mac (Terminal when iTerm2
// isn't installed), running `claude --resume` in its folder.
export async function openOnMac(sessionId: string): Promise<OpenOnMacResult> {
  return apiPost<OpenOnMacResult>(`/sessions/${sessionId}/open-on-mac`, {});
}

// ── Talking to a running turn and handling the queue (1.9.0) ─────────

// Send a message INTO the running turn: Claude reads it at its next step.
// Rejects (the bridge's 409) when no running turn can take it; the
// caller queues it instead.
export async function injectMessage(
  sessionId: string,
  message: string,
  images: OutgoingImage[] = [],
  files: OutgoingFile[] = [],
): Promise<{ ok: boolean; status: 'sent_mid_turn'; id: string }> {
  return apiPost(`/sessions/${sessionId}/resume/inject`, { message, images, files });
}

// Stop the running turn. Queued messages wait (paused) until runQueue.
export async function stopTurn(sessionId: string): Promise<{ stopped: boolean; paused: boolean }> {
  return apiPost(`/sessions/${sessionId}/resume/stop`, {});
}

export async function runQueue(sessionId: string): Promise<{ ok: boolean }> {
  return apiPost(`/sessions/${sessionId}/resume/queue/run`, {});
}

// What Send now did: into the running turn, next in line (a turn that
// can't take messages runs), or starting now.
export type SendNowStatus = 'sent_mid_turn' | 'next' | 'starting';

export async function sendQueuedNow(sessionId: string, itemId: string): Promise<{ status: SendNowStatus }> {
  return apiPost(`/sessions/${sessionId}/resume/queue/${itemId}/send-now`, {});
}

export async function sendAllQueuedNow(
  sessionId: string,
): Promise<{ sent: { id: string; status: SendNowStatus }[] }> {
  return apiPost(`/sessions/${sessionId}/resume/queue/send-all-now`, {});
}

export async function deleteQueued(sessionId: string, itemId: string): Promise<{ removed: string; position: number }> {
  return apiSend(`/sessions/${sessionId}/resume/queue/${itemId}`, 'DELETE');
}

// Undo a delete: the message goes back where it was.
export async function restoreQueued(sessionId: string, itemId: string): Promise<{ restored: string }> {
  return apiPost(`/sessions/${sessionId}/resume/queue/${itemId}/restore`, {});
}

export async function editQueued(sessionId: string, itemId: string, message: string): Promise<{ id: string }> {
  return apiSend(`/sessions/${sessionId}/resume/queue/${itemId}`, 'PATCH', { message });
}

// Delete a conversation (1.10.0). The id goes twice, as a second check;
// the bridge moves it to its trash folder instead of erasing it, and
// refuses while a turn runs or a Mac tab holds the session.
export async function deleteSession(sessionId: string): Promise<{ ok: boolean; trash: string }> {
  return apiSend(`/sessions/${sessionId}`, 'DELETE', { confirm: sessionId });
}

// What a session-wide Stop stopped (1.12.0): a phone turn, Esc in the
// working Mac tab, nothing, or a working tab that isn't in iTerm.
export type StopSessionResult = {
  turn: 'phone' | 'mac_tab' | 'none' | 'unsupported';
  paused: boolean;
  commands_stopped: number;
};

// Stop what a session is doing, wherever it runs. With `commands`, also
// every Bash command its Claude runs (background servers too).
export async function stopSession(sessionId: string, commands = false): Promise<StopSessionResult> {
  return apiPost(`/sessions/${sessionId}/stop`, { confirm: sessionId, commands });
}

export function describeStop(r: StopSessionResult): string {
  const turn =
    r.turn === 'phone'
      ? 'Stopped the phone turn.'
      : r.turn === 'mac_tab'
        ? 'Pressed Esc in its Mac tab, so Claude stops there.'
        : r.turn === 'unsupported'
          ? "It is working in a Mac window that isn't iTerm, so it can't be stopped from here."
          : 'Claude was not working in this session.';
  const cmds = r.commands_stopped > 0 ? ` Ended ${r.commands_stopped} command${r.commands_stopped === 1 ? '' : 's'}.` : '';
  return turn + cmds;
}
