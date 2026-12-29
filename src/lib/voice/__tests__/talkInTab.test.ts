import type { Turn } from '../../../api/types';
import { replyInTab, spokenHold, spokenQuestion } from '../talkInTab';

const turn = (index: number, role: 'user' | 'assistant', text: string): Turn => ({
  index, role, text, uuid: String(index), tool_calls: 0, tools: [], timestamp: null,
});
const old = [turn(3, 'assistant', 'SPEECH: old reply'), turn(2, 'user', 'run it 🎤')];
const said = { text: 'run it', after: 3 };

it('never says the reply before, also when the same words are said again', () => {
  expect(replyInTab(old, said, false)).toBeNull();
  expect(replyInTab([turn(4, 'user', 'run it 🎤'), ...old], said, false)).toBeNull();
});

it('says the spoken part as soon as it is there', () => {
  const turns = [turn(5, 'assistant', 'SPEECH: It ran.\n\nDetails'), turn(4, 'user', 'run it 🎤'), ...old];
  expect(replyInTab(turns, said, true)).toBe('It ran.');
});

it('without a spoken part it waits for the end, then says the first sentences', () => {
  const turns = [turn(5, 'assistant', 'I am looking at it.'), turn(4, 'user', 'run  it 🎤'), ...old];
  expect(replyInTab(turns, said, true)).toBeNull();
  expect(replyInTab(turns, said, false)).toMatch(/^I am looking at it\./);
});

it('says what the tab asks, and why a message waits', () => {
  const q = { id: 'a', cut: false, options: [], kind: 'question' as const };
  expect(spokenQuestion({ ...q, text: 'Ask Color\nWhich color?' })).toBe('Claude asks: Which color? Answer on the screen.');
  expect(spokenQuestion({ ...q, text: 'Bash command\nrm -rf x\nDo you want to proceed?' })).toMatch(/permission/);
  expect(spokenQuestion({ ...q, kind: 'trust', text: 'Trust this folder?' })).toMatch(/trust/);
  expect(spokenHold('compacting')).toMatch(/compacting our conversation/);
  expect(spokenHold('draft')).toMatch(/unsent text/);
  expect(spokenHold('tab_busy')).toMatch(/queued/);
});
