// Talk mode in Synced (1.23.0): asks the bridge what to say next and hands
// it over once each, in order. The bridge sends the spoken part while Claude
// still writes the rest. Pure but for the fetch it is given.
import type { TalkEvent, TalkStart } from '../../api/sessions';

export type SayNext = {
  text: string;
  /** The reply, when Claude wrote no spoken part. */
  reply: string;
  /** Nothing else Ken said waits for an answer. */
  last: boolean;
};

const RETRY_MS = 1500;

export function createTabTalk(
  fetchEvents: (after: number) => Promise<{ known: boolean; events: TalkEvent[] }>,
  on: { say: () => void; lost: () => void },
) {
  let run = 0; // the loop in charge; an older one stops
  let active = false;
  let after = 0;
  let target = Infinity; // the number of Ken's newest message
  let before = Infinity; // the target until the message being sent
  let ready: TalkEvent[] = [];

  const loop = async (mine: number) => {
    while (active && mine === run) {
      try {
        const got = await fetchEvents(after);
        if (!active || mine !== run) return;
        if (!got.known) {
          active = false;
          on.lost(); // the bridge restarted: look in the transcript instead
          return;
        }
        for (const e of got.events) {
          if (e.id <= after) continue;
          after = e.id;
          ready.push(e);
        }
        if (got.events.length) on.say();
      } catch {
        await new Promise((r) => setTimeout(r, RETRY_MS));
      }
    }
  };

  return {
    active: () => active,
    /** The whole answer is here, but he hasn't heard it: he was talking. */
    unheard: () => active && ready.some((e) => e.upto >= target),
    /** A message is being sent: its number isn't known yet. */
    sending(): void {
      before = active ? target : Infinity;
      target = Infinity;
    },
    /** It didn't go out: only the ones before it wait. */
    failed(): void {
      target = before;
      on.say();
    },
    /** It went into the tab. */
    sent(start: TalkStart): void {
      target = start.number;
      if (active) {
        on.say(); // an answer may have come meanwhile
        return;
      }
      active = true;
      after = start.after;
      ready = [];
      run += 1;
      void loop(run);
    },
    /** The next thing to say, or null. Call when the voice is free. */
    next(): SayNext | null {
      if (target === Infinity) return null;
      const e = ready.shift();
      if (!e) return null;
      const last = e.upto >= target;
      if (last) {
        active = false;
        run += 1;
        ready = [];
      }
      return { text: e.text, reply: e.reply, last };
    },
    stop(): void {
      active = false;
      run += 1;
      ready = [];
      target = Infinity;
    },
  };
}
