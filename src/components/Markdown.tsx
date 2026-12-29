import { Ionicons } from '@expo/vector-icons';
import { memo, useMemo } from 'react';
import { Linking, ScrollView, StyleSheet, Text, View } from 'react-native';
import { splitPaths } from '../lib/filePaths';
import {
  columnChars,
  parseInline,
  parseMarkdown,
  parseMarkdownCached,
  type Align,
  type Block,
  type InlineToken,
} from '../lib/markdown';
import { colors, font, mono, space } from '../theme';

// Renders the markdown AST as terminal-flavoured RN. Everything stays
// monospace; markdown only adds emphasis, headings, code, lists, quotes,
// rules and tables, so it reads like `glow` in a terminal rather than a
// glossy chat app. With `onPathPress`, file paths in the text become
// tappable links. Memoized (1.13.0): the same text is parsed once and
// drawn once. `live` (1.14.1) is for a reply still streaming in: it
// parses every new text without filling the parse cache with drafts.
function Markdown({
  content,
  onPathPress,
  live = false,
}: {
  content: string;
  onPathPress?: (path: string) => void;
  live?: boolean;
}) {
  const blocks = useMemo(
    () => (live ? parseMarkdown(content) : parseMarkdownCached(content)),
    [content, live],
  );
  return <Blocks blocks={blocks} onPathPress={onPathPress} />;
}

type PathPress = ((path: string) => void) | undefined;

function Blocks({ blocks, onPathPress }: { blocks: Block[]; onPathPress: PathPress }) {
  return (
    <View>
      {blocks.map((b, i) => (
        <BlockView key={i} block={b} onPathPress={onPathPress} />
      ))}
    </View>
  );
}

// Bullet marks by nesting depth, like a terminal tree.
const BULLETS = ['•', '◦', '▪'];

function BlockView({ block, onPathPress }: { block: Block; onPathPress: PathPress }) {
  switch (block.type) {
    case 'heading':
      return (
        <Text style={[styles.base, styles.heading, headingSize(block.level)]} selectable>
          <Inlines tokens={block.inlines} onPathPress={onPathPress} />
        </Text>
      );
    case 'bullet':
      return (
        <View style={[styles.listRow, { marginLeft: block.indent * INDENT }]}>
          <Text style={[styles.base, styles.marker]}>
            {block.checked === undefined
              ? BULLETS[block.indent % BULLETS.length]
              : block.checked
                ? '[x]'
                : '[ ]'}
          </Text>
          <Text style={[styles.base, styles.listBody]} selectable>
            <Inlines tokens={block.inlines} onPathPress={onPathPress} />
          </Text>
        </View>
      );
    case 'ordered':
      return (
        <View style={[styles.listRow, { marginLeft: block.indent * INDENT }]}>
          <Text style={[styles.base, styles.marker]}>{block.marker}</Text>
          <Text style={[styles.base, styles.listBody]} selectable>
            <Inlines tokens={block.inlines} onPathPress={onPathPress} />
          </Text>
        </View>
      );
    case 'code':
      // Code keeps its lines whole: a line wider than the screen scrolls
      // sideways inside the box instead of wrapping, so columns and
      // trailing comments stay lined up (ticket 37).
      return (
        <ScrollView
          horizontal
          style={styles.codeBlock}
          contentContainerStyle={styles.codeContent}
          testID="md-code"
        >
          <Text style={styles.codeText} selectable>
            {block.content}
          </Text>
        </ScrollView>
      );
    case 'rule':
      return <View style={styles.rule} testID="md-rule" />;
    case 'quote':
      return (
        <View style={styles.quote} testID="md-quote">
          <Blocks blocks={block.blocks} onPathPress={onPathPress} />
        </View>
      );
    case 'table':
      return <Table table={block} onPathPress={onPathPress} />;
    case 'spoken':
      // What talk mode said out loud, set apart from the screen answer.
      return (
        <View style={styles.spoken} testID="md-spoken">
          <Ionicons name="volume-medium-outline" size={14} color={colors.talk} style={styles.spokenIcon} />
          <Text style={[styles.base, styles.spokenText]} selectable>
            <Inlines tokens={block.inlines} onPathPress={onPathPress} />
          </Text>
        </View>
      );
    default:
      return (
        <Text style={[styles.base, styles.paragraph]} selectable>
          <Inlines tokens={block.inlines} onPathPress={onPathPress} />
        </Text>
      );
  }
}

// A grid that keeps its columns lined up: each column is as wide as its
// longest cell (wrapping past TABLE_MAX_CHARS), and a table wider than
// the screen scrolls sideways instead of squeezing its columns.
function Table({
  table,
  onPathPress,
}: {
  table: Extract<Block, { type: 'table' }>;
  onPathPress: PathPress;
}) {
  const widths = useMemo(
    () => columnChars(table).map((chars) => Math.ceil(chars * CELL_CHAR_WIDTH) + CELL_PAD * 2),
    [table],
  );
  const rows = [table.header, ...table.rows];
  return (
    <ScrollView
      horizontal
      style={styles.tableScroll}
      showsHorizontalScrollIndicator={false}
      testID="md-table"
    >
      <View style={styles.table}>
        {rows.map((cells, r) => (
          <View key={r} style={[styles.tr, r === 0 ? styles.thRow : null, r > 0 && r % 2 === 0 ? styles.trAlt : null]}>
            {widths.map((w, c) => (
              <View key={c} style={[styles.td, { width: w }, c > 0 ? styles.tdDivider : null]}>
                <Text
                  style={[styles.cellText, r === 0 ? styles.thText : null, { textAlign: textAlign(table.align[c]) }]}
                  selectable
                >
                  <Inlines tokens={cells[c] ?? []} onPathPress={onPathPress} />
                </Text>
              </View>
            ))}
          </View>
        ))}
      </View>
    </ScrollView>
  );
}

const textAlign = (a: Align) => a ?? 'left';

function Inlines({ tokens, onPathPress }: { tokens: InlineToken[]; onPathPress: PathPress }) {
  return (
    <>
      {tokens.map((t, i) => {
        switch (t.type) {
          case 'bold':
          case 'italic':
          case 'strike':
            return (
              <Text key={i} style={styles[t.type]}>
                <Inlines tokens={parseInline(t.value)} onPathPress={onPathPress} />
              </Text>
            );
          case 'code':
            return (
              <Text key={i} style={styles.inlineCode}>
                <Linked value={t.value} onPathPress={onPathPress} />
              </Text>
            );
          case 'link':
            return (
              <Text
                key={i}
                style={styles.path}
                accessibilityRole="link"
                onPress={() => openLink(t.url, onPathPress)}
                testID={`md-link-${t.url}`}
              >
                {t.value}
              </Text>
            );
          default:
            return (
              <Text key={i}>
                <Linked value={t.value} onPathPress={onPathPress} />
              </Text>
            );
        }
      })}
    </>
  );
}

// Web and mail links open outside the app; a link to a file path opens
// in the Files view, like a bare path does.
function openLink(url: string, onPathPress: PathPress) {
  if (/^(https?:|mailto:)/i.test(url)) {
    Linking.openURL(url).catch(() => {});
  } else if (onPathPress && /^(~|\/)/.test(url)) {
    onPathPress(url);
  }
}

// Plain text with any file paths turned into links.
function Linked({ value, onPathPress }: { value: string; onPathPress: PathPress }) {
  if (!onPathPress) return <>{value}</>;
  return (
    <>
      {splitPaths(value).map((part, i) =>
        part.type === 'path' ? (
          <Text
            key={i}
            style={styles.path}
            accessibilityRole="link"
            onPress={() => onPathPress(part.value)}
            testID={`path-link-${part.value}`}
          >
            {part.value}
          </Text>
        ) : (
          part.value
        ),
      )}
    </>
  );
}

export default memo(Markdown);

function headingSize(level: number) {
  if (level <= 1) return { fontSize: font.h1 };
  if (level === 2) return { fontSize: font.h2 };
  return { fontSize: font.h3 };
}

// Left margin per list nesting level.
const INDENT = 16;
// Menlo's advance is 0.602 em, so one character at font.small (12) is
// about 7.23 points; rounded up so a cell's longest line never wraps.
const CELL_CHAR_WIDTH = 7.4;
const CELL_PAD = space.sm;

const styles = StyleSheet.create({
  base: { color: colors.textBody, fontSize: font.body, fontFamily: mono, lineHeight: 20 },
  paragraph: { marginBottom: space.sm },
  heading: { color: colors.textPrimary, fontWeight: '700', marginTop: space.xs, marginBottom: space.sm },
  bold: { fontWeight: '700', color: colors.textPrimary },
  italic: { fontStyle: 'italic' },
  strike: { textDecorationLine: 'line-through', color: colors.textDim },
  inlineCode: { color: colors.codeText, backgroundColor: colors.codeBg, fontFamily: mono },
  path: { color: colors.accent, textDecorationLine: 'underline' },
  listRow: { flexDirection: 'row', marginBottom: space.xs, paddingRight: space.sm },
  marker: { color: colors.accent, marginRight: space.sm },
  listBody: { flex: 1 },
  codeBlock: {
    backgroundColor: colors.codeBg,
    borderRadius: 6,
    marginVertical: space.sm,
  },
  // Padding sits on the scrolled content, so the last characters of a
  // long line scroll fully into view.
  codeContent: { padding: space.md },
  codeText: { color: colors.codeText, fontSize: font.small, fontFamily: mono, lineHeight: 18 },
  rule: { height: 1, backgroundColor: colors.borderStrong, marginVertical: space.md },
  spoken: {
    flexDirection: 'row',
    gap: space.sm,
    borderLeftWidth: 2,
    borderLeftColor: colors.talk,
    paddingLeft: space.sm,
    marginBottom: space.sm,
  },
  spokenIcon: { marginTop: 3 },
  spokenText: { flex: 1, color: colors.talk },
  quote: {
    borderLeftWidth: 2,
    borderLeftColor: colors.borderStrong,
    paddingLeft: space.md,
    marginBottom: space.sm,
  },
  tableScroll: { marginVertical: space.sm },
  table: { borderWidth: 1, borderColor: colors.border, borderRadius: 6, overflow: 'hidden' },
  tr: { flexDirection: 'row', borderTopWidth: 1, borderTopColor: colors.border },
  thRow: { borderTopWidth: 0, backgroundColor: colors.surface },
  trAlt: { backgroundColor: colors.inputBg },
  td: { paddingHorizontal: CELL_PAD, paddingVertical: space.xs + 2 },
  tdDivider: { borderLeftWidth: 1, borderLeftColor: colors.border },
  cellText: { color: colors.textBody, fontSize: font.small, fontFamily: mono, lineHeight: 18 },
  thText: { color: colors.textPrimary, fontWeight: '700' },
});
