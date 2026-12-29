import AsyncStorage from '@react-native-async-storage/async-storage';
import type { SessionCard, ToolRef, Turn } from '../api/types';
import { EMPTY_LIST, newestPage, type TurnList } from './turnList';

// The last view of the chats and of the session list, kept on the phone
// (1.13.0) so opening the app or a chat shows it at once while the Mac
// refreshes it in the background. A chat keeps its newest page (up to 50
// turns) plus paging, for the 20 most recently opened chats; the oldest
// one is dropped when a 21st is saved. Entries carry a format version and
// are checked on read: a corrupt or old-format entry is ignored and
// removed, never shown. Storage failing never breaks the app; it only
// means no cached view. A copy is kept in memory too, so coming back to a
// chat in the same run needs no storage read at all.

export const MAX_CACHED_CHATS = 20;
// 2: turns moved up when compactions got their own line (bridge ticket 48),
// and an older copy would show some of them twice.
const VERSION = 2;
const CHAT_PREFIX = 'chat-cache:';
const CHAT_INDEX_KEY = 'chat-cache-index'; // session ids, most recently opened first
const SESSIONS_KEY = 'sessions-cache';

const chats = new Map<string, TurnList>();
let sessions: SessionCard[] | null = null;

// Storage writes run one after another, so the index never loses an
// update and a delete always lands after an earlier save.
let queue: Promise<unknown> = Promise.resolve();
function serial(task: () => Promise<void>): Promise<void> {
  const run = queue.then(task).catch(() => {
    // storage failing must never break the chat
  });
  queue = run;
  return run;
}

const isObject = (x: unknown): x is Record<string, any> => typeof x === 'object' && x !== null;
const isStringOrNull = (x: unknown) => x === null || typeof x === 'string';

function isTool(x: unknown): x is ToolRef {
  return isObject(x) && typeof x.name === 'string' && typeof x.label === 'string' && isStringOrNull(x.stat);
}

function isTurn(x: unknown): x is Turn {
  return (
    isObject(x) &&
    Number.isInteger(x.index) &&
    x.index >= 0 &&
    (x.role === 'user' || x.role === 'assistant' || x.role === 'tool') &&
    isStringOrNull(x.uuid) &&
    isStringOrNull(x.text) &&
    typeof x.tool_calls === 'number' &&
    Array.isArray(x.tools) &&
    x.tools.every(isTool) &&
    isStringOrNull(x.timestamp)
  );
}

function isCard(x: unknown): x is SessionCard {
  return (
    isObject(x) &&
    typeof x.session_id === 'string' &&
    typeof x.title === 'string' &&
    typeof x.project === 'string' &&
    typeof x.message_count === 'number' &&
    typeof x.last_activity === 'number' &&
    isStringOrNull(x.cwd)
  );
}

// A chat entry as stored: { v, turns, nextBefore, hasMore }.
function toChat(raw: string | null): TurnList | null {
  if (!raw) return null;
  try {
    const x = JSON.parse(raw);
    if (!isObject(x) || x.v !== VERSION || !Array.isArray(x.turns) || !x.turns.every(isTurn)) return null;
    if (typeof x.hasMore !== 'boolean' || !(x.nextBefore === null || Number.isInteger(x.nextBefore))) return null;
    return { turns: x.turns, nextBefore: x.nextBefore, hasMore: x.hasMore };
  } catch {
    return null;
  }
}

function toIds(raw: string | null): string[] {
  try {
    const x = raw ? JSON.parse(raw) : null;
    return isObject(x) && x.v === VERSION && Array.isArray(x.ids) ? x.ids.filter((id: unknown) => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

// Move `id` to the front of the recently opened list (or take it out with
// `remove`), and drop the chats past MAX_CACHED_CHATS.
async function updateIndex(id: string, remove = false): Promise<void> {
  const ids = toIds(await AsyncStorage.getItem(CHAT_INDEX_KEY)).filter((x) => x !== id);
  if (!remove) ids.unshift(id);
  const evicted = ids.splice(MAX_CACHED_CHATS);
  for (const old of evicted) chats.delete(old);
  if (evicted.length) await AsyncStorage.multiRemove(evicted.map((old) => CHAT_PREFIX + old));
  await AsyncStorage.setItem(CHAT_INDEX_KEY, JSON.stringify({ v: VERSION, ids }));
}

// The cached chat already in memory, for an instant first render.
export function peekCachedChat(sessionId: string): TurnList | null {
  return chats.get(sessionId) ?? null;
}

// The cached chat (memory, else storage), or null. Counts as opening it,
// so it moves to the front of the 20 kept.
export async function loadCachedChat(sessionId: string): Promise<TurnList | null> {
  let list = chats.get(sessionId) ?? null;
  if (!list) {
    let raw: string | null = null;
    try {
      raw = await AsyncStorage.getItem(CHAT_PREFIX + sessionId);
    } catch {
      return null;
    }
    list = toChat(raw);
    if (!list) {
      if (raw) void removeCachedChat(sessionId); // corrupt or old format
      return null;
    }
    chats.set(sessionId, list);
  }
  void serial(() => updateIndex(sessionId));
  return list;
}

// Keep the newest page of this chat (the optimistic row and older pages
// are left out).
export function saveCachedChat(sessionId: string, list: TurnList): Promise<void> {
  const page = newestPage(list);
  if (page === EMPTY_LIST || !page.turns.length) return Promise.resolve();
  chats.set(sessionId, page);
  const entry = JSON.stringify({ v: VERSION, turns: page.turns, nextBefore: page.nextBefore, hasMore: page.hasMore });
  return serial(async () => {
    await AsyncStorage.setItem(CHAT_PREFIX + sessionId, entry);
    await updateIndex(sessionId);
  });
}

// A deleted session leaves no cached chat behind.
export function removeCachedChat(sessionId: string): Promise<void> {
  chats.delete(sessionId);
  return serial(async () => {
    await AsyncStorage.removeItem(CHAT_PREFIX + sessionId);
    await updateIndex(sessionId, true);
  });
}

export function peekCachedSessions(): SessionCard[] | null {
  return sessions;
}

// The last session list, or null when none was kept (or it is corrupt).
export async function loadCachedSessions(): Promise<SessionCard[] | null> {
  if (sessions) return sessions;
  try {
    const raw = await AsyncStorage.getItem(SESSIONS_KEY);
    const x = raw ? JSON.parse(raw) : null;
    if (isObject(x) && x.v === VERSION && Array.isArray(x.sessions) && x.sessions.every(isCard)) {
      sessions = x.sessions;
      return sessions;
    }
    if (raw) void serial(() => AsyncStorage.removeItem(SESSIONS_KEY));
  } catch {
    // unreadable: no cached list
  }
  return null;
}

export function saveCachedSessions(list: SessionCard[]): Promise<void> {
  sessions = list;
  const entry = JSON.stringify({ v: VERSION, sessions: list });
  return serial(() => AsyncStorage.setItem(SESSIONS_KEY, entry));
}

// Forget the in-memory copies so the next read goes to storage. Tests
// call it between cases.
export function clearMemoryCache(): void {
  chats.clear();
  sessions = null;
}
