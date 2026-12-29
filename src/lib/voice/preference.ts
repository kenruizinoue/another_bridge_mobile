// Interrupting by voice: the mic listens while Claude works and talks, so
// talking cuts in (1.24.0). On by default: it goes by recognized words, with
// the phone's own voice taken out. The old switch went by loudness and cut
// itself off (ticket 38), so its stored value no longer counts.
import AsyncStorage from '@react-native-async-storage/async-storage';

const KEY = 'voice-interrupt';
const OPENING_KEY = 'voice-interrupt-opening';

export async function getBargeInEnabled(): Promise<boolean> {
  if (await AsyncStorage.getItem(OPENING_KEY)) {
    // The app went down while this mic was opening. Off, so talk mode
    // can't go down every time; Settings turns it on again.
    await AsyncStorage.multiRemove([OPENING_KEY]);
    await setBargeInEnabled(false);
    return false;
  }
  return (await AsyncStorage.getItem(KEY)) !== 'false';
}

export async function setBargeInEnabled(enabled: boolean): Promise<void> {
  await AsyncStorage.setItem(KEY, String(enabled));
}

/** Leaves a mark while the mic opens, for the check above. */
export async function markOpening<T>(open: () => Promise<T>): Promise<T> {
  await AsyncStorage.setItem(OPENING_KEY, 'true');
  try {
    return await open();
  } finally {
    await AsyncStorage.removeItem(OPENING_KEY);
  }
}
