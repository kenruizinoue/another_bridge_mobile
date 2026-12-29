import { createContext, memo, useContext } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { ToolRef } from '../api/types';
import { colors, font, mono, neon, space } from '../theme';
import Markdown from './Markdown';
import ToolLines from './ToolLines';

// The live reply as it streams in, rendered as markdown from the first
// token (1.14.1; before, raw `**` and table pipes showed until the turn
// ended), with a cursor under it while tokens arrive. Once `done` fires,
// the screen replaces it with the saved turn. Tool steps appear as
// they're surfaced.
function StreamingTurn({ text, tools }: { text: string; tools: ToolRef[] }) {
  return (
    <View style={styles.turn}>
      <Text style={styles.role}>● claude</Text>
      <Markdown content={text} live />
      <Text style={styles.cursor}>▋</Text>
      {tools.length ? (
        <View style={styles.tools}>
          <ToolLines tools={tools} />
        </View>
      ) : null}
    </View>
  );
}

export default memo(StreamingTurn);

// The live reply for the chat list's header (1.13.0). The header reads it
// from context instead of props, so the FlatList's own props stay the
// same while text streams in: a chunk redraws this one row, never the
// list or its turns.
export type LiveReply = { active: boolean; text: string; tools: ToolRef[] };

export const LiveReplyContext = createContext<LiveReply>({ active: false, text: '', tools: [] });

export function LiveReplyHeader() {
  const reply = useContext(LiveReplyContext);
  return reply.active ? <StreamingTurn text={reply.text} tools={reply.tools} /> : null;
}

const styles = StyleSheet.create({
  turn: { marginBottom: space.lg + 2 },
  role: { ...neon.text, color: colors.accent, fontSize: font.small, fontFamily: mono, marginBottom: space.xs },
  cursor: { ...neon.text, color: colors.accent, fontSize: font.body, lineHeight: 20, fontFamily: mono },
  tools: { marginTop: space.sm },
});
