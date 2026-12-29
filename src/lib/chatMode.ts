import AsyncStorage from '@react-native-async-storage/async-storage';

// How a chat's messages reach Claude (ticket 41), kept per chat.
// `phone`: a separate run on the Mac, streamed word by word.
// `synced`: typed into the chat's own iTerm tab, replies in blocks.
export type ChatMode = 'phone' | 'synced';

export type ChatModeChoice = {
  mode: ChatMode | null; // null = not picked: Synced when a tab is open
  connectors: boolean; // Phone mode only
};

export const NO_CHOICE: ChatModeChoice = { mode: null, connectors: false };
const PREFIX = 'chatmode:';

export async function loadChatMode(sessionId: string): Promise<ChatModeChoice> {
  try {
    const saved = JSON.parse((await AsyncStorage.getItem(PREFIX + sessionId)) ?? 'null');
    return {
      mode: saved?.mode === 'phone' || saved?.mode === 'synced' ? saved.mode : null,
      connectors: saved?.connectors === true,
    };
  } catch {
    return NO_CHOICE;
  }
}

export async function saveChatMode(sessionId: string, choice: ChatModeChoice): Promise<void> {
  try {
    await AsyncStorage.setItem(PREFIX + sessionId, JSON.stringify(choice));
  } catch {
    // Storage failing must never block sending.
  }
}

// The mode in use. `supported` = the bridge knows Synced (ticket 40 there).
export function effectiveMode(choice: ChatModeChoice, supported: boolean, tabOpen: boolean): ChatMode {
  if (!supported) return 'phone';
  return choice.mode ?? (tabOpen ? 'synced' : 'phone');
}
