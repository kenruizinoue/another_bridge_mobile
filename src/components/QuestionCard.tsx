import { Ionicons } from '@expo/vector-icons';
import { useEffect, useState } from 'react';
import { Keyboard, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import type { TabOption, TabQuestion } from '../api/sessions';
import { NeonSpinner } from './Neon';
import { colors, font, mono, neon, space } from '../theme';

// What Claude asks in the Mac tab, with its choices as buttons (ticket 42):
// a folder to trust, a permission such as an rm, or a question of its own.
// `onAnswer` resolves to an error to show, or null.
export default function QuestionCard({
  question,
  onAnswer,
  auto = false,
}: {
  question: TabQuestion;
  onAnswer: (choice: number, text?: string, instead?: string) => Promise<string | null>;
  auto?: boolean;
}) {
  const [sending, setSending] = useState<number | null>(null);
  const [words, setWords] = useState('');
  const [error, setError] = useState<string | null>(null);

  // Another question (or a ticked box): start clean.
  useEffect(() => {
    Keyboard.dismiss(); // with it up, the choices don't fit
    setSending(null);
    setWords('');
    setError(null);
  }, [question.id]);

  const pick = async (choice: number, text?: string, instead?: string) => {
    if (sending !== null) return;
    setSending(choice);
    setError(null);
    setError(await onAnswer(choice, text, instead));
    setSending(null);
  };

  const readable = question.options.length > 0;
  // Ken's own words are always possible: in Claude's own field when the
  // question has one, else as a No followed by a message with what to do.
  const typed = question.options.findIndex((o) => o.typed);
  const no = question.kind === 'trust' ? -1 : question.options.findIndex((o) => /^no\b/i.test(o.label));
  const field = typed >= 0 ? typed : no;
  const sendWords = () => {
    const own = words.trim();
    if (typed >= 0) void pick(typed, own);
    else void pick(no, undefined, own);
  };
  return (
    <View style={styles.card} testID="question-card">
      <Text style={styles.heading}>
        {question.kind === 'trust' ? 'The Mac tab asks' : 'Claude asks in the Mac tab'}
      </Text>
      <ScrollView style={styles.asked} nestedScrollEnabled>
        <Text style={styles.text} selectable testID="question-text">
          {question.text}
        </Text>
      </ScrollView>
      {question.cut ? (
        <Text style={styles.warning}>The beginning doesn’t fit in the Mac tab, so it isn’t shown here.</Text>
      ) : null}
      {readable ? (
        question.options.map((option, i) =>
          i === typed ? null : (
            <Choice
              key={i}
              index={i}
              option={option}
              busy={sending === i}
              disabled={sending !== null}
              onPress={() => void pick(i)}
            />
          ),
        )
      ) : (
        <Text style={styles.warning}>This one can’t be answered from here. Answer it at the Mac.</Text>
      )}
      {field >= 0 ? (
        <View style={styles.writeRow}>
          <TextInput
            keyboardAppearance="dark"
            testID="question-input"
            style={styles.input}
            value={words}
            onChangeText={setWords}
            placeholder={typed >= 0 ? 'Or write your own answer' : 'Or say no and tell Claude what to do instead'}
            placeholderTextColor={colors.textFaint}
            multiline
          />
          <Pressable
            testID="question-send"
            accessibilityRole="button"
            accessibilityLabel="Send your answer"
            disabled={!words.trim() || sending !== null}
            onPress={sendWords}
            style={[styles.send, (!words.trim() || sending !== null) && styles.off]}
          >
            <Ionicons name="arrow-up" size={18} color={colors.bg} />
          </Pressable>
        </View>
      ) : null}
      {auto ? <Text style={styles.warning}>Automatic mode answers in a few seconds unless you do.</Text> : null}
      {error ? (
        <Text style={styles.error} testID="question-error">
          {error}
        </Text>
      ) : null}
    </View>
  );
}

function Choice({
  index,
  option,
  busy,
  disabled,
  onPress,
}: {
  index: number;
  option: TabOption;
  busy: boolean;
  disabled: boolean;
  onPress: () => void;
}) {
  const box = option.checked !== null;
  return (
    <Pressable
      testID={`question-option-${index}`}
      accessibilityRole={box ? 'checkbox' : 'button'}
      accessibilityState={box ? { checked: !!option.checked, disabled } : { disabled }}
      accessibilityLabel={option.detail ? `${option.label}, ${option.detail}` : option.label}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.option, pressed && neon.edge, (pressed || (disabled && !busy)) && styles.off]}
    >
      {box ? (
        <Ionicons name={option.checked ? 'checkbox' : 'square-outline'} size={18} color={colors.accent} />
      ) : null}
      <View style={styles.words}>
        <Text style={styles.label}>{option.label}</Text>
        {option.detail ? <Text style={styles.detail}>{option.detail}</Text> : null}
      </View>
      {busy ? <NeonSpinner size="small" color={colors.accent} /> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: space.sm,
    padding: space.md,
    backgroundColor: colors.inputBg,
    borderTopWidth: 1,
    borderTopColor: colors.accent,
    ...neon.lit,
  },
  heading: { ...neon.text, color: colors.accent, fontSize: font.small, fontFamily: mono },
  asked: {
    maxHeight: 150,
    flexGrow: 0,
    padding: space.sm,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.bg,
  },
  text: { color: colors.textBody, fontSize: font.small, lineHeight: 17, fontFamily: mono, paddingBottom: space.sm },
  warning: { color: colors.textDim, fontSize: font.small },
  error: { color: colors.error, fontSize: font.small },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    minHeight: 44,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.accentLine,
    backgroundColor: colors.accentFill,
  },
  off: { opacity: 0.45 },
  words: { flex: 1, gap: 2 },
  label: { color: colors.textPrimary, fontSize: font.body },
  detail: { color: colors.textDim, fontSize: font.small },
  writeRow: { flexDirection: 'row', alignItems: 'flex-end', gap: space.sm },
  input: {
    flex: 1,
    minHeight: 44,
    maxHeight: 110,
    paddingHorizontal: space.md,
    paddingVertical: space.md,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    color: colors.textPrimary,
    fontSize: font.body,
  },
  send: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.accent,
    ...neon.lit,
  },
});
