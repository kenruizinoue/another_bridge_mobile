import { renderHook } from '@testing-library/react-native';
import { act } from 'react';
import { FIRST_WORD_MS, NEXT_WORD_MS } from '../../lib/voice/stillWorking';
import useStillWorking from '../useStillWorking';

jest.useFakeTimers();
const tick = (ms: number) => act(async () => void (await jest.advanceTimersByTimeAsync(ms)));

type Props = { waiting: boolean; caption: string | null; quiet: boolean };
const setup = async (first: Partial<Props> = {}) => {
  const announce = jest.fn();
  const base = { waiting: true, caption: null, quiet: false, ...first };
  const hook = await renderHook((p: Props) => useStillWorking({ ...p, announce }), { initialProps: base });
  const set = async (p: Partial<Props>) => void (await hook.rerender({ ...base, ...p }));
  return { announce, set };
};

it('speaks up when Claude says nothing, and again later', async () => {
  const { announce, set } = await setup();
  await tick(FIRST_WORD_MS - 100);
  expect(announce).not.toHaveBeenCalled();
  await tick(200);
  expect(announce.mock.calls).toEqual([["I'm on it."]]);
  await set({ caption: "I'm on it." });
  await tick(1500);
  await set({ caption: null });
  await tick(NEXT_WORD_MS + 100);
  expect(announce).toHaveBeenLastCalledWith('Still on it, one minute so far.');
});

it("Claude's own update counts as heard", async () => {
  const { announce, set } = await setup();
  await tick(5000);
  await set({ caption: 'I am checking the trace.' });
  await set({ caption: null });
  await tick(FIRST_WORD_MS + 1000);
  expect(announce).not.toHaveBeenCalled();
});

it('says nothing while it is not waiting, or when the reason was told', async () => {
  const { announce, set } = await setup({ quiet: true });
  await tick(FIRST_WORD_MS * 2);
  await set({ waiting: false });
  await tick(FIRST_WORD_MS * 2);
  expect(announce).not.toHaveBeenCalled();
});
