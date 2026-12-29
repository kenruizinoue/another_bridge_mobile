import AsyncStorage from '@react-native-async-storage/async-storage';
import type { SessionCard, Turn } from '../../api/types';
import {
  clearMemoryCache,
  loadCachedChat,
  loadCachedSessions,
  MAX_CACHED_CHATS,
  peekCachedChat,
  peekCachedSessions,
  removeCachedChat,
  saveCachedChat,
  saveCachedSessions,
} from '../localCache';
import type { TurnList } from '../turnList';

// (jest.afterEnv.js empties storage and the memory copies before each test)

const turn = (index: number): Turn => ({
  index,
  uuid: `u${index}`,
  role: 'assistant',
  text: `reply ${index}`,
  tool_calls: 1,
  tools: [{ name: 'Bash', label: 'Bash(ls)', stat: null }],
  timestamp: '2026-11-30T10:00:00Z',
});

const list = (newest: number, count = 3): TurnList => ({
  turns: Array.from({ length: count }, (_, i) => turn(newest - i)),
  nextBefore: newest - count + 1 > 0 ? newest - count + 1 : null,
  hasMore: newest - count + 1 > 0,
});

const card = (id: string): SessionCard => ({
  session_id: id,
  title: `Session ${id}`,
  cwd: '/repo',
  project: 'repo',
  message_count: 3,
  created_at: null,
  last_activity: 1,
  size_bytes: 10,
});

// Read through storage, not the in-memory copy.
async function fromStorage(id: string) {
  clearMemoryCache();
  return loadCachedChat(id);
}

const storedIds = async () => JSON.parse((await AsyncStorage.getItem('chat-cache-index')) ?? '{"ids":[]}').ids;

describe('chats', () => {
  it('stores a chat and reads it back from storage', async () => {
    await saveCachedChat('a', list(9));
    expect(peekCachedChat('a')).toEqual(list(9));
    expect(await fromStorage('a')).toEqual(list(9));
    expect(peekCachedChat('a')).toEqual(list(9)); // the read refills memory
  });

  it('keeps only the newest 50 written turns, never the optimistic row', async () => {
    const optimistic: Turn = { ...turn(0), index: -1, uuid: 'optimistic' };
    await saveCachedChat('a', { turns: [optimistic, ...list(119, 120).turns], nextBefore: null, hasMore: false });
    const kept = await fromStorage('a');
    expect(kept!.turns).toHaveLength(50);
    expect(kept!.turns[0].index).toBe(119);
    expect(kept!.nextBefore).toBe(70);
    expect(kept!.hasMore).toBe(true);
  });

  it('overwrites the entry on each save', async () => {
    await saveCachedChat('a', list(9));
    await saveCachedChat('a', list(12));
    expect((await fromStorage('a'))!.turns[0].index).toBe(12);
  });

  it('returns null for a chat it never kept', async () => {
    expect(await loadCachedChat('nope')).toBeNull();
    expect(peekCachedChat('nope')).toBeNull();
  });

  it(`keeps the ${MAX_CACHED_CHATS} most recently opened chats and drops the oldest`, async () => {
    for (let i = 0; i < MAX_CACHED_CHATS; i++) await saveCachedChat(`s${i}`, list(5));
    // opening s0 again makes it recent, so s1 is now the oldest
    await loadCachedChat('s0');
    await saveCachedChat('new', list(5)); // writes run in order, so this one lands last

    const ids = await storedIds();
    expect(ids).toHaveLength(MAX_CACHED_CHATS);
    expect(ids[0]).toBe('new');
    expect(ids).toContain('s0');
    expect(ids).not.toContain('s1');
    expect(await AsyncStorage.getItem('chat-cache:s1')).toBeNull();
    expect(peekCachedChat('s1')).toBeNull();
    expect(await fromStorage('s0')).not.toBeNull();
  });

  it('ignores and removes a corrupt entry', async () => {
    await AsyncStorage.setItem('chat-cache:a', '{not json');
    expect(await loadCachedChat('a')).toBeNull();
    await saveCachedChat('other', list(1, 1)); // queued after the cleanup
    expect(await AsyncStorage.getItem('chat-cache:a')).toBeNull();
  });

  it('ignores an old-format entry and one with broken turns', async () => {
    await AsyncStorage.setItem('chat-cache:old', JSON.stringify([turn(1)])); // no version
    await AsyncStorage.setItem('chat-cache:v0', JSON.stringify({ v: 0, turns: [turn(1)], nextBefore: null, hasMore: false }));
    await AsyncStorage.setItem(
      'chat-cache:bad',
      JSON.stringify({ v: 2, turns: [{ ...turn(1), role: 'robot' }], nextBefore: null, hasMore: false }),
    );
    await AsyncStorage.setItem('chat-cache:paging', JSON.stringify({ v: 2, turns: [turn(1)], nextBefore: 'x', hasMore: false }));
    expect(await loadCachedChat('old')).toBeNull();
    expect(await loadCachedChat('v0')).toBeNull();
    expect(await loadCachedChat('bad')).toBeNull();
    expect(await loadCachedChat('paging')).toBeNull();
  });

  it('survives a corrupt index', async () => {
    await AsyncStorage.setItem('chat-cache-index', 'garbage');
    await saveCachedChat('a', list(3));
    expect(await storedIds()).toEqual(['a']);
  });

  it('removes a deleted session from storage, memory and the index', async () => {
    await saveCachedChat('a', list(3));
    await saveCachedChat('b', list(3));
    await removeCachedChat('a');
    expect(peekCachedChat('a')).toBeNull();
    expect(await AsyncStorage.getItem('chat-cache:a')).toBeNull();
    expect(await storedIds()).toEqual(['b']);
    expect(await fromStorage('a')).toBeNull();
  });

  it('a storage failure means no cached chat, never an error', async () => {
    // (the storage mock's methods are jest.fn already; a Once is used up by
    // the call, so nothing needs restoring)
    jest.spyOn(AsyncStorage, 'getItem').mockRejectedValueOnce(new Error('disk'));
    expect(await loadCachedChat('a')).toBeNull();
    jest.spyOn(AsyncStorage, 'setItem').mockRejectedValueOnce(new Error('disk full'));
    await expect(saveCachedChat('a', list(3))).resolves.toBeUndefined();
  });
});

describe('session list', () => {
  it('stores the list and reads it back from storage', async () => {
    await saveCachedSessions([card('a'), card('b')]);
    expect(peekCachedSessions()).toHaveLength(2);
    clearMemoryCache();
    expect(peekCachedSessions()).toBeNull();
    expect((await loadCachedSessions())!.map((c) => c.session_id)).toEqual(['a', 'b']);
    expect(peekCachedSessions()).toHaveLength(2);
  });

  it('ignores a corrupt or old-format list', async () => {
    await AsyncStorage.setItem('sessions-cache', '[[[');
    expect(await loadCachedSessions()).toBeNull();
    await AsyncStorage.setItem('sessions-cache', JSON.stringify({ v: 2, sessions: [{ session_id: 'a' }] }));
    expect(await loadCachedSessions()).toBeNull();
    await AsyncStorage.setItem('sessions-cache', JSON.stringify([card('a')]));
    expect(await loadCachedSessions()).toBeNull();
  });
});

it('a chat saved before compactions had their line is read again from the Mac', async () => {
  await AsyncStorage.setItem('chat-cache:old', JSON.stringify({ v: 1, turns: [turn(1)], nextBefore: null, hasMore: false }));
  await AsyncStorage.setItem('chat-cache:new', JSON.stringify({ v: 2, turns: [turn(1)], nextBefore: null, hasMore: false }));
  expect(await loadCachedChat('old')).toBeNull();
  expect(await loadCachedChat('new')).not.toBeNull();
});
