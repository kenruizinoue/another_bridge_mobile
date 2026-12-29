import { clock, fullScreenRotation, nextRotation, turnedInsets, turnedSize, type Rotation } from '../rotation';

const phone = { width: 390, height: 844 };

it('four turns come back to the start', () => {
  let r: Rotation = 0;
  const seen = [0, 1, 2, 3].map(() => (r = nextRotation(r)));
  expect(seen).toEqual([90, 180, 270, 0]);
});

it('opens a wide video sideways on a tall screen only', () => {
  expect(fullScreenRotation({ width: 1920, height: 1080 }, phone)).toBe(90);
  expect(fullScreenRotation({ width: 1080, height: 1920 }, phone)).toBe(0);
  expect(fullScreenRotation({ width: 1000, height: 1000 }, phone)).toBe(0);
  expect(fullScreenRotation({ width: 1920, height: 1080 }, { width: 1024, height: 768 })).toBe(0);
  expect(fullScreenRotation(null, phone)).toBe(0);
});

it('swaps the sides when sideways', () => {
  expect(turnedSize(phone, 90)).toEqual({ width: 844, height: 390 });
  expect(turnedSize(phone, 180)).toEqual(phone);
});

it('keeps the notch and home bar clear at every turn', () => {
  const insets = { top: 47, right: 1, bottom: 34, left: 2 };
  expect(turnedInsets(insets, 0)).toEqual(insets);
  expect(turnedInsets(insets, 90)).toEqual({ top: 1, right: 34, bottom: 2, left: 47 });
  expect(turnedInsets(insets, 180)).toEqual({ top: 34, right: 2, bottom: 47, left: 1 });
  expect(turnedInsets(insets, 270)).toEqual({ top: 2, right: 47, bottom: 1, left: 34 });
});

it('writes times', () => {
  expect([0, 75, 3675, NaN, -1].map(clock)).toEqual(['0:00', '1:15', '1:01:15', '0:00', '0:00']);
});
