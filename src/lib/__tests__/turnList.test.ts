import type { MessagesPage, Turn } from '../../api/types';
import {
  appendOlder,
  EMPTY_LIST,
  mergeLatest,
  newestIndex,
  newestPage,
  OPTIMISTIC_INDEX,
  withoutOptimistic,
  type TurnList,
} from '../turnList';

const turn = (index: number, text = `turn ${index}`): Turn => ({
  index,
  uuid: `u${index}`,
  role: index % 2 ? 'assistant' : 'user',
  text,
  tool_calls: 0,
  tools: [],
  timestamp: null,
});

// Newest-first turns from `newest` down to `oldest`.
const range = (newest: number, oldest: number) =>
  Array.from({ length: newest - oldest + 1 }, (_, i) => turn(newest - i));

// A page as the bridge sends it: index = position, so the cursor is the
// oldest index and older turns exist while it is above 0.
const page = (messages: Turn[], after?: number): MessagesPage => {
  const oldest = messages.length ? messages[messages.length - 1].index : 0;
  return {
    messages,
    total: messages.length ? messages[0].index + 1 : 0,
    has_more: oldest > 0,
    next_before: oldest > 0 ? oldest : null,
    ...(after !== undefined && { after }),
  };
};

const listOf = (turns: Turn[]): TurnList => {
  const oldest = turns[turns.length - 1].index;
  return { turns, nextBefore: oldest > 0 ? oldest : null, hasMore: oldest > 0 };
};

const optimistic: Turn = { ...turn(0), index: OPTIMISTIC_INDEX, uuid: 'optimistic' };

describe('mergeLatest', () => {
  it('fills an empty list from the page, paging included', () => {
    const p = page(range(59, 10));
    expect(mergeLatest(EMPTY_LIST, p)).toEqual({ turns: p.messages, nextBefore: 10, hasMore: true });
  });

  it('returns the same list when a full page brings nothing new (old bridge poll)', () => {
    const prev = listOf(range(59, 10));
    // the bridge sends fresh copies of the same turns
    expect(mergeLatest(prev, page(range(59, 10)))).toBe(prev);
  });

  it('returns the same list when an `after` page is empty', () => {
    const prev = listOf(range(59, 10));
    expect(mergeLatest(prev, page([], 59))).toBe(prev);
  });

  it('adds contiguous new turns and keeps the objects already on screen', () => {
    const prev = listOf(range(59, 10));
    const next = mergeLatest(prev, page(range(61, 60), 59));

    expect(next.turns.map((t) => t.index)).toEqual(range(61, 10).map((t) => t.index));
    // every turn that was on screen is the very same object
    prev.turns.forEach((t, i) => expect(next.turns[i + 2]).toBe(t));
    // the oldest turn is unchanged, so the cursor is too
    expect(next.nextBefore).toBe(10);
    expect(next.hasMore).toBe(true);
  });

  it('keeps older pages loaded with loadOlder when new turns arrive', () => {
    const prev: TurnList = { turns: range(59, 0), nextBefore: null, hasMore: false };
    const next = mergeLatest(prev, page(range(60, 60), 59));
    expect(next.turns).toHaveLength(61);
    expect(next.hasMore).toBe(false);
    expect(next.nextBefore).toBeNull();
  });

  it('replaces the list when the new turns leave a hole (more than a page arrived)', () => {
    const prev: TurnList = { turns: range(59, 0), nextBefore: null, hasMore: false };
    const fresh = range(149, 100);
    const next = mergeLatest(prev, page(fresh, 59));
    expect(next.turns.map((t) => t.index)).toEqual(fresh.map((t) => t.index));
    // paging resets from the page, like a fresh open
    expect(next.nextBefore).toBe(100);
    expect(next.hasMore).toBe(true);
  });

  it('merges a full latest page from an older bridge by index', () => {
    const prev = listOf(range(59, 10));
    const p = page(range(61, 12)); // no `after` echo
    const next = mergeLatest(prev, p);

    expect(next.turns.map((t) => t.index)).toEqual(range(61, 10).map((t) => t.index));
    expect(next.turns[2]).toBe(prev.turns[0]); // turn 59 kept its object
    expect(next.turns[next.turns.length - 1]).toBe(prev.turns[prev.turns.length - 1]);
    // the screen still reaches turn 10, so loadOlder continues from there
    // (the page's own cursor, 12, would show 10 and 11 twice)
    expect(next.nextBefore).toBe(10);
  });

  it('replaces the list when an older bridge page leaves a hole', () => {
    const prev = listOf(range(59, 10));
    const next = mergeLatest(prev, page(range(200, 151)));
    expect(next.turns[next.turns.length - 1].index).toBe(151);
    expect(next.nextBefore).toBe(151);
  });

  it('takes the page cursor when a full page reaches further back than the screen', () => {
    const prev = listOf(range(59, 58));
    const next = mergeLatest(prev, page(range(60, 11)));
    expect(next.turns).toHaveLength(50);
    expect(next.turns[1]).toBe(prev.turns[0]);
    expect(next.nextBefore).toBe(11);
  });

  it('replaces a turn whose content differs at the same index', () => {
    const prev = listOf(range(59, 10));
    const rewritten = range(59, 10);
    rewritten[0] = turn(59, 'a different reply');
    const next = mergeLatest(prev, page(rewritten));
    expect(next.turns[0].text).toBe('a different reply');
    expect(next.turns[1]).toBe(prev.turns[1]);
  });

  it('drops the optimistic row on any successful fetch', () => {
    const prev: TurnList = { ...listOf(range(59, 10)), turns: [optimistic, ...range(59, 10)] };
    expect(mergeLatest(prev, page([], 59)).turns.some((t) => t.index === OPTIMISTIC_INDEX)).toBe(false);
    const next = mergeLatest(prev, page(range(61, 60), 59));
    expect(next.turns[0].index).toBe(61);
    expect(next.turns.some((t) => t.index === OPTIMISTIC_INDEX)).toBe(false);
  });

  it('keeps newer turns already on screen when a stale page lands late', () => {
    const prev = listOf(range(62, 10));
    const next = mergeLatest(prev, page(range(60, 60), 59));
    expect(next).toBe(prev);
  });
});

describe('appendOlder', () => {
  it('appends an older page and takes its paging', () => {
    const prev = listOf(range(59, 10));
    const next = appendOlder(prev, page(range(9, 0)));
    expect(next.turns.map((t) => t.index)).toEqual(range(59, 0).map((t) => t.index));
    expect(next.hasMore).toBe(false);
    expect(next.nextBefore).toBeNull();
  });

  it('never shows a turn twice when the page overlaps the list', () => {
    const prev = listOf(range(59, 10));
    const next = appendOlder(prev, page(range(14, 0)));
    expect(new Set(next.turns.map((t) => t.index)).size).toBe(next.turns.length);
    expect(next.turns).toHaveLength(60);
  });
});

describe('helpers', () => {
  it('newestIndex ignores the optimistic row', () => {
    expect(newestIndex([optimistic, turn(7), turn(6)])).toBe(7);
    expect(newestIndex([optimistic])).toBeNull();
    expect(newestIndex([])).toBeNull();
  });

  it('withoutOptimistic keeps the same list when there is no optimistic row', () => {
    const list = listOf(range(3, 0));
    expect(withoutOptimistic(list)).toBe(list);
    expect(withoutOptimistic({ ...list, turns: [optimistic, ...list.turns] }).turns).toEqual(list.turns);
  });

  it('newestPage keeps the newest 50 written turns with their paging', () => {
    const long: TurnList = { turns: [optimistic, ...range(119, 0)], nextBefore: null, hasMore: false };
    const kept = newestPage(long);
    expect(kept.turns).toHaveLength(50);
    expect(kept.turns[0].index).toBe(119);
    expect(kept.nextBefore).toBe(70);
    expect(kept.hasMore).toBe(true);

    const short = listOf(range(9, 0));
    expect(newestPage(short)).toBe(short);
  });
});
