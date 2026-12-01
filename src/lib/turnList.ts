// Pure rules for the chat's turn list (1.13.0). The list is newest-first:
// the inverted FlatList shows the first item at the bottom. A turn's
// `index` is its position from the start of the session, and a written
// turn never changes (the transcript only grows), so a fetch merges by
// index: a turn already on screen keeps its object, so its row does not
// redraw, new turns are added, and a fetch that brings nothing new
// returns the very same list, so the hook skips setState entirely.
import type { MessagesPage, Turn } from '../api/types';

// Turns per page, the bridge's default. The local cache keeps this many.
export const PAGE_SIZE = 50;

// The "you" row a live send shows before the transcript has the message.
export const OPTIMISTIC_INDEX = -1;

export type TurnList = {
  turns: Turn[]; // newest-first
  nextBefore: number | null; // cursor for the next older page
  hasMore: boolean; // older turns exist on the Mac
};

export const EMPTY_LIST: TurnList = { turns: [], nextBefore: null, hasMore: false };

const written = (t: Turn) => t.index >= 0;

// The list without the optimistic row (a send that was queued instead,
// or failed), or the same list when it has none.
export function withoutOptimistic(list: TurnList): TurnList {
  return list.turns.some((t) => !written(t)) ? { ...list, turns: list.turns.filter(written) } : list;
}

// The newest written turn on screen (the optimistic row doesn't count),
// or null when there is none. Catch-up asks the bridge for turns after it.
export function newestIndex(turns: Turn[]): number | null {
  let newest: number | null = null;
  for (const t of turns) if (written(t) && (newest === null || t.index > newest)) newest = t.index;
  return newest;
}

function oldestIndex(turns: Turn[]): number | null {
  let oldest: number | null = null;
  for (const t of turns) if (written(t) && (oldest === null || t.index < oldest)) oldest = t.index;
  return oldest;
}

// The same written turn. Indexes are stable, but a transcript the Mac
// rewrote from scratch would reuse them, so the content is checked too
// (cheap fields only; `tool_calls` is the length of `tools`).
function sameTurn(a: Turn, b: Turn): boolean {
  return (
    a.uuid === b.uuid &&
    a.role === b.role &&
    a.text === b.text &&
    a.tool_calls === b.tool_calls &&
    a.timestamp === b.timestamp
  );
}

const newestFirst = (turns: Turn[]) => [...turns].sort((a, b) => b.index - a.index);

const pagingOf = (page: MessagesPage): Pick<TurnList, 'nextBefore' | 'hasMore'> => ({
  nextBefore: page.next_before,
  hasMore: page.has_more,
});

// Merge a fetched latest page into the list: a full page (first load, or
// an older bridge that ignores `after`), or with `after` only the turns
// newer than the screen.
//
// - Nothing new: the same list comes back (only a leftover optimistic row
//   goes, as before 1.13.0: any successful fetch drops it).
// - New turns that follow the screen (or overlap it): merged by index,
//   keeping the objects already on screen and any older pages loaded with
//   loadOlder. The paging cursor stays, since the oldest turn is the same.
// - A hole between the screen and the new turns (more arrived than one
//   page holds): the page replaces the list, like a fresh open, and its
//   paging resets from the page.
export function mergeLatest(prev: TurnList, page: MessagesPage): TurnList {
  const kept = prev.turns.filter(written);
  const droppedOptimistic = kept.length !== prev.turns.length;
  const incoming = page.messages.filter(written);
  if (!incoming.length) return droppedOptimistic ? { ...prev, turns: kept } : prev;

  const oldestNew = oldestIndex(incoming)!;
  const newestKept = newestIndex(kept);
  if (newestKept === null || oldestNew > newestKept + 1) {
    return { turns: newestFirst(incoming), ...pagingOf(page) };
  }

  const byIndex = new Map(kept.map((t) => [t.index, t]));
  let changed = droppedOptimistic;
  for (const t of incoming) {
    const onScreen = byIndex.get(t.index);
    if (onScreen && sameTurn(onScreen, t)) continue;
    byIndex.set(t.index, t);
    changed = true;
  }
  if (!changed) return prev;

  const turns = newestFirst([...byIndex.values()]);
  // The page reached further back than the screen did (a full page over a
  // short list): its cursor is the right one now.
  const paging = oldestNew < oldestIndex(kept)! ? pagingOf(page) : { nextBefore: prev.nextBefore, hasMore: prev.hasMore };
  return { turns, ...paging };
}

// Append an older page (loadOlder). Turns already on screen are skipped,
// so a page that overlaps the list never shows a turn twice. Paging comes
// from the page, as before 1.13.0.
export function appendOlder(prev: TurnList, page: MessagesPage): TurnList {
  const oldest = oldestIndex(prev.turns);
  const older = page.messages.filter((t) => written(t) && (oldest === null || t.index < oldest));
  return { turns: [...prev.turns, ...newestFirst(older)], ...pagingOf(page) };
}

// The newest page of written turns, for the local cache, with the paging
// the bridge would send for it (index = position from the start, so the
// oldest kept turn is the cursor and older turns exist while it is above 0).
export function newestPage(list: TurnList, size = PAGE_SIZE): TurnList {
  const turns = list.turns.filter(written).slice(0, size);
  if (turns.length === list.turns.length) return list;
  const oldest = oldestIndex(turns);
  return oldest === null
    ? EMPTY_LIST
    : { turns, nextBefore: oldest > 0 ? oldest : null, hasMore: oldest > 0 };
}
