import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  FlatList,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  type ListRenderItem,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { OutgoingFile, OutgoingImage } from '../api/sessions';
import type { SessionCard, Turn } from '../api/types';
import ChatModePicker from '../components/ChatModePicker';
import ChatStatusBar, { terminalLabel } from '../components/ChatStatusBar';
import Composer from '../components/Composer';
import ConversationPill from '../components/ConversationPill';
import GlassIconButton from '../components/GlassIconButton';
import ModelPicker from '../components/ModelPicker';
import QueueTray from '../components/QueueTray';
import { LiveReplyContext, LiveReplyHeader, type LiveReply } from '../components/StreamingTurn';
import TurnRow from '../components/TurnRow';
import useAttachments, { MAX_FILES, MAX_IMAGES } from '../hooks/useAttachments';
import useChatSession, { type SendMode } from '../hooks/useChatSession';
import { fetchTalk, runQueue, stopSession, type QueueItem } from '../api/sessions';
import useOpenOnMac from '../hooks/useOpenOnMac';
import useVoiceConversation, { CONFIRM_WINDOW_MS } from '../hooks/useVoiceConversation';
import useVoiceInput from '../hooks/useVoiceInput';
import { loadDraft, saveDraft } from '../lib/drafts';
import { createReplyWatcher } from '../lib/voice/replyWatcher';
import { speechForReply, spokenSendError } from '../lib/voice/speechReply';
import { refreshEngines, useEngineStatus } from '../lib/voice/engineStatus';
import type { SendHow } from '../lib/voice/conversationMachine';
import useStillWorking from '../hooks/useStillWorking';
import { createTabTalk } from '../lib/voice/tabTalk';
import { trace, traceSession } from '../lib/trace';
import { replyInTab, spokenHold, spokenQuestion, type SaidInTab } from '../lib/voice/talkInTab';
import { NeonSpinner } from '../components/Neon';
import { colors, font, mono, neon, space } from '../theme';

// The list's props stay the same object between renders (1.13.0), so the
// FlatList skips the redraw while text streams in. The live reply reaches
// its header row through LiveReplyContext instead.
const keyOfTurn = (t: Turn) => String(t.index);
// Anchor the first visible row so a growing stream below never drags the
// reader; within 80px of the bottom it auto-follows.
/** The same question is said again only after this long, or once answered. */
const ASK_AGAIN_MS = 30_000;
const KEEP_POSITION = { minIndexForVisible: 0, autoscrollToTopThreshold: 80 };

// Terminal-style conversation view: full width, no bubbles, monospace,
// max reading space. Newest at the bottom (inverted); scrolling up loads
// older turns. All conversation/send/queue state lives in useChatSession;
// image picking in useAttachments — this screen is layout + wiring.
export default function ChatScreen({
  session,
  onBack,
  onOpenFiles,
}: {
  session: SessionCard;
  onBack: () => void;
  onOpenFiles?: (path?: string | null) => void;
}) {
  const chat = useChatSession(session.session_id);
  const mac = useOpenOnMac();
  // While Claude works: send "now" (into the running turn) or "after"
  // (queue). Back to "now" after every send.
  const [mode, setMode] = useState<SendMode>('now');
  const [draft, setDraft] = useState('');
  // The saved draft loads once; until then nothing is written, so the
  // empty first render never erases it. Typing before it loads wins.
  const draftLoaded = useRef(false);
  useEffect(() => {
    let alive = true;
    void loadDraft(session.session_id).then((saved) => {
      if (!alive) return;
      draftLoaded.current = true;
      if (saved) setDraft((current) => current || saved);
    });
    return () => {
      alive = false;
    };
  }, [session.session_id]);
  useEffect(() => {
    if (!draftLoaded.current) return;
    const timer = setTimeout(() => void saveDraft(session.session_id, draft), 300);
    return () => clearTimeout(timer);
  }, [draft, session.session_id]);
  const [pickError, setPickError] = useState<string | null>(null);
  const images = useAttachments(setPickError);
  const voice = useVoiceInput({
    // Dictation lands in the draft (appended after any typed text) — the
    // user still reviews and taps send themselves.
    onText: (text) =>
      setDraft((current) => (current.trim() ? `${current.replace(/\s+$/, '')} ${text}` : text)),
    onError: setPickError,
  });

  // Hands-free talk mode: transcripts auto-send as STREAMING turns marked
  // `spoken`, so the bridge asks Claude for a short spoken answer first
  // (ticket 38) and the phone reads only that, as it streams. Ken's words
  // go out as he said them. A failed send hands the text back to the
  // draft so nothing is lost.
  // In Synced they are typed into the Mac tab instead, and the reply is
  // looked for after them in the transcript (1.22.0).
  const saidInTab = useRef<SaidInTab | null>(null);
  const sentExtra = useRef(false);
  const toldError = useRef<string | null>(null);
  // The bridge sends the spoken part while Claude still writes the rest.
  const [heardTalk, setHeardTalk] = useState(0);
  const [tabTalk] = useState(() =>
    createTabTalk((after) => fetchTalk(session.session_id, after), {
      say: () => setHeardTalk((n) => n + 1),
      lost: () => setHeardTalk((n) => n + 1),
    }),
  );
  useEffect(() => () => tabTalk.stop(), [tabTalk]);
  useEffect(() => {
    traceSession(session.session_id);
    return () => traceSession(null);
  }, [session.session_id]);
  // Stopping Claude from talk mode (1.24.0). The next message waits for it,
  // or it would go into the work that is ending. Until then the old reply on
  // screen isn't an answer to it.
  const chatNow = useRef({ chat, running: false });
  const stopping = useRef<Promise<void> | null>(null);
  const holding = useRef(false);
  const stops = useRef(0);
  const stopWork = useCallback(() => {
    stops.current += 1;
    saidInTab.current = null;
    tabTalk.stop();
    const run = async () => {
      const r = await stopSession(session.session_id).catch(() => null);
      for (let i = 0; i < 25 && chatNow.current.running; i += 1) await new Promise((ok) => setTimeout(ok, 200));
      // What he had added before goes on without the stopped part.
      if (r?.paused) await runQueue(session.session_id).catch(() => {});
    };
    const mine = run().finally(() => {
      if (stopping.current === mine) stopping.current = null;
    });
    stopping.current = mine;
  }, [session.session_id, tabTalk]);
  const voiceSend = useCallback(
    async (text: string, how: SendHow) => {
      // The answer was already there when he began to talk: nothing to stop,
      // and he hears it first (1.36.0).
      const unheard = how === 'instead' && tabTalk.unheard();
      if (unheard) trace('talk.unheard-kept');
      if (how === 'instead' && !unheard) stopWork();
      if (stopping.current) {
        const mine = stops.current;
        holding.current = true;
        await stopping.current;
        holding.current = false;
        if (mine !== stops.current) return; // he pressed Stop again meanwhile
      }
      const { chat } = chatNow.current;
      const extra = how === 'extra';
      const after = chat.turns[0]?.index ?? -1;
      if (!extra) saidInTab.current = null;
      sentExtra.current = extra;
      tabTalk.sending();
      void chat.send(text, [], [], () => setDraft(text), {
        spoken: true,
        // Like typing at the Mac: Claude takes it while it works.
        mode: 'now',
        onWay: (inTab) => {
          saidInTab.current = inTab ? { text, after } : null;
        },
        // An older bridge has no talk: the transcript is watched instead.
        onTalk: (talk) => (talk ? tabTalk.sent(talk) : tabTalk.stop()),
      });
    },
    [stopWork, tabTalk],
  );
  const conversation = useVoiceConversation({
    onSend: (text, how) => void voiceSend(text, how),
    onStopWork: stopWork,
    onError: setPickError,
  });

  const handleSend = useCallback(() => {
    const message = draft.trim();
    const out: OutgoingImage[] = images.attachments.map((a) => ({
      media_type: 'image/jpeg',
      data: a.base64,
    }));
    const outFiles: OutgoingFile[] = images.files.map((f) => ({
      name: f.name,
      data: f.base64,
    }));
    if (!message && out.length === 0 && outFiles.length === 0) return;
    const sentImages = images.attachments; // to restore on failure
    const sentFiles = images.files;
    setDraft('');
    void saveDraft(session.session_id, '');
    images.clear();
    setPickError(null);
    void chat.send(
      message,
      out,
      outFiles,
      () => {
        // Send never started: hand the message back to the composer.
        setDraft(message);
        images.restore(sentImages, sentFiles);
      },
      { mode },
    );
    setMode('now');
  }, [draft, images, chat, session.session_id, mode]);

  const synced = chat.chatMode === 'synced';
  // What the status bar and talk mode go by, each time it changes.
  const tab = chat.terminal;
  const seen = JSON.stringify({
    mode: chat.chatMode, sending: chat.sending, live: chat.live, queued: chat.queued.length, held: chat.held,
    working: !!tab?.active, busy: !!tab?.busy, agents: tab?.agents ?? 0, compacting: tab?.compacting ?? undefined,
    question: chat.question?.id, error: chat.sendError ?? undefined,
  });
  useEffect(() => trace('chat', JSON.parse(seen)), [seen]);
  const typing = !!chat.queueItems[0]?.typing;
  const busy = chat.sending || chat.syncing || chat.queued.length > 0;
  // A phone turn is running, so it can take a message now or be stopped.
  const turnRunning = chat.sending || chat.live || chat.canInject;
  chatNow.current = { chat, running: turnRunning };
  const nowReason = synced
    ? "Claude isn't working in the Mac tab, so the message is next in line."
    : chat.terminal?.active
    ? 'Working in a Mac tab, so it waits in the queue.'
    : chat.held === 'limit'
      ? 'Waiting for other phone turns, so it waits in the queue.'
      : chat.held === 'paused'
        ? 'The queue is stopped. Run it, or send a queued message now.'
        : "This turn can't take messages, so it waits in the queue.";

  // Send now and Send all now skip a working Mac tab only after asking.
  const confirmPastTerminal = (go: () => void) => {
    if (chat.held === 'terminal' && !chat.canInject) {
      Alert.alert(
        'Start it now anyway?',
        'This session is working in a Mac tab. The Mac tab and the phone may both work on it.',
        [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Start now', onPress: go },
        ],
      );
    } else if (chat.held === 'background') {
      Alert.alert(
        'Reload the Mac tab now?',
        'A job Claude started in that tab is still running. Reloading the chat there may stop it.',
        [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Reload and send', style: 'destructive', onPress: go },
        ],
      );
    } else go();
  };
  const editQueued = (item: QueueItem) =>
    Alert.prompt(
      'Edit queued message',
      undefined,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Save', onPress: (text?: string) => text && void chat.editQueued(item.id, text) },
      ],
      'plain-text',
      item.text,
    );

  const engines = useEngineStatus();
  const talking = conversation.active;
  useEffect(() => {
    if (talking) void refreshEngines();
  }, [talking]);

  // Live reading: while the reply streams, its spoken part is read aloud
  // as it arrives (the hook skips the end-of-turn summary when this ran).
  useEffect(() => {
    if (chat.streamText && !holding.current) conversation.readStream(chat.streamText);
  }, [chat.streamText, conversation]);

  // Talk mode never goes quiet without saying why: a failed send is
  // spoken (then it listens again), and a message held behind a busy Mac
  // tab says so once.
  const waitingReply = conversation.state === 'waitingReply';
  useEffect(() => {
    if (!chat.sendError) toldError.current = null;
    if (!waitingReply || !chat.sendError || toldError.current === chat.sendError) return;
    if (!sentExtra.current) {
      conversation.fail(spokenSendError(chat.sendError));
      return;
    }
    // What he added didn't go out, but the answer to the rest still comes.
    sentExtra.current = false;
    toldError.current = chat.sendError;
    tabTalk.failed();
    conversation.announce(spokenSendError(chat.sendError));
  }, [waitingReply, chat.sendError, conversation, tabTalk]);
  // Every tap on a question is in the timeline, with what came of it.
  const { answer, question: shown } = chat;
  const lastAsk = useRef({ line: '', at: 0 });
  const answerTab = useCallback(
    async (choice: number, text?: string, instead?: string) => {
      const tapped = { id: shown?.id, choice, label: shown?.options[choice]?.label, typed: !!(text || instead) };
      trace('tap.answer', tapped);
      const failed = await answer(choice, text, instead);
      trace('tap.answered', { ...tapped, failed });
      if (!failed) lastAsk.current = { line: '', at: 0 }; // the next one is new
      return failed;
    },
    [answer, shown],
  );
  const heldNow = waitingReply && !!chat.held;
  const told = useRef(new Set<string>());
  const askedNow = useRef<string | null>(null);
  askedNow.current = chat.question?.id ?? null;
  useEffect(() => {
    if (!waitingReply) {
      told.current.clear();
      return;
    }
    // What the Mac tab asks comes first: only Ken can get it going again.
    const asked = chat.question;
    const compacting = typeof chat.terminal?.compacting === 'string';
    const key = asked ? asked.id : compacting ? 'compacting' : chat.held;
    if (!key || told.current.has(key)) return;
    told.current.add(key);
    if (!asked) {
      conversation.announce(spokenHold(key));
      return;
    }
    // Never the same words over and over, whatever changes on the Mac's
    // screen, and never about a question that is gone (1.36.1).
    const line = spokenQuestion(asked);
    if (line === lastAsk.current.line && Date.now() - lastAsk.current.at < ASK_AGAIN_MS) return;
    lastAsk.current = { line, at: Date.now() };
    conversation.announce(line, () => askedNow.current !== null);
  }, [waitingReply, chat.held, chat.question, chat.terminal, conversation]);
  useStillWorking({
    waiting: waitingReply,
    caption: conversation.caption,
    quiet: !!chat.held || !!chat.question || typeof chat.terminal?.compacting === 'string',
    announce: conversation.announce,
  });
  const lastTool = chat.streamTools[chat.streamTools.length - 1];
  const compactingLine = typeof chat.terminal?.compacting === 'string' ? terminalLabel(chat.terminal) : null;
  const talkWait = useMemo(
    () => ({ queued: heldNow, activity: compactingLine ?? (lastTool ? lastTool.label || lastTool.name : null) }),
    [heldNow, lastTool, compactingLine],
  );

  // Speak a finished reply: the watcher arms while the sent turn runs and
  // fires exactly once when the chat settles with a new assistant turn.
  const replyWatcher = useRef(createReplyWatcher());
  const tabWorks = !!(chat.terminal?.active || chat.terminal?.waiting || chat.question);
  useEffect(() => {
    if (conversation.state === 'idle' && tabTalk.active()) tabTalk.stop();
    if (conversation.adding || holding.current) return; // answers wait until he has said it
    if (saidInTab.current) {
      if (conversation.state !== 'waitingReply') return;
      for (let e = tabTalk.next(); e; e = tabTalk.next()) {
        trace('talk.answer', { text: e.text, last: e.last, reply: e.reply.slice(0, 80) });
        const words = e.text || (e.reply ? speechForReply(e.reply, 0) : '');
        if (e.last) {
          saidInTab.current = null;
          conversation.notifyReply(words);
          return;
        }
        conversation.announce(words); // and wait for the answer to the rest
      }
      if (tabTalk.active()) return;
      const said = replyInTab(chat.turns, saidInTab.current, tabWorks || busy);
      if (said) {
        saidInTab.current = null;
        conversation.notifyReply(said);
      }
      return;
    }
    const latestAssistant = chat.turns.find((t) => t.role === 'assistant');
    const speech = replyWatcher.current.update({
      waiting: conversation.state === 'waitingReply',
      busy,
      latestAssistantText: latestAssistant?.text ?? null,
      toolCount: latestAssistant?.tool_calls ?? 0,
      schemaSpeech: chat.speech,
    });
    if (speech) conversation.notifyReply(speech);
  }, [conversation, busy, tabWorks, chat.turns, chat.speech, heardTalk, tabTalk]);

  // Inverted list → contentOffset.y 0 is the visual bottom. Tracked so the
  // "new reply" pill only shows while reading older turns during a stream.
  const listRef = useRef<FlatList<Turn>>(null);
  const [awayFromBottom, setAwayFromBottom] = useState(false);
  const showJumpPill = awayFromBottom && (chat.sending || chat.live);
  const onListScroll = useCallback(
    (e: NativeSyntheticEvent<NativeScrollEvent>) => setAwayFromBottom(e.nativeEvent.contentOffset.y > 80),
    [],
  );
  const renderTurn = useCallback<ListRenderItem<Turn>>(
    ({ item }) => <TurnRow turn={item} onPathPress={onOpenFiles} />,
    [onOpenFiles],
  );
  const liveReply = useMemo<LiveReply>(
    () => ({ active: chat.sending || chat.live, text: chat.streamText, tools: chat.streamTools }),
    [chat.sending, chat.live, chat.streamText, chat.streamTools],
  );
  const hasTurns = chat.turns.length > 0;
  const listFooter = useMemo(
    () =>
      chat.loadingMore ? (
        <NeonSpinner color={colors.accent} style={styles.olderSpinner} />
      ) : !chat.hasMore && hasTurns ? (
        <Text style={styles.topMarker}>— start of conversation —</Text>
      ) : null,
    [chat.loadingMore, chat.hasMore, hasTurns],
  );

  return (
    <SafeAreaView style={styles.screen}>
      {/* The title gets the full width on its own row; the buttons share
          the row below with the folder and message count. */}
      <Text style={styles.headerTitle} numberOfLines={2} testID="chat-title">
        {session.title}
      </Text>
      <View style={styles.header}>
        <GlassIconButton name="chevron-back" onPress={onBack} size={40} testID="chat-back" label="Back" />
        <View style={styles.headerInfo}>
          <Text style={styles.subheader} numberOfLines={1} ellipsizeMode="head">
            {session.project} · {session.message_count} msgs
          </Text>
          <View style={styles.chips}>
            {chat.syncedSupported ? (
              <ChatModePicker
                mode={chat.chatMode}
                connectors={chat.connectors}
                onPick={chat.setChatMode}
                onConnectors={chat.setConnectors}
                auto={chat.auto}
                onAuto={chat.setAuto}
              />
            ) : null}
            {chat.model ? (
              <ModelPicker
                current={chat.model.current}
                next={synced ? null : chat.model.next}
                locked={synced}
                note={
                  synced
                    ? 'In Synced, the Mac tab answers with its own model. Change it in the tab, or send /model with a name.'
                    : 'Used from the next message; a reply already running keeps its model. The first message after a switch uses more of your limit, since the new model reads the whole chat again.'
                }
                onPick={(m) => chat.pickModel(m.id)}
              />
            ) : null}
          </View>
        </View>
        <GlassIconButton
          name="refresh"
          onPress={chat.refresh}
          disabled={chat.loading}
          busy={chat.refreshing}
          size={40}
          testID="chat-refresh"
          label="Refresh"
        />
        <GlassIconButton
          name="desktop-outline"
          onPress={() => void mac.open(session.session_id)}
          disabled={mac.opening}
          busy={mac.opening}
          size={40}
          testID="chat-open-on-mac"
          label="Open on Mac"
        />
        {onOpenFiles ? (
          <GlassIconButton
            name="folder-outline"
            onPress={() => onOpenFiles(null)}
            size={40}
            testID="chat-files"
            label="Files"
          />
        ) : null}
      </View>

      {chat.loading ? (
        // Blank while the phone's copy is read (a few ms), so a cached chat
        // never flashes the spinner; the spinner only waits on the Mac.
        <View style={styles.center}>
          {chat.restoring ? null : (
            <>
              <NeonSpinner color={colors.accent} />
              <Text style={styles.dim}>Loading conversation…</Text>
            </>
          )}
        </View>
      ) : chat.error ? (
        <View style={styles.center}>
          <Text style={styles.errorTitle}>Couldn’t load</Text>
          <Text style={styles.errorMsg}>{chat.error}</Text>
        </View>
      ) : (
        <View style={styles.listWrap}>
          <LiveReplyContext.Provider value={liveReply}>
            <FlatList
              ref={listRef}
              testID="chat-list"
              data={chat.turns}
              inverted
              keyExtractor={keyOfTurn}
              renderItem={renderTurn}
              contentContainerStyle={styles.listContent}
              maintainVisibleContentPosition={KEEP_POSITION}
              onScroll={onListScroll}
              scrollEventThrottle={100}
              // Inverted list → the header renders at the visual BOTTOM,
              // below the just-sent user turn, which is exactly where the
              // live reply should stream in. Set only while a reply streams,
              // as before 1.13.0, so the list changes when a stream starts
              // or ends, never per chunk.
              ListHeaderComponent={liveReply.active ? LiveReplyHeader : null}
              onEndReached={chat.loadOlder}
              onEndReachedThreshold={0.4}
              ListFooterComponent={listFooter}
            />
          </LiveReplyContext.Provider>
          {showJumpPill ? (
            <Pressable
              testID="jump-to-latest"
              style={styles.jumpPill}
              onPress={() => listRef.current?.scrollToOffset({ offset: 0, animated: true })}
            >
              <Ionicons name="arrow-down" size={13} color={colors.accent} />
              <Text style={styles.jumpPillText}>new reply</Text>
            </Pressable>
          ) : null}
        </View>
      )}

      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ChatStatusBar
          queued={chat.queued}
          sending={chat.sending}
          syncing={chat.syncing}
          live={chat.live}
          offline={chat.offline}
          streaming={!!chat.streamText}
          sendError={chat.sendError ?? pickError}
          held={chat.held}
          heldBy={chat.heldBy}
          terminal={chat.terminal}
          showQueueList={false}
          typing={typing}
          tabScreen={chat.tabScreen}
          question={chat.question}
          onAnswer={answerTab}
          auto={!!chat.auto?.on}
        />
        <QueueTray
          steers={chat.steers}
          items={chat.queueItems}
          paused={chat.paused}
          lastDeleted={chat.lastDeleted}
          notice={chat.notice}
          onSendNow={(id) => confirmPastTerminal(() => void chat.sendNow(id))}
          onSendAllNow={() => confirmPastTerminal(() => void chat.sendAllNow())}
          onDelete={(id) => void chat.deleteQueued(id)}
          onEdit={editQueued}
          onUndo={() => void chat.undoDelete()}
          onRunQueue={() => void chat.resumeQueue()}
        />
        {conversation.active ? (
          <ConversationPill
            state={conversation.state}
            transcript={conversation.transcript}
            heard={conversation.heard}
            level={conversation.level}
            caption={conversation.caption}
            captionAt={conversation.captionAt}
            wait={talkWait}
            confirmMs={CONFIRM_WINDOW_MS}
            onCancel={conversation.cancel}
            onSendNow={conversation.sendNow}
            adding={conversation.adding}
            onAddMore={conversation.addMore}
            onDropAdding={conversation.dropAdding}
            onStopWork={conversation.stopWork}
            watching={conversation.watching}
            engines={engines}
            onInterrupt={conversation.interrupt}
            onExit={conversation.toggle}
          />
        ) : (
          <Composer
            draft={draft}
            onChangeDraft={setDraft}
            attachments={images.attachments}
            files={images.files}
            onPickImages={() => {
              setPickError(null);
              void images.pick();
            }}
            onPickFiles={() => {
              setPickError(null);
              void images.pickFiles();
            }}
            onRemoveAttachment={images.remove}
            onRemoveFile={images.removeFile}
            canAttachImages={images.attachments.length < MAX_IMAGES}
            canAttachFiles={images.files.length < MAX_FILES}
            busy={busy}
            mode={mode}
            onModeChange={setMode}
            nowAvailable={synced ? !!chat.terminal?.active : turnRunning && !chat.terminal?.active}
            nowReason={nowReason}
            running={turnRunning || !!chat.terminal?.active}
            onStop={() => void chat.stop()}
            voiceStatus={voice.status}
            onMicPress={() => {
              setPickError(null);
              voice.toggle();
            }}
            onConversationPress={() => {
              setPickError(null);
              conversation.toggle();
            }}
            onSend={handleSend}
          />
        )}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  headerTitle: {
    ...neon.text,
    color: colors.textPrimary,
    fontSize: font.title,
    fontWeight: '600',
    paddingHorizontal: space.md,
    paddingTop: space.xs,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    paddingHorizontal: space.md,
    paddingTop: space.xs,
    paddingBottom: space.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.divider,
  },
  headerInfo: { flex: 1, gap: 3 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  subheader: { color: colors.textFaint, fontSize: font.tiny, fontFamily: mono },
  listWrap: { flex: 1 },
  listContent: { paddingHorizontal: space.md, paddingVertical: space.md },
  jumpPill: {
    position: 'absolute',
    bottom: 10,
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.accentLine,
    backgroundColor: colors.floating,
    ...neon.edge,
  },
  jumpPillText: { color: colors.accent, fontSize: font.tiny, fontFamily: mono },
  olderSpinner: { marginVertical: 16 },
  topMarker: { color: colors.textFaint, fontSize: font.tiny, fontFamily: mono, textAlign: 'center', marginVertical: space.lg },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32, gap: space.sm },
  dim: { color: colors.textDim, fontSize: font.meta },
  errorTitle: { color: colors.error, fontSize: font.title, fontWeight: '600' },
  errorMsg: { color: colors.textBody, fontSize: font.meta, textAlign: 'center' },
});
