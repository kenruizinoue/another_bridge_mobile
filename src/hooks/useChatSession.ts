// The conversation state machine for one session, extracted from the
// screen so ChatScreen stays layout-only. Owns: the turn list + paging,
// live streaming, the server-side send queue, and catch-up (re-syncing
// from the Mac's transcript after a dropped stream / lock / relaunch).
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import {
  answerQuestion as apiAnswerQuestion,
  attachResumeStream,
  deleteQueued as apiDeleteQueued,
  editQueued as apiEditQueued,
  enqueueResume,
  fetchMessages,
  injectMessage,
  pickModel as apiPickModel,
  releaseQueue,
  restoreQueued,
  resumeSessionStream,
  resumeStatus,
  runQueue as apiRunQueue,
  sendAllQueuedNow,
  sendQueuedNow,
  setAuto as apiSetAuto,
  setQueueMode,
  stopSession,
  stopTurn,
  type AutoStatus,
  type HoldReason,
  type ModelStatus,
  type OutgoingFile,
  type OutgoingImage,
  type QueueItem,
  type ResumeStatus,
  type TabQuestion,
  type TalkStart,
  type Steer,
  type SteerState,
} from '../api/sessions';
import type { MessagesPage, TerminalInfo, ToolRef, Turn } from '../api/types';
import {
  effectiveMode,
  loadChatMode,
  NO_CHOICE,
  saveChatMode,
  type ChatMode,
  type ChatModeChoice,
} from '../lib/chatMode';
import { loadCachedChat, peekCachedChat, saveCachedChat } from '../lib/localCache';
import { createTextThrottle } from '../lib/streamThrottle';
import { asVoiceMessage } from '../lib/voice/talkInTab';
import {
  appendOlder,
  EMPTY_LIST,
  mergeLatest,
  newestIndex,
  OPTIMISTIC_INDEX,
  PAGE_SIZE,
  withoutOptimistic,
  type TurnList,
} from '../lib/turnList';

// Polling backoff, used only when live attach can't run (a bridge without
// /resume/attach, a queued turn that hasn't started) and to retry a failed
// catch-up: fast, then ease off, never slower than 15 s.
const CATCH_UP_INTERVALS_MS = [3000, 5000, 10000, 15000];

// Synced mode has no stream: the transcript is read again this often while
// the Mac tab works or a message waits for it, and slowly while the tab is
// quiet, so what is typed at the Mac shows up here too (ticket 41).
// Phone mode reads at the same pace while the tab works, so its "working in
// the Mac terminal" clears right after the reply.
const TAB_BUSY_MS = 2500;
const TAB_QUIET_MS = 5000;

// "2026/Oct/22 AnotherSystems Marketing" -> "AnotherSystems Marketing"
const titlesOf = (s: ResumeStatus): string[] =>
  (s.held_by ?? []).map((h) => h.title.replace(/^\d{4}\/\w{3}\/\d{1,2}\s+/, ''));

// How long "Deleted, Undo" stays up after deleting a queued message.
export const UNDO_MS = 5000;

// How long a message sent into the running turn keeps its "Claude got it"
// row before it leaves the tray.
export const STEER_READ_MS = 3000;

// The bridge's view of the messages sent into the running turn wins, but a
// message this phone is still sending (not on the bridge yet) stays. Rows
// Claude already read and that had their few seconds (`hidden`) stay gone.
// Once no turn runs they are part of the transcript, so the list empties.
export function mergeSteers(
  local: Steer[],
  server: ResumeStatus['steers'],
  running: boolean,
  hidden: ReadonlySet<string> = new Set(),
): Steer[] {
  if (!running) return [];
  const all = server ?? [];
  const known = new Set(all.map((st) => st.id));
  const fromServer: Steer[] = all
    .filter((st) => !hidden.has(st.id))
    .map((st) => ({ id: st.id, text: st.text, state: st.state }));
  return [...fromServer, ...local.filter((st) => st.state === 'sending' && !known.has(st.id))];
}

// Where a message typed while Claude works goes: into the running turn
// ("now") or the queue ("after this turn").
export type SendMode = 'now' | 'after';

// A status poll brings fresh arrays and objects even when nothing changed;
// keep the ones on screen then, so a quiet poll redraws nothing (1.13.0).
const keepIfSame =
  <T,>(next: T) =>
  (prev: T): T =>
    JSON.stringify(prev) === JSON.stringify(next) ? prev : next;
const emptied = <T,>(list: T[]): T[] => (list.length ? [] : list);

export default function useChatSession(sessionId: string) {
  // The turns with their paging, as one value (1.13.0). It opens with the
  // chat kept on the phone, when there is one, and the Mac refreshes it in
  // the background; the full-screen spinner shows only without it.
  // `restoring` = still reading the phone's copy (a few ms; the screen
  // stays blank instead of flashing the spinner).
  const [cachedAtOpen] = useState(() => peekCachedChat(sessionId));
  const [list, setList] = useState<TurnList>(cachedAtOpen ?? EMPTY_LIST);
  const [loading, setLoading] = useState(!cachedAtOpen);
  const [restoring, setRestoring] = useState(!cachedAtOpen);
  const [loadingMore, setLoadingMore] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [streamText, setStreamText] = useState('');
  const [streamTools, setStreamTools] = useState<ToolRef[]>([]);
  // Streamed text reaches the screen about 10 times a second, not once
  // per chunk (1.13.0). Flushed on done, a drop and Stop; cancelled when a
  // stream is replaced or the view clears.
  const [streamBuffer] = useState(() => createTextThrottle((text) => setStreamText((t) => t + text)));
  const [syncing, setSyncing] = useState(false);
  // Watching a running turn through /resume/attach (after leaving the
  // chat, a dropped stream or a relaunch): the reply streams in as if the
  // phone never left.
  const [live, setLive] = useState(false);
  // The last catch-up couldn't reach the bridge; it retries on its own.
  const [offline, setOffline] = useState(false);
  const [queued, setQueued] = useState<string[]>([]);
  // Why the queue waits (a working terminal tab, or the bridge's turn cap),
  // and the terminal tab holding this session, if any. While that tab
  // works, the bridge holds phone messages instead of starting a second
  // copy of the session, and catch-up keeps showing the tab's replies.
  const [held, setHeld] = useState<HoldReason | null>(null);
  const [heldBy, setHeldBy] = useState<string[]>([]); // titles of those sessions
  const [terminal, setTerminal] = useState<TerminalInfo | null>(null);
  // Voice turns only: the schema-guaranteed spoken summary of the last
  // finished reply (null otherwise / until it lands).
  const [speech, setSpeech] = useState<string | null>(null);
  // 1.9.0: queued messages with ids, whether the running turn can take a
  // message, the messages sent into it, the pause after Stop, a one-line
  // info notice, and the last deleted queued message (for Undo).
  const [queueItems, setQueueItems] = useState<QueueItem[]>([]);
  const [canInject, setCanInject] = useState(false);
  const [steers, setSteers] = useState<Steer[]>([]);
  // Read rows already shown for STEER_READ_MS, and their pending timers.
  const hiddenSteers = useRef(new Set<string>());
  const steerTimers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const [paused, setPaused] = useState(false);
  // The model the session runs on, and a pick waiting for its first reply
  // (ticket 39). Null until the first status, or on an older bridge.
  const [model, setModel] = useState<ModelStatus | null>(null);
  // Phone or Synced (ticket 41): the choice saved for this chat, whether
  // the bridge knows Synced (null until the first status), and what the
  // Mac tab shows while a message waits on a question there.
  const [choice, setChoice] = useState<ChatModeChoice>(NO_CHOICE);
  const [syncedSupported, setSyncedSupported] = useState<boolean | null>(null);
  const [tabScreen, setTabScreen] = useState<string | null>(null);
  const [question, setQuestion] = useState<TabQuestion | null>(null);
  const [auto, setAutoStatus] = useState<AutoStatus | null>(null); // null: an older bridge
  const chatMode = effectiveMode(choice, !!syncedSupported, !!terminal?.open);
  const [notice, setNotice] = useState<string | null>(null);
  const [lastDeleted, setLastDeleted] = useState<QueueItem | null>(null);
  const undoTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Kept in refs so listeners and timers see the latest without
  // re-subscribing. `inFlight` = a turn is expected to be running on the
  // Mac. A stream's token goes stale when it is replaced, so late events
  // from an aborted stream are ignored.
  const mounted = useRef(true);
  const inFlight = useRef(false);
  const pollTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pollIter = useRef(0);
  const sendCancel = useRef<(() => void) | null>(null);
  const sendVoice = useRef(false);
  const sendToken = useRef(0);
  const attachCancel = useRef<(() => void) | null>(null);
  const attachToken = useRef(0);
  const attachSupported = useRef(true);
  const loadingOlder = useRef(false);
  // Mirrors `list`, so a fetch that changes nothing skips setState.
  const listRef = useRef(list);
  const catchUpRef = useRef<(fromPoll?: boolean) => Promise<void>>(async () => {});
  // The saved choice, loaded before the first send, and the mode it gives
  // with the newest status.
  const choiceRef = useRef<ChatModeChoice>(NO_CHOICE);
  const choiceLoaded = useRef<Promise<void> | null>(null);
  const modeRef = useRef<ChatMode>('phone');
  const statusSeen = useRef(false);

  // Every change to the turns goes through here. Returns whether the
  // list changed; when it didn't, nothing is set and nothing redraws.
  const updateList = useCallback((change: (l: TurnList) => TurnList): boolean => {
    const next = change(listRef.current);
    if (next === listRef.current) return false;
    listRef.current = next;
    setList(next);
    return true;
  }, []);

  // The chat is open in a Mac tab, so it is followed even when the phone has
  // nothing running, also after a check that failed: without it one network
  // drop froze "working in the Mac terminal" on screen.
  const followsTab = useRef(false);

  // Mirror the bridge's in-flight state for this session.
  const applyStatus = useCallback((s: ResumeStatus) => {
    setQueued(keepIfSame(s.queued));
    setQueueItems(keepIfSame(s.queue_items ?? s.queued.map((p, i) => ({ id: `legacy-${i}`, preview: p, text: p }))));
    setHeld(s.held ?? null);
    setHeldBy(keepIfSame(titlesOf(s)));
    setTerminal(keepIfSame(s.terminal ?? null));
    setCanInject(!!s.can_inject);
    setPaused(!!s.paused);
    setModel(keepIfSame(s.model ?? null));
    setSyncedSupported(!!s.synced);
    setTabScreen(s.synced?.screen ?? null);
    setQuestion(keepIfSame(s.question ?? null));
    setAutoStatus(keepIfSame(s.auto ?? null));
    statusSeen.current = true;
    modeRef.current = effectiveMode(choiceRef.current, !!s.synced, !!s.terminal?.open);
    followsTab.current = modeRef.current === 'synced' || !!s.terminal?.open || !!s.question;
    setSteers((local) => keepIfSame(mergeSteers(local, s.steers, s.running, hiddenSteers.current))(local));
  }, []);

  const markSteer = useCallback((id: string, state: SteerState) => {
    setSteers((list) => list.map((st) => (st.id === id ? { ...st, state } : st)));
  }, []);

  // Merge a fetched latest page by index (lib/turnList): turns on screen
  // keep their objects, older pages loaded with loadOlder stay, so a
  // catch-up never yanks the reader back to the bottom page. A change is
  // kept on the phone for the next open.
  const applyPage = useCallback(
    (page: MessagesPage) => {
      if (updateList((l) => mergeLatest(l, page))) void saveCachedChat(sessionId, listRef.current);
    },
    [sessionId, updateList],
  );

  // Initial load. The phone's copy shows first, if there is one; the
  // latest page from the Mac then merges in. Without a copy, the
  // full-screen spinner shows and load errors are surfaced; with one, a
  // failed load keeps it on screen and the error shows in the status bar
  // until a refresh reaches the Mac.
  const applyLatest = useCallback(async () => {
    setError(null);
    // The fetch starts now; its failure is handled after the cache read.
    const latest = (async () => fetchMessages(sessionId))();
    latest.catch(() => {});
    const cached = await loadCachedChat(sessionId);
    if (!mounted.current) return;
    if (cached) {
      // Only into an empty view: a send made in the meantime keeps its row.
      updateList((l) => (newestIndex(l.turns) === null ? { ...cached, turns: [...l.turns, ...cached.turns] } : l));
      setLoading(false);
    }
    setRestoring(false);
    try {
      const page = await latest;
      if (!mounted.current) return;
      applyPage(page);
    } catch (e) {
      if (!mounted.current) return;
      const message = e instanceof Error ? e.message : String(e);
      if (cached) setSendError(message);
      else setError(message);
    } finally {
      if (mounted.current) setLoading(false);
    }
  }, [sessionId, applyPage, updateList]);

  const loadOlder = useCallback(async () => {
    // The ref guard stops a second scroll event from appending the same
    // page before the loading state lands.
    const { hasMore, nextBefore } = listRef.current;
    if (!hasMore || loadingOlder.current || nextBefore == null) return;
    loadingOlder.current = true;
    setLoadingMore(true);
    try {
      const page = await fetchMessages(sessionId, nextBefore);
      if (!mounted.current) return;
      // Older page is also newest-first; append after current turns so
      // the whole array stays globally newest-first (inverted list shows
      // index 0 at the bottom).
      updateList((l) => appendOlder(l, page));
    } catch {
      // A failed older-page fetch shouldn't wipe what's on screen.
    } finally {
      loadingOlder.current = false;
      if (mounted.current) setLoadingMore(false);
    }
  }, [sessionId, updateList]);

  const stopPolling = useCallback(() => {
    if (pollTimer.current) {
      clearTimeout(pollTimer.current);
      pollTimer.current = null;
    }
  }, []);

  const schedule = useCallback(
    (fixedMs?: number) => {
      const idx = Math.min(pollIter.current, CATCH_UP_INTERVALS_MS.length - 1);
      pollIter.current += 1;
      stopPolling();
      pollTimer.current = setTimeout(() => {
        void catchUpRef.current(true);
      }, fixedMs ?? CATCH_UP_INTERVALS_MS[idx]);
    },
    [stopPolling],
  );

  const stopAttach = useCallback(() => {
    attachToken.current += 1;
    attachCancel.current?.();
    attachCancel.current = null;
  }, []);

  // Drop the live send stream (the turn keeps running on the Mac).
  const detachSend = useCallback(() => {
    if (!sendCancel.current) return;
    streamBuffer.flush();
    sendToken.current += 1;
    sendCancel.current();
    sendCancel.current = null;
    setSending(false);
  }, [streamBuffer]);

  const clearLiveView = useCallback(() => {
    streamBuffer.cancel();
    setSending(false);
    setLive(false);
    setStreamText('');
    setStreamTools(emptied);
  }, [streamBuffer]);

  // Watch the running turn live. Call right after a transcript fetch: the
  // bridge replays only the message being written now, since finished
  // ones are already in the turns on screen.
  const follow = useCallback(() => {
    stopAttach();
    const token = attachToken.current;
    const mine = () => mounted.current && token === attachToken.current;
    setSending(false);
    setLive(true);
    streamBuffer.cancel();
    setStreamText('');
    setStreamTools(emptied);
    attachCancel.current = attachResumeStream(sessionId, {
      onText: (chunk) => mine() && streamBuffer.push(chunk),
      onTool: (tool) => mine() && setStreamTools((ts) => [...ts, tool]),
      onSteer: (id, state) => mine() && markSteer(id, state),
      onDone: () => {
        if (!mine()) return;
        attachCancel.current = null;
        streamBuffer.flush();
        // Keep the streamed reply on screen until catch-up swaps in the
        // transcript (or attaches to the next queued turn).
        void catchUpRef.current();
      },
      onDropped: (status) => {
        if (!mine()) return;
        attachCancel.current = null;
        streamBuffer.flush();
        if (status === 404) attachSupported.current = false; // older bridge
        schedule(); // the next pass re-attaches if the turn still runs
      },
    });
  }, [sessionId, schedule, stopAttach, markSteer, streamBuffer]);

  // Catch-up: the Mac's transcript is the source of truth. Each pass reads
  // the "is a resume still running?" signal + the latest turns. While a
  // turn runs it attaches to it live (or polls on an older bridge); once
  // everything finished, the last pass shows the final reply and stops.
  // Never re-sends, so it is safe on reconnect / foreground / refresh.
  const catchUp = useCallback(
    async (fromPoll = false) => {
      if (!fromPoll) pollIter.current = 0;
      stopPolling();
      if (sendCancel.current) {
        // A live send stream drives the view; its done or drop calls
        // catch-up again. Only mirror the server queue meanwhile.
        try {
          const s = await resumeStatus(sessionId);
          if (mounted.current) applyStatus(s);
        } catch {
          // the stream itself reports trouble
        }
        return;
      }
      let status: ResumeStatus;
      try {
        // One request: only the turns after the newest on screen (bridge
        // ticket 35) plus the status, read first on the Mac (ticket 36).
        // An older bridge leaves the status out; it is then asked for
        // separately. Pages merge by index either way.
        const page = await fetchMessages(sessionId, null, PAGE_SIZE, newestIndex(listRef.current.turns), true);
        status = page.status ?? (await resumeStatus(sessionId));
        // A send started while this was on its way: its stream drives the
        // view now, and this older answer would clear it.
        if (!mounted.current || sendCancel.current) return;
        applyPage(page);
        applyStatus(status);
        if (!fromPoll) setSendError(null); // a timed check never hides an error
        setOffline(false);
      } catch {
        if (!mounted.current || sendCancel.current) return;
        // Offline or ngrok reconnecting: keep the busy state and retry
        // with backoff, so the bar can't stick once the Mac is back.
        setOffline(true);
        if (inFlight.current || followsTab.current) schedule();
        return;
      }

      // Busy while a turn is generating OR messages are still queued.
      if (status.running || status.queue_count > 0) {
        inFlight.current = true;
        setSyncing(true);
        if (status.running && attachSupported.current) {
          pollIter.current = 0;
          follow();
        } else {
          stopAttach();
          clearLiveView();
          schedule(modeRef.current === 'synced' ? TAB_BUSY_MS : undefined);
        }
      } else {
        // Nothing running and nothing queued: the latest fetch already
        // has every reply.
        inFlight.current = false;
        stopAttach();
        clearLiveView();
        setSyncing(false);
        setQueued(emptied);
        setQueueItems(emptied);
        setSteers(emptied);
        // A terminal tab is working on this session: keep pulling the
        // transcript so its replies show up here too.
        const tabWorks = !!(status.terminal?.active || status.terminal?.waiting || status.question);
        pollIter.current = 0;
        if (followsTab.current) schedule(tabWorks ? TAB_BUSY_MS : TAB_QUIET_MS);
      }
    },
    [sessionId, applyPage, applyStatus, clearLiveView, follow, schedule, stopAttach, stopPolling],
  );
  catchUpRef.current = catchUp;

  // "Claude got it" shows for a few seconds, then the row leaves the tray.
  useEffect(() => {
    for (const st of steers) {
      if (st.state !== 'read' || hiddenSteers.current.has(st.id) || steerTimers.current.has(st.id)) continue;
      const id = st.id;
      steerTimers.current.set(
        id,
        setTimeout(() => {
          steerTimers.current.delete(id);
          hiddenSteers.current.add(id);
          if (mounted.current) setSteers((list) => list.filter((x) => x.id !== id));
        }, STEER_READ_MS),
      );
    }
  }, [steers]);

  // Back from the background: iOS froze the app, so a text send's stream
  // or the attach may be dead without saying so. Re-sync and attach fresh.
  // A voice send keeps its stream (it carries the spoken summary); the
  // stream's idle watchdog catches it if it died.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state !== 'active' || (!inFlight.current && !followsTab.current)) return;
      if (sendCancel.current && sendVoice.current) return;
      detachSend();
      void catchUp();
    });
    return () => sub.remove();
  }, [catchUp, detachSend]);

  // Leaving the chat closes every stream and timer. The turn keeps
  // running on the Mac; reopening the chat attaches to it again.
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      streamBuffer.cancel();
      stopPolling();
      stopAttach();
      steerTimers.current.forEach(clearTimeout);
      steerTimers.current.clear();
      sendToken.current += 1;
      sendCancel.current?.();
      sendCancel.current = null;
    };
  }, [stopPolling, stopAttach, streamBuffer]);

  // The top-bar button. During a turn it restarts catch-up (a fresh
  // transcript plus a fresh attach); otherwise it pulls the latest turns
  // and picks up a turn started elsewhere. Keeps what's on screen when
  // the bridge can't be reached.
  const refresh = useCallback(async () => {
    if (sendCancel.current && sendVoice.current) return;
    detachSend();
    setRefreshing(true);
    try {
      await catchUp();
    } finally {
      if (mounted.current) setRefreshing(false);
    }
  }, [catchUp, detachSend]);

  // The choice kept on the phone for this chat, read once.
  const loadChoice = useCallback(() => {
    choiceLoaded.current ??= loadChatMode(sessionId).then((saved) => {
      choiceRef.current = saved;
      if (mounted.current) setChoice(saved);
    });
    return choiceLoaded.current;
  }, [sessionId]);
  useEffect(() => void loadChoice(), [loadChoice]);

  const changeChoice = useCallback(
    (change: Partial<ChatModeChoice>) => {
      const next = { ...choiceRef.current, ...change };
      choiceRef.current = next;
      setChoice(next);
      void saveChatMode(sessionId, next);
    },
    [sessionId],
  );

  // Send a message. If nothing is in flight, stream it live. If a turn is
  // already running or messages are queued, QUEUE it server-side: the
  // bridge keeps advancing the conversation even if the phone locks, and
  // catch-up pulls it all when we return. `restore` is called when the
  // message must be handed back to the composer (send never started).
  const send = useCallback(
    async (
      message: string,
      images: OutgoingImage[],
      files: OutgoingFile[],
      restore: () => void,
      options?: { voice?: boolean; mode?: SendMode; spoken?: boolean; onWay?: (synced: boolean) => void; onTalk?: (talk: TalkStart | null) => void },
    ) => {
      if (!message && images.length === 0 && files.length === 0) return;
      setSendError(null);
      setNotice(null);
      setSpeech(null);
      const voice = options?.voice ?? false;
      const spoken = options?.spoken ?? false;
      const mode = options?.mode ?? 'after';

      const preview = message || `📎 ${images.length + files.length} attachment(s)`;

      // The mode has to be known before anything goes out: a message sent
      // the moment the chat opens must not take the wrong way.
      if (!statusSeen.current) {
        await loadChoice();
        try {
          const s = await resumeStatus(sessionId);
          if (mounted.current) applyStatus(s);
        } catch {
          // The send below reports that the Mac can't be reached.
        }
        if (!mounted.current) return;
      }
      const intoTab = modeRef.current === 'synced' && !voice;
      options?.onWay?.(intoTab);
      if (intoTab) {
        // In talk mode the tab's hook knows a voice message by its mark.
        const typed = spoken ? asVoiceMessage(message) : message;
        setQueued((q) => [...q, preview]);
        setSyncing(true);
        inFlight.current = true;
        try {
          const sent = await enqueueResume(sessionId, typed, images, files, false, false, { synced: true, now: mode === 'now' });
          options?.onTalk?.(sent?.talk ?? null);
        } catch (e) {
          if (!mounted.current) return;
          inFlight.current = false;
          setSyncing(false);
          restore();
          await catchUp();
          if (mounted.current) setSendError(e instanceof Error ? e.message : String(e));
          return;
        }
        // Used once, Synced stays this chat's mode, also after its tab closes.
        if (choiceRef.current.mode !== 'synced') changeChoice({ mode: 'synced' });
        if (mounted.current) void catchUp();
        return;
      }
      const connectors = choiceRef.current.connectors;
      // A terminal tab working on this session counts as busy: the bridge
      // queues the message until the tab is done, never a second copy.
      const busy = sending || syncing || live || queued.length > 0 || !!terminal?.active;
      // "Now": into the running turn. If the turn can't take it (it is
      // ending, or it is a voice turn), it falls back to the queue.
      if (busy && mode === 'now' && !voice && (canInject || sending || live)) {
        const tempId = `sending-${Date.now()}`;
        setSteers((list) => [...list, { id: tempId, text: preview, state: 'sending' }]);
        inFlight.current = true;
        try {
          const r = await injectMessage(sessionId, message, images, files);
          if (!mounted.current) return;
          setSteers((list) => list.map((st) => (st.id === tempId ? { id: r.id, text: preview, state: 'sent' } : st)));
          return;
        } catch {
          if (!mounted.current) return;
          setSteers((list) => list.filter((st) => st.id !== tempId));
          setNotice('The turn could not take it, so it is queued as the next message.');
        }
      }
      if (busy) {
        setQueued((q) => [...q, preview]); // optimistic; status polls reconcile
        inFlight.current = true;
        try {
          await enqueueResume(sessionId, message, images, files, voice, spoken, { connectors });
        } catch (e) {
          setQueued((q) => {
            const i = q.lastIndexOf(preview);
            return i === -1 ? q : [...q.slice(0, i), ...q.slice(i + 1)];
          });
          restore();
          setSendError(e instanceof Error ? e.message : String(e));
          return;
        }
        setSyncing(true);
        void catchUp(); // reflect the queue + drive it to completion
        return;
      }

      // Nothing in flight → stream it live.
      stopAttach();
      setSending(true);
      setLive(false);
      streamBuffer.cancel();
      setStreamText('');
      setStreamTools(emptied);
      inFlight.current = true;

      const optimistic: Turn = {
        index: OPTIMISTIC_INDEX,
        uuid: 'optimistic',
        role: 'user',
        text: preview,
        tool_calls: 0,
        tools: [],
        timestamp: null,
      };
      updateList((l) => ({ ...l, turns: [optimistic, ...l.turns] })); // newest-first: index 0 = bottom

      sendToken.current += 1;
      const token = sendToken.current;
      const mine = () => mounted.current && token === sendToken.current;
      const release = () => {
        if (token === sendToken.current) sendCancel.current = null;
      };

      const rollback = () => {
        inFlight.current = false;
        updateList(withoutOptimistic);
        restore();
        setSending(false);
        streamBuffer.cancel();
        setStreamText('');
        setStreamTools(emptied);
      };

      sendVoice.current = voice;
      sendCancel.current = resumeSessionStream(
        sessionId,
        message,
        {
          onText: (chunk) => mine() && streamBuffer.push(chunk),
          onTool: (tool) => mine() && setStreamTools((ts) => [...ts, tool]),
          onSpeech: (s) => mine() && setSpeech(s),
          onSteer: (id, state) => mine() && markSteer(id, state),
          onQueued: (reason) => {
            if (!mine()) return;
            // The bridge queued it instead (a terminal tab started working,
            // or the turn cap): it isn't in the transcript yet, so show it
            // in the queue, not as a sent turn. `done` follows.
            updateList(withoutOptimistic);
            setQueued((q) => [...q, preview]);
            setHeld(reason);
            setSending(false);
          },
          onError: (msg) => {
            if (!mine()) return;
            release();
            // Failed before producing a turn (couldn't reach bridge / 409 /
            // bad key): roll back so the message isn't lost.
            rollback();
            setSendError(msg);
            if (followsTab.current) schedule(TAB_QUIET_MS);
          },
          onDone: async () => {
            if (!mine()) return;
            release();
            streamBuffer.flush(); // the whole reply, before the transcript swaps in
            // The `done` event fired: this streamed turn finished. Catch-up
            // swaps in the canonical turns and, if a queued message is
            // still draining, attaches to it.
            await catchUp();
          },
          onInterrupted: () => {
            if (!mine()) return;
            release();
            streamBuffer.flush();
            // Connection dropped before `done`, but the turn IS running on
            // the Mac. Don't roll back and don't error: catch-up re-syncs
            // and attaches to the rest of the turn.
            void catchUp();
          },
        },
        images,
        files,
        voice,
        spoken,
        connectors,
      );
    },
    [
      sending, syncing, live, queued.length, terminal, canInject, sessionId, applyStatus, catchUp, changeChoice,
      loadChoice, markSteer, schedule, stopAttach, streamBuffer, updateList,
    ],
  );

  // Throws when the bridge refuses, so the sheet can say why.
  const pickModel = useCallback(
    async (id: string) => {
      const status = await apiPickModel(sessionId, id);
      if (mounted.current) setModel(status);
    },
    [sessionId],
  );

  // "Send anyway": run the queued messages now instead of waiting for the
  // terminal tab (or the turn cap). For when Ken knows it's safe.
  const sendAnyway = useCallback(async () => {
    try {
      await releaseQueue(sessionId);
    } catch (e) {
      setSendError(e instanceof Error ? e.message : String(e));
      return;
    }
    setHeld(null);
    void catchUp();
  }, [sessionId, catchUp]);

  // Run an action against the bridge, show its error, then re-sync.
  const act = useCallback(
    async <T,>(fn: () => Promise<T>): Promise<T | null> => {
      setSendError(null);
      try {
        const r = await fn();
        if (mounted.current) void catchUp();
        return r;
      } catch (e) {
        // Re-sync first: a successful catch-up clears sendError, and this
        // error must stay on screen.
        if (mounted.current) await catchUp();
        if (mounted.current) setSendError(e instanceof Error ? e.message : String(e));
        return null;
      }
    },
    [catchUp],
  );

  const setAuto = useCallback(
    (on: boolean) => {
      void act(async () => {
        const next = await apiSetAuto(sessionId, on);
        if (mounted.current) setAutoStatus(next);
      });
    },
    [act, sessionId],
  );

  // Answer the Mac tab's question. The error comes back to its card.
  // `instead`: sent to Claude in the tab after a No, what to do instead.
  const answer = useCallback(
    async (choice: number, text?: string, instead?: string): Promise<string | null> => {
      if (!question) return null;
      let failed: string | null = null;
      try {
        await apiAnswerQuestion(sessionId, question.id, choice, text);
        if (instead) await enqueueResume(sessionId, instead, [], [], false, false, { synced: true });
      } catch (e) {
        failed = e instanceof Error ? e.message : String(e);
      }
      if (mounted.current) await catchUp();
      return failed;
    },
    [catchUp, question, sessionId],
  );

  // Stop the running turn, like Esc in the terminal. Queued messages wait
  // until runQueue, so they can be fixed first.
  // A phone turn is interrupted directly; a session working in a Mac tab
  // gets Esc in that tab (1.12.0).
  const stop = useCallback(() => {
    streamBuffer.flush(); // show every word that came in before Stop
    return act<unknown>(() =>
      sending || live || canInject || !terminal?.active ? stopTurn(sessionId) : stopSession(sessionId),
    );
  }, [act, sessionId, sending, live, canInject, terminal, streamBuffer]);
  const resumeQueue = useCallback(() => act(() => apiRunQueue(sessionId)), [act, sessionId]);

  // Phone or Synced for this chat, from now on. Messages still waiting go
  // the new way too.
  const setChatMode = useCallback(
    (mode: ChatMode) => {
      changeChoice({ mode });
      modeRef.current = effectiveMode(choiceRef.current, !!syncedSupported, !!terminal?.open);
      const how = { synced: mode === 'synced', connectors: choiceRef.current.connectors };
      if (queueItems.length > 0) void act(() => setQueueMode(sessionId, how));
      else void catchUp();
    },
    [act, catchUp, changeChoice, queueItems.length, sessionId, syncedSupported, terminal],
  );
  const setConnectors = useCallback((connectors: boolean) => changeChoice({ connectors }), [changeChoice]);

  const noteSent = useCallback((item: QueueItem | undefined, status: string) => {
    if (status === 'sent_mid_turn' && item) {
      setSteers((list) => [...list, { id: item.id, text: item.preview, state: 'sent' }]);
    } else if (status === 'next') {
      setNotice("This turn can't take messages. It runs as soon as the turn ends.");
    }
  }, []);

  // A queued message, now: into the running turn when it can take it,
  // else first in line past any hold.
  const sendNow = useCallback(
    async (id: string) => {
      const item = queueItems.find((q) => q.id === id);
      setQueueItems((items) => items.filter((q) => q.id !== id));
      const r = await act(() => sendQueuedNow(sessionId, id));
      if (r && mounted.current) noteSent(item, r.status);
    },
    [act, noteSent, queueItems, sessionId],
  );

  const sendAllNow = useCallback(async () => {
    const items = queueItems;
    setQueueItems([]);
    const r = await act(() => sendAllQueuedNow(sessionId));
    if (r && mounted.current) for (const s of r.sent) noteSent(items.find((q) => q.id === s.id), s.status);
  }, [act, noteSent, queueItems, sessionId]);

  // Delete a queued message; Undo puts it back within UNDO_MS.
  const deleteQueued = useCallback(
    async (id: string) => {
      const item = queueItems.find((q) => q.id === id);
      setQueueItems((items) => items.filter((q) => q.id !== id));
      setQueued((q) => {
        const i = item ? q.indexOf(item.preview) : -1;
        return i === -1 ? q : [...q.slice(0, i), ...q.slice(i + 1)];
      });
      const r = await act(() => apiDeleteQueued(sessionId, id));
      if (!r || !item || !mounted.current) return;
      if (undoTimer.current) clearTimeout(undoTimer.current);
      setLastDeleted(item);
      undoTimer.current = setTimeout(() => {
        if (mounted.current) setLastDeleted(null);
      }, UNDO_MS);
    },
    [act, queueItems, sessionId],
  );

  const undoDelete = useCallback(async () => {
    const item = lastDeleted;
    if (!item) return;
    if (undoTimer.current) clearTimeout(undoTimer.current);
    setLastDeleted(null);
    await act(() => restoreQueued(sessionId, item.id));
  }, [act, lastDeleted, sessionId]);

  const editQueued = useCallback(
    async (id: string, text: string) => {
      const clean = text.trim();
      if (!clean) return;
      setQueueItems((items) => items.map((q) => (q.id === id ? { ...q, text: clean, preview: clean } : q)));
      await act(() => apiEditQueued(sessionId, id, clean));
    },
    [act, sessionId],
  );

  useEffect(
    () => () => {
      if (undoTimer.current) clearTimeout(undoTimer.current);
    },
    [],
  );

  // On open (mount: a fresh app launch or coming back to the chat after
  // leaving), load the conversation AND ask the server whether a resume
  // is still running for this session. That state lives on the bridge,
  // so it is right even if the app was killed mid-turn: if running,
  // catch up and attach to it.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      await applyLatest();
      await loadChoice();
      if (cancelled) return;
      try {
        const status = await resumeStatus(sessionId);
        if (cancelled) return;
        applyStatus(status);
        if (status.running || status.queue_count > 0) {
          inFlight.current = true;
          void catchUp();
        } else if (status.terminal?.open || modeRef.current === 'synced') {
          void catchUp(); // follow the terminal tab's replies
        }
      } catch {
        // offline / status unavailable: ⟳ or foreground will retry
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [applyLatest, applyStatus, catchUp, loadChoice, sessionId]);

  return {
    // conversation
    turns: list.turns,
    hasMore: list.hasMore,
    loading,
    restoring,
    loadingMore,
    refreshing,
    error,
    refresh,
    loadOlder,
    // send / live state
    send,
    sending,
    sendError,
    syncing,
    live,
    offline,
    queued,
    held,
    heldBy,
    terminal,
    sendAnyway,
    // 1.9.0: talk to the running turn and handle the queue
    queueItems,
    canInject,
    steers,
    paused,
    notice,
    lastDeleted,
    stop,
    resumeQueue,
    sendNow,
    sendAllNow,
    deleteQueued,
    undoDelete,
    editQueued,
    streamText,
    streamTools,
    speech,
    model,
    pickModel,
    // 1.17.0: Phone or Synced
    chatMode,
    syncedSupported: !!syncedSupported,
    connectors: choice.connectors,
    setChatMode,
    setConnectors,
    tabScreen,
    question,
    answer,
    auto,
    setAuto,
  };
}
