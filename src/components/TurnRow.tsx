import { memo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { Turn } from '../api/types';
import { colors, font, mono, neon, space, textGlowOf } from '../theme';
import Markdown from './Markdown';
import ToolLines from './ToolLines';
import { stripVoiceSuffix } from '../lib/voice/speechReply';

// One conversation turn. Claude's replies are markdown (rendered); the
// user's turns are shown literally (what they typed, verbatim). Tool
// steps render as detail lines instead of a bare count. Memoized
// (1.13.0): a turn never changes once written and the chat keeps its
// object across fetches, so a row draws once, not on every streamed
// chunk or poll.
function TurnRow({
  turn,
  onPathPress,
}: {
  turn: Turn;
  onPathPress?: (path: string) => void; // a file path in a reply was tapped
}) {
  if (turn.role === 'tool') {
    return (
      <View style={styles.turn}>
        {turn.tools.length ? (
          <ToolLines tools={turn.tools} />
        ) : (
          <Text style={styles.toolFallback}>⚙ tool step</Text>
        )}
      </View>
    );
  }

  const isUser = turn.role === 'user';
  return (
    <View style={styles.turn}>
      <Text style={[styles.role, isUser ? styles.roleUser : styles.roleAssistant]}>
        {isUser ? '❯ you' : '● claude'}
      </Text>

      {isUser ? (
        <Text style={styles.userText} selectable>
          {stripVoiceSuffix(turn.text ?? '')}
        </Text>
      ) : (
        <Markdown content={turn.text ?? ''} onPathPress={onPathPress} />
      )}

      {turn.tools.length ? (
        <View style={styles.inlineTools}>
          <ToolLines tools={turn.tools} />
        </View>
      ) : null}
    </View>
  );
}

export default memo(TurnRow);

const styles = StyleSheet.create({
  turn: { marginBottom: space.lg + 2 },
  role: { fontSize: font.small, fontFamily: mono, marginBottom: space.xs },
  roleUser: { ...textGlowOf(colors.user), color: colors.user },
  roleAssistant: { ...neon.text, color: colors.accent },
  userText: { color: colors.textBody, fontSize: font.body, lineHeight: 20, fontFamily: mono },
  inlineTools: { marginTop: space.sm },
  toolFallback: { color: colors.tool, fontSize: font.small, fontFamily: mono, fontStyle: 'italic' },
});
