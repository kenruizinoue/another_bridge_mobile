import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { fetchSessions } from '../api/sessions';
import type { SessionCard } from '../api/types';
import { loadCachedSessions, peekCachedSessions, saveCachedSessions } from '../lib/localCache';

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

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  // Show a fetch's result and keep it on the phone, or its error.
  const settle = useCallback(async (request: Promise<SessionCard[]>) => {
    try {
      const list = await request;
      if (!mounted.current) return;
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

  // Coming back to the app while the error shows (the bridge or tunnel was
  // down) retries by itself, so a fixed Mac needs no tap.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active' && errorRef.current) void refresh();
    });
    return () => sub.remove();
  }, [refresh]);

  // A deleted session leaves the list, here and on the phone.
  const remove = useCallback((sessionId: string) => {
    const next = sessionsRef.current.filter((c) => c.session_id !== sessionId);
    setSessions(next);
    void saveCachedSessions(next);
  }, []);

  return { sessions, loading, restoring, refreshing, error, refresh, remove };
}
