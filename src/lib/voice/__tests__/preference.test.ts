import AsyncStorage from '@react-native-async-storage/async-storage';
import { getBargeInEnabled, markOpening, setBargeInEnabled } from '../preference';

beforeEach(() => AsyncStorage.clear());

it('is on until it is turned off', async () => {
  expect(await getBargeInEnabled()).toBe(true);
  await setBargeInEnabled(false);
  expect(await getBargeInEnabled()).toBe(false);
});

it('goes off after the app went down while the mic opened', async () => {
  await expect(markOpening(async () => Promise.reject(new Error('no')))).rejects.toThrow('no');
  expect(await getBargeInEnabled()).toBe(true); // a plain failure is fine
  void markOpening(() => new Promise(() => {}));
  await new Promise((r) => setTimeout(r, 0));
  expect(await getBargeInEnabled()).toBe(false);
  await setBargeInEnabled(true);
  expect(await getBargeInEnabled()).toBe(true);
});
