import AsyncStorage from '@react-native-async-storage/async-storage';
import { effectiveMode, loadChatMode, NO_CHOICE, saveChatMode } from '../chatMode';

beforeEach(async () => {
  await AsyncStorage.clear();
});

it('keeps the choice per chat, connectors off until turned on', async () => {
  expect(await loadChatMode('a')).toEqual({ mode: null, connectors: false });
  await saveChatMode('a', { mode: 'synced', connectors: true });
  expect(await loadChatMode('a')).toEqual({ mode: 'synced', connectors: true });
  expect(await loadChatMode('b')).toEqual(NO_CHOICE);
});

it('ignores a broken saved value', async () => {
  await AsyncStorage.setItem('chatmode:a', '{"mode":"other"');
  expect(await loadChatMode('a')).toEqual(NO_CHOICE);
  await AsyncStorage.setItem('chatmode:a', '{"mode":"other"}');
  expect(await loadChatMode('a')).toEqual(NO_CHOICE);
});

it('defaults to Synced only with an open tab; a pick wins; an old bridge is Phone', () => {
  expect(effectiveMode(NO_CHOICE, true, true)).toBe('synced');
  expect(effectiveMode(NO_CHOICE, true, false)).toBe('phone');
  expect(effectiveMode({ mode: 'phone', connectors: false }, true, true)).toBe('phone');
  expect(effectiveMode({ mode: 'synced', connectors: false }, true, false)).toBe('synced');
  expect(effectiveMode({ mode: 'synced', connectors: false }, false, true)).toBe('phone');
});
