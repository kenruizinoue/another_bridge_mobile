import { Ionicons } from '@expo/vector-icons';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { formatSize, thumbSource, type FileEntry, type FileKind } from '../api/files';
import { relativeTime } from '../lib/time';
import { NeonRing, useTouchGlow } from './Neon';
import { colors, font, mono, space } from '../theme';

type IoniconName = React.ComponentProps<typeof Ionicons>['name'];

const ICONS: Record<FileKind, IoniconName> = {
  dir: 'folder-outline',
  video: 'film-outline',
  image: 'image-outline',
  audio: 'musical-notes-outline',
  pdf: 'document-attach-outline',
  text: 'document-text-outline',
  other: 'document-outline',
};

// One entry in a folder. Images and folders with a cover show a small
// thumbnail made by the bridge (ticket 36), kept on the phone until the
// file changes; everything else shows its type icon.
export default function FileRow({
  root,
  entry,
  onPress,
}: {
  root: string;
  entry: FileEntry;
  onPress: (entry: FileEntry) => void;
}) {
  const thumb = entry.kind === 'image' ? entry.path : entry.preview ?? null;
  const version = entry.kind === 'image' ? entry.modified : entry.preview_modified;
  const meta = [entry.kind === 'dir' ? 'folder' : formatSize(entry.size), relativeTime(entry.modified)]
    .filter(Boolean)
    .join(' · ');
  const { on, touch } = useTouchGlow();
  return (
    <Pressable
      {...touch}
      testID={`file-row-${entry.path}`}
      accessibilityRole="button"
      accessibilityLabel={`${entry.kind === 'dir' ? 'Folder' : 'File'} ${entry.name}`}
      onPress={() => onPress(entry)}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
    >
      <NeonRing light={on ? 'card' : 'none'} corner={12} line={on ? 2 : 1} halo={on ? 0.6 : 0} />
      <View style={styles.thumbBox}>
        {thumb ? (
          <Image testID={`file-thumb-${entry.path}`} source={thumbSource(root, thumb, version)} style={styles.thumb} resizeMode="cover" />
        ) : (
          <Ionicons name={ICONS[entry.kind]} size={22} color={entry.kind === 'dir' ? colors.accent : colors.tool} />
        )}
      </View>
      <View style={styles.body}>
        <Text style={styles.name} numberOfLines={1}>
          {entry.name}
        </Text>
        <Text style={styles.meta} numberOfLines={1}>
          {meta}
        </Text>
      </View>
      {entry.kind === 'dir' ? <Ionicons name="chevron-forward" size={16} color={colors.textFaint} /> : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    marginHorizontal: space.md,
    marginTop: space.sm + 2,
    padding: space.sm + 2,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  pressed: { backgroundColor: colors.surfacePressed },
  thumbBox: {
    width: 44,
    height: 44,
    borderRadius: 8,
    backgroundColor: colors.bg,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  thumb: { width: 44, height: 44 },
  body: { flex: 1, gap: 2 },
  name: { color: colors.textPrimary, fontSize: font.body, fontFamily: mono },
  meta: { color: colors.textDim, fontSize: font.tiny, fontFamily: mono },
});
