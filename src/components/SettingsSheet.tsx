import { Ionicons } from '@expo/vector-icons';
import Constants from 'expo-constants';
import { useCallback, useEffect, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { getOpenAiApiKey } from '../lib/env';
import { downloadVoice, isVoiceReady } from '../lib/speech/neural/neuralModel';
import { NEURAL_VOICES } from '../lib/speech/neural/voices';
import {
  getNeuralVoiceId,
  getOpenAiVoice,
  getSpeechEngine,
  OPENAI_VOICES,
  setNeuralVoiceId,
  setOpenAiVoice,
  setSpeechEngine,
  type OpenAiVoice,
  type SpeechEngine,
} from '../lib/speech/preference';
import {
  getTranscribePreference,
  getVoiceLanguage,
  setTranscribePreference,
  setVoiceLanguage,
} from '../lib/transcription/preference';
import { download, PARAKEET_DOWNLOAD, useDownloads, voiceDownload, WHISPER_DOWNLOAD } from '../lib/downloads';
import { getMusicMode, setMusicMode, type MusicMode } from '../lib/voice/music';
import { refreshEngines, useEngineStatus } from '../lib/voice/engineStatus';
import { chooseVoice, LEVEL_NAME, refreshVoices, voiceFor, voicesFor } from '../lib/speech/appleVoices';
import { expoSpeaker } from '../lib/speech/expoSpeaker';
import { DEFAULT_PACE, FINISHED_CHOICES, getPace, OPEN_CHOICES, setPace, type Pace } from '../lib/voice/pace';
import { getBehindApps, setBehindApps } from '../lib/voice/behindApps';
import { getBargeInEnabled, setBargeInEnabled } from '../lib/voice/preference';
import {
  PARAKEET_MODEL_SIZE_MB,
  parakeetModel,
  type ParakeetModelState,
} from '../lib/transcription/parakeetModel';
import type { TranscriptionEngine, VoiceLanguage } from '../lib/transcription/types';
import {
  WHISPER_MODEL_SIZE_MB,
  whisperModel,
  type WhisperModelState,
} from '../lib/transcription/whisperModel';
import { NeonRing } from './Neon';
import { colors, font, mono, neon, space } from '../theme';
import GlassIconButton from './GlassIconButton';

type IoniconName = React.ComponentProps<typeof Ionicons>['name'];

const TABS: { key: TranscriptionEngine; label: string; icon: IoniconName }[] = [
  { key: 'apple', label: 'Apple', icon: 'phone-portrait' },
  { key: 'whisper', label: 'Whisper', icon: 'sparkles' },
  { key: 'parakeet', label: 'Parakeet', icon: 'flash' },
  { key: 'openai', label: 'OpenAI', icon: 'cloud' },
];

const LANGUAGES: { key: VoiceLanguage; label: string }[] = [
  { key: 'en-US', label: 'English' },
  { key: 'es-ES', label: 'Español' },
];

const SPEECH_TABS: { key: SpeechEngine; label: string; icon: IoniconName }[] = [
  { key: 'device', label: 'Device', icon: 'phone-portrait' },
  { key: 'neural', label: 'Neural', icon: 'sparkles' },
  { key: 'bridge', label: 'Kokoro', icon: 'desktop' },
  { key: 'openai', label: 'OpenAI', icon: 'cloud' },
];

// Settings sheet opened from the session list header. Today it holds the
// voice transcription engine choice (same three tabs as another_interviewer)
// and the app version. Selecting Whisper kicks the one-time model download.
const MUSIC_TABS: { key: MusicMode; label: string; hint: string }[] = [
  { key: 'off', label: 'Off', hint: 'Talk mode stops the music.' },
  {
    key: 'phoneMic',
    label: 'iPhone mic',
    hint: 'The music goes on, quieter, with good sound. Bluetooth headphones only play: keep the iPhone near you.',
  },
  {
    key: 'headsetMic',
    label: 'Headphones mic',
    hint: 'The iPhone can stay in your pocket, but Bluetooth sounds like a phone call.',
  },
];

const DOWNLOAD_NOTE = 'You can use another app meanwhile. Closing or updating this one stops the download.';

export default function SettingsSheet({
  visible,
  onClose,
}: {
  visible: boolean;
  onClose: () => void;
}) {
  const [engine, setEngine] = useState<TranscriptionEngine>('apple');
  const [language, setLanguage] = useState<VoiceLanguage>('en-US');
  const [modelState, setModelState] = useState<WhisperModelState>('unknown');
  const [parakeetState, setParakeetState] = useState<ParakeetModelState>('unknown');
  const downloads = useDownloads();
  const inUse = useEngineStatus();
  const [speechEngine, setSpeechEngineState] = useState<SpeechEngine>('device');
  const [, setVoicesRead] = useState(0); // the list lives in appleVoices
  const [bargeIn, setBargeIn] = useState(true);
  const [behind, setBehind] = useState(true);
  const [pace, setPaceState] = useState<Pace>(DEFAULT_PACE);
  const [music, setMusic] = useState<MusicMode>('off');
  const [neuralVoice, setNeuralVoice] = useState<string>('lessac-high');
  const [neuralReady, setNeuralReady] = useState<Record<string, boolean>>({});
  const [openAiVoice, setOpenAiVoiceState] = useState<OpenAiVoice>('alloy');

  const refreshNeuralReady = useCallback(async () => {
    const entries = await Promise.all(
      NEURAL_VOICES.map(async (v) => [v.id, await isVoiceReady(v.id)] as const),
    );
    setNeuralReady(Object.fromEntries(entries));
  }, []);

  useEffect(() => {
    if (!visible) return;
    void getTranscribePreference().then(setEngine);
    void getVoiceLanguage().then(setLanguage);
    void whisperModel.isReady().then(() => setModelState(whisperModel.getState()));
    void parakeetModel.isReady().then(() => setParakeetState(parakeetModel.getState()));
    void getSpeechEngine().then(setSpeechEngineState);
    void refreshVoices().then(() => setVoicesRead((n) => n + 1));
    void getBargeInEnabled().then(setBargeIn);
    void getBehindApps().then(setBehind);
    void getPace().then(setPaceState);
    void getMusicMode().then(setMusic);
    void getNeuralVoiceId().then(setNeuralVoice);
    void getOpenAiVoice().then(setOpenAiVoiceState);
    void refreshNeuralReady();
    void refreshEngines();
  }, [visible, refreshNeuralReady]);

  // Select a neural voice; kick its one-time download when missing.
  const selectNeuralVoice = useCallback(
    async (id: string) => {
      setNeuralVoice(id);
      await setNeuralVoiceId(id);
      if (!(await isVoiceReady(id))) {
        void refreshEngines();
        await download(voiceDownload(id), (onProgress) => downloadVoice(id, onProgress));
        await refreshNeuralReady();
      }
      await refreshEngines();
    },
    [refreshNeuralReady],
  );

  const downloadModel = useCallback(async () => {
    await download(WHISPER_DOWNLOAD, (onProgress) => whisperModel.ensureReady(onProgress));
    setModelState(whisperModel.getState());
    await refreshEngines();
  }, []);

  const downloadParakeet = useCallback(async () => {
    await download(PARAKEET_DOWNLOAD, (onProgress) => parakeetModel.ensureReady(onProgress));
    setParakeetState(parakeetModel.getState());
    await refreshEngines();
  }, []);

  const select = useCallback(
    async (next: TranscriptionEngine) => {
      setEngine(next);
      await setTranscribePreference(next);
      if (next === 'whisper' && !(await whisperModel.isReady())) {
        void downloadModel();
      } else {
        setModelState(whisperModel.getState());
      }
      if (next === 'parakeet' && parakeetModel.supported && !(await parakeetModel.isReady())) {
        void downloadParakeet();
      } else {
        setParakeetState(parakeetModel.getState());
      }
      void refreshEngines();
    },
    [downloadModel, downloadParakeet],
  );

  const whisperJob = downloads[WHISPER_DOWNLOAD];
  const parakeetJob = downloads[PARAKEET_DOWNLOAD];
  const hasKey = getOpenAiApiKey() !== null;
  const description =
    engine === 'apple'
      ? 'On-device Apple Speech. Free, offline, audio never leaves the phone.'
      : engine === 'whisper'
        ? `On-device Whisper (small, multilingual). More accurate; one-time ${WHISPER_MODEL_SIZE_MB}MB model download.`
        : engine === 'parakeet'
          ? `On-device Parakeet v3. Fast and accurate for English and Spanish (no Japanese), and it finds the language by itself; one-time ${PARAKEET_MODEL_SIZE_MB}MB model download.`
          : 'Cloud transcription with your OpenAI key.';

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.overlay}>
        <View style={styles.panel}>
          <View style={styles.panelHeader}>
            <Text style={styles.title}>Settings</Text>
            <View style={styles.spacer} />
            <GlassIconButton name="close" onPress={onClose} size={34} testID="settings-close" />
          </View>

          <ScrollView showsVerticalScrollIndicator={false} style={styles.scroll} contentContainerStyle={styles.scrolled}>
          <Text style={styles.sectionLabel}>voice transcription</Text>
          <View style={styles.tabs}>
            {TABS.map((tab) => {
              const active = tab.key === engine;
              return (
                <Pressable
                  key={tab.key}
                  testID={`engine-${tab.key}`}
                  onPress={() => void select(tab.key)}
                  style={[styles.tab, active && neon.picked]}
                >
                  {active ? <NeonRing frame="lit" corner={10} /> : null}
                  <Ionicons
                    name={tab.icon}
                    size={15}
                    color={active ? colors.accent : colors.textDim}
                  />
                  <Text style={[styles.tabLabel, active && styles.tabLabelActive]}>
                    {tab.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
          <Text style={styles.description}>{description}</Text>

          {engine === 'openai' && !hasKey ? (
            <View style={styles.keyWarning} testID="openai-key-warning">
              <Ionicons name="warning" size={15} color={colors.warn} />
              <Text style={styles.keyWarningText}>
                No OpenAI key found. Add EXPO_PUBLIC_OPENAI_API_KEY to .env.local and rebuild the
                app — until then this engine is skipped and dictation falls back to the on-device
                ones.
              </Text>
            </View>
          ) : null}

          {engine === 'whisper' ? (
            whisperJob?.state === 'running' ? (
              <View style={styles.progressBlock}>
                <View style={styles.progressTrack}>
                  <View
                    style={[styles.progressFill, { width: `${Math.round(whisperJob.fraction * 100)}%` }]}
                  />
                </View>
                <Text style={styles.progressText}>
                  downloading model… {Math.round(whisperJob.fraction * 100)}%
                </Text>
                <Text style={styles.downloadWarning} testID="download-warning">
                  {DOWNLOAD_NOTE}
                </Text>
              </View>
            ) : modelState === 'ready' ? (
              <Text style={styles.modelReady}>✓ model downloaded</Text>
            ) : (
              <Pressable onPress={() => void downloadModel()} testID="whisper-retry">
                <Text style={styles.modelError}>
                  {whisperJob ? 'The download failed' : 'Not downloaded'}, so Apple writes the text. Tap to
                  download it ({WHISPER_MODEL_SIZE_MB}MB).
                </Text>
              </Pressable>
            )
          ) : null}

          {engine === 'parakeet' ? (
            !parakeetModel.supported ? (
              <Text style={styles.modelError} testID="parakeet-unsupported">
                This build has no Parakeet in it, so Apple writes the text. Install the newest build.
              </Text>
            ) : parakeetJob?.state === 'running' ? (
              <View style={styles.progressBlock}>
                <View style={styles.progressTrack}>
                  <View
                    style={[styles.progressFill, { width: `${Math.round(parakeetJob.fraction * 100)}%` }]}
                  />
                </View>
                <Text style={styles.progressText}>
                  downloading model… {Math.round(parakeetJob.fraction * 100)}%
                </Text>
                <Text style={styles.downloadWarning} testID="parakeet-download-warning">
                  {DOWNLOAD_NOTE}
                </Text>
              </View>
            ) : parakeetState === 'ready' ? (
              <Text style={styles.modelReady}>✓ Parakeet model downloaded</Text>
            ) : (
              <Pressable onPress={() => void downloadParakeet()} testID="parakeet-retry">
                <Text style={styles.modelError}>
                  {parakeetJob ? 'The download failed' : 'Not downloaded'}, so Apple writes the text. Tap to
                  download it ({PARAKEET_MODEL_SIZE_MB}MB).
                </Text>
              </Pressable>
            )
          ) : null}

          <Text style={styles.sectionLabel}>language</Text>
          <View style={styles.tabs}>
            {LANGUAGES.map((item) => {
              const active = item.key === language;
              return (
                <Pressable
                  key={item.key}
                  testID={`language-${item.key}`}
                  onPress={() => {
                    setLanguage(item.key);
                    void setVoiceLanguage(item.key);
                  }}
                  style={[styles.tab, active && neon.picked]}
                >
                  {active ? <NeonRing frame="lit" corner={10} /> : null}
                  <Text style={[styles.tabLabel, active && styles.tabLabelActive]}>
                    {item.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
          <Text style={styles.description}>
            Applied to every engine, so nothing has to guess the language.
          </Text>

          <Text style={styles.sectionLabel}>reply voice (conversation mode)</Text>
          <View style={styles.tabs}>
            {SPEECH_TABS.map((tab) => {
              const active = tab.key === speechEngine;
              return (
                <Pressable
                  key={tab.key}
                  testID={`speech-${tab.key}`}
                  onPress={() => {
                    setSpeechEngineState(tab.key);
                    void setSpeechEngine(tab.key).then(refreshEngines);
                  }}
                  style={[styles.tab, active && neon.picked]}
                >
                  {active ? <NeonRing frame="lit" corner={10} /> : null}
                  <Ionicons
                    name={tab.icon}
                    size={15}
                    color={active ? colors.accent : colors.textDim}
                  />
                  <Text style={[styles.tabLabel, active && styles.tabLabelActive]}>
                    {tab.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
          <Text style={styles.description}>
            {speechEngine === 'device'
              ? 'On-device voice. Free, offline, instant.'
              : speechEngine === 'neural'
                ? 'On-device neural Piper voice. High quality, offline; one-time voice download.'
                : speechEngine === 'bridge'
                  ? "Kokoro on your Mac through the bridge. Best quality; falls back to the device voice if it's unreachable."
                  : 'OpenAI TTS with your key; falls back to the device voice on failure.'}
          </Text>

          {inUse?.voice.problem ? (
            <View style={styles.keyWarning} testID="voice-problem">
              <Ionicons name="warning" size={15} color={colors.warn} />
              <Text style={styles.keyWarningText}>
                {inUse.voice.problem}, so you hear {inUse.voice.name}.
              </Text>
            </View>
          ) : null}

          {speechEngine === 'device' ? (
            <View style={styles.voiceList}>
              {voicesFor(language).map((v) => {
                const active = v.id === voiceFor(language)?.id;
                return (
                  <Pressable
                    key={v.id}
                    testID={`apple-voice-${v.id}`}
                    onPress={() => {
                      void chooseVoice(v).then(refreshEngines);
                      setVoicesRead((n) => n + 1);
                      expoSpeaker.stop();
                      void expoSpeaker.speak(
                        language === 'es-ES' ? 'Hola, así sueno cuando te contesto.' : 'Hi, this is how I sound when I answer you.',
                        { language },
                      );
                    }}
                    style={[styles.voiceRow, active && neon.picked]}
                  >
                    {active ? <NeonRing frame="lit" corner={10} /> : null}
                    <Ionicons
                      name={active ? 'radio-button-on' : 'radio-button-off'}
                      size={15}
                      color={active ? colors.accent : colors.textDim}
                    />
                    <Text style={[styles.voiceLabel, active && styles.tabLabelActive]}>
                      {v.name} ({v.language})
                    </Text>
                    <Text style={styles.voiceMeta}>{LEVEL_NAME[v.level]}</Text>
                  </Pressable>
                );
              })}
              <Text style={styles.toggleHint} testID="apple-voice-help">
                {voicesFor(language).some((v) => v.level > 1)
                  ? 'Tap a voice to hear it. '
                  : 'Only basic voices are on this iPhone. '}
                Free, better ones: iOS Settings, Accessibility, Read &amp; Speak (or Spoken Content),
                Voices. Download one marked Premium or Enhanced, then open this again.
              </Text>
            </View>
          ) : null}

          {speechEngine === 'neural' ? (
            <View style={styles.voiceList}>
              {NEURAL_VOICES.map((v) => {
                const active = v.id === neuralVoice;
                const job = downloads[voiceDownload(v.id)];
                return (
                  <Pressable
                    key={v.id}
                    testID={`neural-voice-${v.id}`}
                    onPress={() => void selectNeuralVoice(v.id)}
                    style={[styles.voiceRow, active && neon.picked]}
                  >
                    {active ? <NeonRing frame="lit" corner={10} /> : null}
                    <Ionicons
                      name={active ? 'radio-button-on' : 'radio-button-off'}
                      size={15}
                      color={active ? colors.accent : colors.textDim}
                    />
                    <Text style={[styles.voiceLabel, active && styles.tabLabelActive]}>
                      {v.label}
                    </Text>
                    <Text style={styles.voiceMeta}>
                      {job?.state === 'running'
                        ? `${Math.round(job.fraction * 100)}%`
                        : neuralReady[v.id]
                          ? '✓'
                          : job
                            ? 'failed, tap to retry'
                            : `${v.sizeMB}MB`}
                    </Text>
                  </Pressable>
                );
              })}
              {NEURAL_VOICES.some((v) => downloads[voiceDownload(v.id)]?.state === 'running') ? (
                <Text style={styles.downloadWarning}>
                  {DOWNLOAD_NOTE}
                </Text>
              ) : null}
            </View>
          ) : null}

          {speechEngine === 'openai' ? (
            <View style={styles.voiceChips}>
              {OPENAI_VOICES.map((v) => {
                const active = v === openAiVoice;
                return (
                  <Pressable
                    key={v}
                    testID={`openai-voice-${v}`}
                    onPress={() => {
                      setOpenAiVoiceState(v);
                      void setOpenAiVoice(v);
                    }}
                    style={[styles.voiceChip, active && neon.picked]}
                  >
                    {active ? <NeonRing frame="lit" corner={14} /> : null}
                    <Text style={[styles.tabLabel, active && styles.tabLabelActive]}>{v}</Text>
                  </Pressable>
                );
              })}
            </View>
          ) : null}

          <View style={styles.toggleRow}>
            <View style={styles.toggleText}>
              <Text style={styles.toggleLabel}>Talk while Claude works</Text>
              <Text style={styles.toggleHint}>
                In talk mode the mic also listens while Claude works or speaks. What you say is added
                and Claude goes on. Say stop to stop it. Turn off if other voices trigger it.
              </Text>
            </View>
            <Switch
              testID="barge-in-toggle"
              trackColor={{ true: colors.accent }}
              value={bargeIn}
              onValueChange={(next) => {
                setBargeIn(next);
                void setBargeInEnabled(next);
              }}
            />
          </View>

          <View style={styles.toggleRow}>
            <View style={styles.toggleText}>
              <Text style={styles.toggleLabel}>Keep talking in other apps</Text>
              <Text style={styles.toggleHint}>
                Talk mode goes on listening behind Waze, Maps or a locked screen. The orange dot shows
                the mic is on. It ends after 30 minutes without a word. Counts from the next talk.
              </Text>
            </View>
            <Switch
              testID="behind-apps-toggle"
              trackColor={{ true: colors.accent }}
              value={behind}
              onValueChange={(next) => {
                setBehind(next);
                void setBehindApps(next);
              }}
            />
          </View>

          {(
            [
              ['finished', 'send after a finished sentence', FINISHED_CHOICES],
              ['open', 'send after a pause in the middle', OPEN_CHOICES],
            ] as const
          ).map(([key, title, choices]) => (
            <View key={key}>
              <Text style={styles.sectionLabel}>{title}</Text>
              <View style={styles.tabs}>
                {choices.map((ms) => {
                  const active = pace[key] === ms;
                  return (
                    <Pressable
                      key={ms}
                      testID={`pace-${key}-${ms}`}
                      accessibilityLabel={`${title}: ${ms / 1000} seconds`}
                      onPress={() => {
                        const next = { ...pace, [key]: ms };
                        setPaceState(next);
                        void setPace(next);
                      }}
                      style={[styles.tab, active && neon.picked]}
                    >
                      {active ? <NeonRing frame="lit" corner={10} /> : null}
                      <Text style={[styles.tabLabel, active && styles.tabLabelActive]}>{ms / 1000}s</Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          ))}
          <Text style={styles.toggleHint}>The second one also counts when you talk for more than 15 seconds, or while Claude works. Changes count from the next time you enter talk mode.</Text>

          <Text style={styles.sectionLabel}>music in talk mode (use headphones)</Text>
          <View style={styles.tabs}>
            {MUSIC_TABS.map((tab) => (
              <Pressable
                key={tab.key}
                testID={`music-${tab.key}`}
                onPress={() => {
                  setMusic(tab.key);
                  void setMusicMode(tab.key);
                }}
                style={[styles.tab, tab.key === music && neon.picked]}
              >
                {tab.key === music ? <NeonRing frame="lit" corner={10} /> : null}
                <Text style={[styles.tabLabel, tab.key === music && styles.tabLabelActive]}>{tab.label}</Text>
              </Pressable>
            ))}
          </View>
          <Text style={styles.toggleHint} testID="music-hint">
            {MUSIC_TABS.find((tab) => tab.key === music)?.hint}
          </Text>

          <Text style={styles.fallbackNote}>
            If the selected engine fails, the others are tried automatically.
          </Text>

          <Text style={styles.version} testID="settings-version">
            another_bridge_mobile v{Constants.expoConfig?.version ?? '?'}
          </Text>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: colors.backdrop, justifyContent: 'flex-end' },
  panel: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    borderWidth: 1,
    ...neon.sheet,
    padding: space.xl,
    paddingBottom: 34,
    maxHeight: '88%', // the voice list can be long
  },
  // Edge to edge, so the scroll area doesn't cut the glow of a picked tab.
  scroll: { marginHorizontal: -space.xl },
  scrolled: { paddingHorizontal: space.xl, paddingBottom: space.md },
  panelHeader: { flexDirection: 'row', alignItems: 'center' },
  title: { color: colors.textPrimary, fontSize: font.h2, fontWeight: '700' },
  spacer: { flex: 1 },
  sectionLabel: {
    color: colors.textFaint,
    fontSize: font.tiny,
    fontFamily: mono,
    marginTop: space.lg,
    marginBottom: space.sm,
  },
  tabs: {
    flexDirection: 'row',
    gap: space.sm,
  },
  tab: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.inputBg,
  },
  tabLabel: { color: colors.textDim, fontSize: font.meta, fontFamily: mono },
  tabLabelActive: { ...neon.text, color: colors.accent },
  description: {
    color: colors.textBody,
    fontSize: font.small,
    fontFamily: mono,
    marginTop: space.md,
    lineHeight: 18,
  },
  modelReady: { color: colors.stat, fontSize: font.small, fontFamily: mono, marginTop: space.sm },
  modelError: { color: colors.error, fontSize: font.small, fontFamily: mono, marginTop: space.sm },
  progressBlock: { marginTop: space.sm, gap: 6 },
  progressTrack: {
    height: 6,
    borderRadius: 3,
    backgroundColor: colors.border,
    overflow: 'hidden',
  },
  progressFill: { ...neon.lit, height: 6, borderRadius: 3, backgroundColor: colors.accent },
  progressText: { color: colors.textDim, fontSize: font.tiny, fontFamily: mono },
  downloadWarning: { color: colors.warn, fontSize: font.tiny, fontFamily: mono },
  keyWarning: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    marginTop: space.sm,
    padding: space.sm,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.warnLine,
    backgroundColor: colors.warnFill,
  },
  keyWarningText: {
    flex: 1,
    color: colors.warn,
    fontSize: font.tiny,
    fontFamily: mono,
    lineHeight: 16,
  },
  fallbackNote: {
    color: colors.textFaint,
    fontSize: font.tiny,
    fontFamily: mono,
    marginTop: space.lg,
  },
  voiceList: { marginTop: space.sm, gap: 6 },
  voiceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    paddingVertical: 8,
    paddingHorizontal: space.sm,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.inputBg,
  },
  voiceLabel: { flex: 1, color: colors.textBody, fontSize: font.small, fontFamily: mono },
  voiceMeta: { color: colors.textFaint, fontSize: font.tiny, fontFamily: mono },
  voiceChips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: space.sm,
    marginTop: space.sm,
  },
  voiceChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.inputBg,
  },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    marginTop: space.lg,
  },
  toggleText: { flex: 1 },
  toggleLabel: { color: colors.textBody, fontSize: font.meta, fontFamily: mono },
  toggleHint: {
    color: colors.textFaint,
    fontSize: font.tiny,
    fontFamily: mono,
    marginTop: 2,
    lineHeight: 15,
  },
  version: {
    color: colors.textFaint,
    fontSize: font.tiny,
    fontFamily: mono,
    marginTop: space.xl,
    textAlign: 'center',
  },
});
