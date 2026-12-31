import type { TalkEvent } from '../../../api/sessions';
import { createTabTalk } from '../tabTalk';

const event = (id: number, upto: number, text = `answer ${id}`): TalkEvent => ({ id, upto, text, reply: '' });
const settle = () => new Promise((r) => setTimeout(r, 0));

function setup() {
  const waiting: ((v: { known: boolean; events: TalkEvent[] }) => void)[] = [];
  const asked: number[] = [];
  const on = { say: jest.fn(), lost: jest.fn() };
  const talk = createTabTalk((after) => {
    asked.push(after);
    return new Promise((r) => waiting.push(r));
  }, on);
  const give = async (...events: TalkEvent[]) => {
    waiting.shift()?.({ known: true, events });
    await settle();
  };
  return { talk, give, waiting, asked, on };
}

it('one message, one answer, then it stops asking', async () => {
  const { talk, give, asked, on } = setup();
  talk.sending();
  talk.sent({ number: 3, after: 7 });
  await give();
  await give(event(8, 3));
  expect(asked.slice(0, 2)).toEqual([7, 7]);
  expect(on.say).toHaveBeenCalled();
  expect(talk.next()).toEqual({ text: 'answer 8', reply: '', last: true });
  expect(talk.active()).toBe(false);
  expect(talk.next()).toBeNull();
});

it('an answer to the first message is not the last while one more waits', async () => {
  const { talk, give } = setup();
  talk.sent({ number: 1, after: 0 });
  talk.sending(); // he adds one; its answer count isn't known yet
  await give(event(1, 1));
  expect(talk.next()).toBeNull();
  talk.sent({ number: 2, after: 0 });
  expect(talk.next()).toMatchObject({ text: 'answer 1', last: false });
  await give(event(1, 1), event(2, 2)); // a repeat is ignored
  expect(talk.next()).toMatchObject({ text: 'answer 2', last: true });
});

it('one answer for both messages ends it', async () => {
  const { talk, give } = setup();
  talk.sent({ number: 1, after: 0 });
  talk.sending();
  talk.sent({ number: 2, after: 0 });
  await give(event(1, 2));
  expect(talk.next()).toMatchObject({ last: true });
});

it('an added message that failed leaves the first one waiting', async () => {
  const { talk, give } = setup();
  talk.sent({ number: 1, after: 0 });
  talk.sending();
  talk.failed();
  await give(event(1, 1));
  expect(talk.next()).toMatchObject({ last: true });
});

it('a restarted bridge is reported', async () => {
  const { talk, waiting, on } = setup();
  talk.sent({ number: 1, after: 0 });
  waiting.shift()?.({ known: false, events: [] });
  await settle();
  expect(on.lost).toHaveBeenCalled();
  expect(talk.active()).toBe(false);
});

it('an answer that came while he talked is said before the next one', async () => {
  // December 30, 2026: it was thrown away, and he heard nothing.
  const { talk, give } = setup();
  talk.sent({ number: 1, after: 0 });
  expect(talk.unheard()).toBe(false);
  await give(event(1, 1));
  expect(talk.unheard()).toBe(true);
  talk.sending();
  talk.sent({ number: 2, after: 1 });
  expect(talk.next()).toMatchObject({ text: 'answer 1', last: false });
  await give(event(2, 2));
  expect(talk.next()).toMatchObject({ text: 'answer 2', last: true });
});
