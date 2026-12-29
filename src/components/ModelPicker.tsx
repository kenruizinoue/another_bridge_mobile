import { useCallback, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { fetchModels, type ModelRef } from '../api/sessions';
import { colors, font, mono, space } from '../theme';

// The model chip and its sheet (ticket 39). The chip names the model the
// session runs on; after a pick it shows "Opus 5.6 → Sonnet 5.5" until a
// reply has used the new one. The list comes from the bridge when the
// sheet opens, so a new model needs no app update.
export default function ModelPicker({
  current,
  next = null,
  note,
  onPick,
  locked = false,
}: {
  current: ModelRef;
  next?: ModelRef | null;
  note: string; // what a pick does here, under the list
  onPick: (model: ModelRef) => void | Promise<void>; // throws to show why it failed
  locked?: boolean; // shows the model without letting it change (Synced mode)
}) {
  const [open, setOpen] = useState(false);
  const [models, setModels] = useState<ModelRef[] | null>(null);
  const [saving, setSaving] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const selected = next ?? current;

  const load = useCallback(async () => {
    setError(null);
    try {
      setModels((await fetchModels()).models);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, []);

  const pick = async (model: ModelRef) => {
    if (saving || locked) return;
    if (model.id === selected.id) {
      setOpen(false);
      return;
    }
    setSaving(model.id);
    setError(null);
    try {
      await onPick(model);
      setOpen(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(null);
    }
  };

  // A session on a model outside the bridge's list still shows it.
  const rows = locked
    ? [current]
    : models && !models.some((m) => m.id === current.id)
      ? [current, ...models]
      : models;

  return (
    <>
      <Pressable
        testID="model-chip"
        accessibilityRole="button"
        accessibilityLabel={
          next ? `Model: ${current.label}, changing to ${next.label}` : `Model: ${current.label}. Change it`
        }
        hitSlop={8}
        onPress={() => {
          setOpen(true);
          if (!locked) void load();
        }}
        style={({ pressed }) => [styles.chip, pressed && styles.pressed]}
      >
        <Text style={styles.chipText} numberOfLines={1}>
          {next ? `${current.label} → ${next.label}` : current.label}
        </Text>
        <Ionicons name="chevron-down" size={11} color={colors.accent} />
      </Pressable>

      <Modal visible={open} animationType="slide" transparent onRequestClose={() => setOpen(false)}>
        <View style={styles.overlay}>
          <Pressable
            style={styles.backdrop}
            testID="model-close"
            accessibilityLabel="Close"
            onPress={() => setOpen(false)}
          />
          <View style={styles.panel}>
            <Text style={styles.title}>Model</Text>
            {rows ? (
              rows.map((m) => {
                const active = m.id === selected.id;
                return (
                  <Pressable
                    key={m.id}
                    testID={`model-${m.id}`}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: active }}
                    onPress={() => void pick(m)}
                    style={[styles.row, active && styles.rowActive]}
                  >
                    <Ionicons
                      name={active ? 'radio-button-on' : 'radio-button-off'}
                      size={17}
                      color={active ? colors.accent : colors.textDim}
                    />
                    <Text style={[styles.rowLabel, active && styles.rowLabelActive]}>{m.label}</Text>
                    {saving === m.id ? (
                      <ActivityIndicator size="small" color={colors.accent} />
                    ) : m.id === current.id ? (
                      <Text style={styles.rowMeta}>in use</Text>
                    ) : m.id === next?.id ? (
                      <Text style={styles.rowMeta}>next message</Text>
                    ) : null}
                  </Pressable>
                );
              })
            ) : error ? null : (
              <ActivityIndicator color={colors.accent} style={styles.loading} />
            )}
            {error ? (
              <Text style={styles.error} testID="model-error">
                {error}
              </Text>
            ) : null}
            <Text style={styles.note}>{note}</Text>
          </View>
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    maxWidth: '100%',
    gap: 4,
    paddingHorizontal: space.sm,
    paddingVertical: 2,
    borderRadius: 9,
    borderWidth: 1,
    borderColor: 'rgba(94,177,255,0.35)',
    backgroundColor: 'rgba(94,177,255,0.12)',
  },
  pressed: { opacity: 0.6 },
  chipText: { color: colors.accent, fontSize: font.tiny, fontFamily: mono, flexShrink: 1 },
  overlay: { flex: 1, justifyContent: 'flex-end' },
  backdrop: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(0,0,0,0.55)' },
  panel: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    padding: space.xl,
    paddingBottom: 34,
    gap: space.sm,
  },
  title: { color: colors.textPrimary, fontSize: font.h2, fontWeight: '700', marginBottom: space.xs },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    minHeight: 46,
    paddingHorizontal: space.md,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.inputBg,
  },
  rowActive: { borderColor: 'rgba(94,177,255,0.55)', backgroundColor: 'rgba(94,177,255,0.12)' },
  rowLabel: { flex: 1, color: colors.textBody, fontSize: font.h3 },
  rowLabelActive: { color: colors.accent, fontWeight: '600' },
  rowMeta: { color: colors.textDim, fontSize: font.tiny, fontFamily: mono },
  loading: { marginVertical: space.xl },
  error: { color: colors.error, fontSize: font.small },
  note: { color: colors.textFaint, fontSize: font.small, lineHeight: 17, marginTop: space.xs },
});
