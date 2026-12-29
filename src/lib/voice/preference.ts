// Conversation-mode preferences. Barge-in keeps the mic open while the
// reply plays, so talking over it cuts the audio and your words become
// the next message. Default OFF since ticket 38: with the phone's speaker
// the mic hears the reply itself (or the room) and cut it off, so talk
// mode often went silent. Tap the bar to interrupt instead.
import AsyncStorage from '@react-native-async-storage/async-storage';

const BARGE_KEY = 'voice-barge-in';

export async function getBargeInEnabled(): Promise<boolean> {
  return (await AsyncStorage.getItem(BARGE_KEY)) === 'true';
}

export async function setBargeInEnabled(enabled: boolean): Promise<void> {
  await AsyncStorage.setItem(BARGE_KEY, String(enabled));
}
