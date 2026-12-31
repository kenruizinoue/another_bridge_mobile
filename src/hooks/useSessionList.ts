import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { fetchLive, fetchSessions } from '../api/sessions';
import type { SessionCard, TerminalInfo } from '../api/types';
import { loadCachedSessions, peekCachedSessions, saveCachedSessions } from '../lib/localCache';

type Terminals = Record<string, TerminalInfo>;

// How long to wait after the live request failed, longer each time.
export const LIVE_RETRY_MS = [5000, 10000, 30000];

/** The cards with what their Mac tabs do now; the same list when nothing changed. */
function withTerminals(list: SessionCard[], terminals: Terminals | null): SessionCard[] {
  if (!terminals) return list;
  let changed = false;
  const next = list.map((card) => {
    const terminal = terminals[card.session_id] ?? null;
    if (JSON.stringify(card.terminal ?? null) === JSON.stringify(terminal)) return card;
    changed = true;
    return { ...card, terminal };
  });
  return changed ? next : list;
}

const workingIds = (terminals: Terminals): string =>
  Object.keys(terminals)
    .filter((id) => terminals[id].active || terminals[id].shells)
    .sort()
    .join();

// The session list's state (1.13.0, moved out of the screen). The last
// list kept on the phone shows at once on launch and the Mac refreshes it
// in the background; the spinner shows only when there is no kept list.
// `restoring` = still reading the phone's copy (a few ms; the screen stays
// blank instead of flashing the spinner).
//
// The error stays up until a load succeeds, so a retry from the error
// screen never flashes an empty "No conversations" list. With a list on
// screen, a failed refresh keeps the list and the screen says it is the
// last one.
//
// While the list is on screen one request stays open on the bridge, which
// answers when a Mac tab starts or stops working (1.33.0).
export default function useSessionList() {
  const [cachedAtOpen] = useState(peekCachedSessions);
  const [sessions, setSessions] = useState<SessionCard[]>(cachedAtOpen ?? []);
  const [loading, setLoading] = useState(!cachedAtOpen);
  const [restoring, setRestoring] = useState(!cachedAtOpen);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mounted = useRef(true);
  const sessionsRef = useRef(sessions);
  sessionsRef.current = sessions;
  const errorRef = useRef(error);
  errorRef.current = error;
  // The newest word on the Mac tabs, null while the phone isn't following.
  const terminals = useRef<Terminals | null>(null);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  // Show a fetch's result and keep it on the phone, or its error.
  const settle = useCallback(async (request: Promise<SessionCard[]>) => {
    try {
      const fetched = await request;
      if (!mounted.current) return;
      const list = withTerminals(fetched, terminals.current);
      setSessions(list);
      setError(null);
      void saveCachedSessions(list);
    } catch (e) {
      if (mounted.current) setError(e instanceof Error ? e.message : String(e));
    }
  }, []);

  // Pull to refresh, Retry, and coming back to the app after an error.
  const refresh = useCallback(async () => {
    setRefreshing(true);
    await settle((async () => fetchSessions())());
    if (mounted.current) setRefreshing(false);
  }, [settle]);

  // On open: the kept list first, then the Mac's.
  useEffect(() => {
    let alive = true;
    void (async () => {
      const latest = (async () => fetchSessions())();
      latest.catch(() => {}); // settled below, after the cache read
      const cached = await loadCachedSessions();
      if (!alive) return;
      if (cached) {
        setSessions(cached);
        setLoading(false);
      }
      setRestoring(false);
      await settle(latest);
      if (alive) setLoading(false);
    })();
    return () => {
      alive = false;
    };
  }, [settle]);

  // Follow the Mac tabs while the list is on screen and the app is open.
  // `run` counts the starts, so an answer to an older one is dropped.
  // Coming back to the app reads the list again; with the error showing (the
  // bridge or tunnel was down) that is a visible retry.
  useEffect(() => {
    let run = 0;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const stop = () => {
      run += 1;
      terminals.current = null;
      if (timer) clearTimeout(timer);
      timer = null;
    };
    const follow = async () => {
      stop();
      const mine = run;
      let seen = '';
      let fails = 0;
      while (mine === run) {
        try {
          const live = await fetchLive(seen);
          if (mine !== run) return;
          const before = terminals.current;
          terminals.current = live.terminals;
          seen = live.version;
          fails = 0;
          const next = withTerminals(sessionsRef.current, live.terminals);
          if (next !== sessionsRef.current) {
            setSessions(next);
            void saveCachedSessions(next);
          }
          // A tab started or stopped: the order, counts and titles moved too.
          if (errorRef.current || (before && workingIds(before) !== workingIds(live.terminals))) {
            void settle((async () => fetchSessions())());
          }
        } catch {
          if (mine !== run) return;
          terminals.current = null;
          const wait = LIVE_RETRY_MS[Math.min(fails, LIVE_RETRY_MS.length - 1)];
          fails += 1;
          seen = '';
          await new Promise<void>((done) => (timer = setTimeout(done, wait)));
          if (mine !== run) return;
          // Also what keeps the list fresh with a bridge that has no /live.
          await settle((async () => fetchSessions())());
        }
      }
    };
    void follow();
    let away = false;
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'background') {
        away = true;
        stop();
      } else if (state === 'active') {
        if (errorRef.current) void refresh();
        else if (away) void settle((async () => fetchSessions())());
        if (away) void follow();
        away = false;
      }
    });
    return () => {
      stop();
      sub.remove();
    };
  }, [refresh, settle]);

  // A deleted session leaves the list, here and on the phone.
  const remove = useCallback((sessionId: string) => {
    const next = sessionsRef.current.filter((c) => c.session_id !== sessionId);
    setSessions(next);
    void saveCachedSessions(next);
  }, []);

  return { sessions, loading, restoring, refreshing, error, refresh, remove };
}
