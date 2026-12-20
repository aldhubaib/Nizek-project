import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from "react-native";
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { GlassView } from "expo-glass-effect";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useQueryClient } from "@tanstack/react-query";
import * as Clipboard from "expo-clipboard";
import * as Haptics from "expo-haptics";
import { Ionicons } from "@expo/vector-icons";
import { colors, radius, space, type } from "@/theme";
import { formatDayChip } from "@/lib/format";
import type { Attachment, InboxThread, Message } from "@/lib/types";
import { INBOX_QUERY_KEY, useInboxUnreadTotal } from "@/features/inbox/useInbox";
import { useThread, localAttachment } from "@/features/thread/useThread";
import { buildItems, type ListItem } from "@/features/thread/buildItems";
import { MessageBubble, previewOf } from "@/features/thread/MessageBubble";
import { SwipeToReply } from "@/features/thread/SwipeToReply";
import { SystemCard, cardFor, isCardMessage } from "@/features/thread/SystemCard";
import { Composer, type ComposerMode } from "@/features/thread/Composer";
import { KeyboardDock } from "@/features/thread/KeyboardDock";
import { ChatHeader, DockShade, HEADER_ROW } from "@/features/thread/ChatHeader";
import { MatchBar, useChatSearch } from "@/features/thread/ThreadSearch";
import { MessageActions, type DeleteScope, type MessageAction } from "@/features/thread/MessageActions";
import { ReactionSheet } from "@/features/thread/ReactionSheet";
import { MessageInfoModal } from "@/features/thread/MessageInfoModal";
import type { HeldMessage } from "@/features/thread/held-message";
import { MediaViewer, type MediaOpen } from "@/features/thread/MediaViewer";
import { EmptyState, LoadingState } from "@/components/EmptyState";
import { Sheet, SheetItem, SheetSeparator } from "@/components/Sheet";
import { liquidGlass } from "@/components/liquid-glass";
import { useIsClient, useMe } from "@/features/session/me";
import { formatCardShareText, shareAttachment, shareText } from "@/features/share/export";
import { useStagedShareDraft } from "@/features/share/draft-handoff";
import { isVideoAttachment } from "@/features/thread/cards";
import { forwardPayloadOf } from "@/features/thread/forward-payload";
import { stageForwardPayload } from "@/features/thread/forward-handoff";
import { isVoiceAttachment, unplayableHere } from "@/features/voice/VoiceMessage";
import { useVoiceActions, type QueueItem } from "@/features/voice/playback";
import { useVoiceBarInset } from "@/features/voice/VoiceMiniPlayer";

/** Height of the floating capsule, so the last message and the jump button clear it. */
const COMPOSER_PILL = 48;
/** How long the scrolling date stays up after the finger stops. */
const DATE_IDLE_MS = 1000;
const VIEWABILITY = { itemVisiblePercentThreshold: 30 };
const NOOP = () => {};
const rowKeyOf = (it: ListItem) => (it.type === "message" ? it.rowKey : it.key);

function dayLabel(item: ListItem): string {
  if (item.type === "day") return item.label;
  if (item.type === "message" || item.type === "card" || item.type === "activity") {
    return formatDayChip(item.message.createdAt);
  }
  if (item.type === "pending") return formatDayChip(item.item.createdAt);
  return "";
}

export default function ChatScreen() {
  const { threadId, messageId: messageParam } = useLocalSearchParams<{
    threadId: string;
    messageId?: string;
  }>();
  const messageId = Array.isArray(messageParam) ? messageParam[0] : messageParam;
  const insets = useSafeAreaInsets();
  // The list is translated by the same amount as the composer, so its bottom
  // edge stays on the composer and never sits under the keyboard.
  const [composerHeight, setComposerHeight] = useState(COMPOSER_PILL);
  const onComposerHeight = useCallback((h: number) => {
    const next = Math.max(COMPOSER_PILL, Math.round(h));
    setComposerHeight((prev) => (prev === next ? prev : next));
  }, []);
  const router = useRouter();
  const queryClient = useQueryClient();
  const inboxUnread = useInboxUnreadTotal();
  const isClient = useIsClient();
  const me = useMe();
  const t = useThread(threadId, messageId);
  const [reactionMessage, setReactionMessage] = useState<Message | null>(null);
  const incomingDraft = useStagedShareDraft(threadId);

  // Keep list renderItem free of `t` / typing so a typing tick only paints the header.
  const byIdRef = useRef(t.byId);
  const reactRef = useRef(t.react);
  const discardRef = useRef(t.discard);
  const retryRef = useRef(t.retry);
  useLayoutEffect(() => {
    byIdRef.current = t.byId;
    reactRef.current = t.react;
    discardRef.current = t.discard;
    retryRef.current = t.retry;
  }, [t.byId, t.react, t.discard, t.retry]);
  const memberId = t.memberId;

  const listRef = useRef<FlatList<ListItem>>(null);
  // At the latest message. A send snaps there; it does not glide.
  const stickRef = useRef(!messageId);
  const forceSnap = useRef(false);
  const scrolledTo = useRef<string | null>(null);
  // Composer context (reply / edit) is per thread; a different thread starts clean.
  const [modeState, setModeState] = useState<{ threadId: string; mode: ComposerMode }>({
    threadId,
    mode: { kind: "new", replyTo: null },
  });
  const mode: ComposerMode = modeState.threadId === threadId ? modeState.mode : { kind: "new", replyTo: null };
  const setMode = useCallback((m: ComposerMode) => setModeState({ threadId, mode: m }), [threadId]);
  const [actionTarget, setActionTarget] = useState<HeldMessage | null>(null);
  const [infoMessageId, setInfoMessageId] = useState<string | null>(null);
  const [sharePicker, setSharePicker] = useState<{ text: string; attachments: Attachment[] } | null>(null);
  const [openedAt, setOpenedAt] = useState(0);
  const [toast, setToast] = useState<string | null>(null);
  const [viewer, setViewer] = useState<MediaOpen | null>(null);
  const [highlightId, setHighlightId] = useState<string | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const seekId = useRef<string | null>(null);
  const seekQuiet = useRef(false);
  const [seekTick, setSeekTick] = useState(0);
  const [awayFromBottom, setAwayFromBottom] = useState(false);
  const [scrollDate, setScrollDate] = useState("");
  const [dateOn, setDateOn] = useState(false);
  const dateTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dragging = useRef(false);
  const showJump = !searchOpen && (awayFromBottom || t.newBelow > 0 || t.anchored);
  const jumpOpacity = useSharedValue(showJump ? 1 : 0);
  useEffect(() => {
    jumpOpacity.value = withTiming(showJump ? 1 : 0, { duration: 180 });
  }, [showJump, jumpOpacity]);
  const jumpFade = useAnimatedStyle(() => ({ opacity: jumpOpacity.value }));
  const dateOpacity = useSharedValue(0);
  useEffect(() => {
    dateOpacity.value = withTiming(dateOn && scrollDate ? 1 : 0, { duration: 200 });
  }, [dateOn, scrollDate, dateOpacity]);
  const dateFade = useAnimatedStyle(() => ({ opacity: dateOpacity.value }));

  // Title straight from the chat list so the header never flashes empty.
  const inboxRow = queryClient.getQueryData<InboxThread[]>(INBOX_QUERY_KEY)?.find((x) => x.id === threadId);
  const title = t.meta?.title ?? inboxRow?.name ?? "";

  const isGroup = t.meta ? t.meta.kind !== "direct" : false;
  const items = useMemo(
    () =>
      buildItems({
        messages: t.messages,
        outbox: t.outbox,
        rowKeys: t.rowKeys,
        memberId: t.memberId,
        isGroup,
        peerReads: t.peerReads,
        peerDeliveries: t.peerDeliveries,
        peerCount: t.meta?.peerMemberIds.length ?? 0,
        unreadMarker: t.unreadMarker,
      }),
    [t.messages, t.outbox, t.rowKeys, t.memberId, isGroup, t.peerReads, t.peerDeliveries, t.meta, t.unreadMarker],
  );

  // Voice notes in chat order, so a finished note rolls into the next one (Telegram).
  const voice = useVoiceActions();
  const voiceBarInset = useVoiceBarInset(threadId);
  const voiceQueueRef = useRef<QueueItem[]>([]);
  useEffect(() => {
    voiceQueueRef.current = t.messages.flatMap((m) =>
      m.attachments
        .filter((a) => isVoiceAttachment(a) && !unplayableHere(a))
        .map((a) => ({
          url: a.url,
          durationMs: a.durationMs ?? null,
          meta: {
            threadId,
            threadTitle: title,
            isGroup,
            messageId: m.id,
            senderName: m.authorId === t.memberId ? "You" : m.authorName,
          },
        })),
    );
  }, [t.messages, t.memberId, threadId, title, isGroup]);
  useEffect(() => voice?.registerQueue({ items: () => voiceQueueRef.current }), [voice]);

  const typingNames = useMemo(
    () => t.typing.map((id) => t.meta?.memberNames[id] ?? "Someone"),
    [t.typing, t.meta],
  );

  // Who can we reply to? Reply-only rooms allow replies but not new posts.
  const canReply = Boolean(t.meta && !t.meta.inactive && !t.meta.readOnly);
  // Inside a task's own chat the "Task · T-001" chip would only repeat the header.
  const showTaskRef = !t.meta?.target.taskId;

  // Unread @mentions, oldest first. Ones already scrolled past stay gone for this visit.
  const [mentionVisit, setMentionVisit] = useState(() => ({
    threadId,
    openedAt: new Date().toISOString(),
    dismissed: [] as string[],
  }));
  if (mentionVisit.threadId !== threadId) {
    setMentionVisit({ threadId, openedAt: new Date().toISOString(), dismissed: [] });
  }
  const mentionQueue = useMemo(() => {
    const dismissed = new Set(mentionVisit.dismissed);
    const fromServer = (t.mentionIds ?? []).filter((id) => !dismissed.has(id));
    const have = new Set(fromServer);
    const mine = me.user.name.trim().toLowerCase();
    const live: string[] = [];
    for (const m of t.messages) {
      if (have.has(m.id) || dismissed.has(m.id)) continue;
      if (m.authorId === t.memberId || m.createdAt <= mentionVisit.openedAt) continue;
      const tagsMe = m.mentions.some((name) => {
        const value = name.trim().toLowerCase();
        return value === "all" || (mine.length > 0 && value === mine);
      });
      if (tagsMe) live.push(m.id);
    }
    return [...fromServer, ...live];
  }, [mentionVisit, t.mentionIds, t.messages, t.memberId, me.user.name]);
  const mentionQueueRef = useRef(mentionQueue);
  useEffect(() => {
    mentionQueueRef.current = mentionQueue;
  }, [mentionQueue]);

  // ── Scrolling ──────────────────────────────────────────────────────────────
  const revealDate = useCallback(() => {
    setDateOn(true);
    if (dateTimer.current) clearTimeout(dateTimer.current);
    dateTimer.current = setTimeout(() => setDateOn(false), DATE_IDLE_MS);
  }, []);

  useEffect(
    () => () => {
      if (dateTimer.current) clearTimeout(dateTimer.current);
    },
    [],
  );

  const onViewableItemsChanged = useCallback(
    ({ viewableItems }: { viewableItems: { index?: number | null; item?: ListItem | null }[] }) => {
      const ranked = viewableItems.filter((token) => token.index != null && token.item);
      ranked.sort((a, b) => (b.index ?? 0) - (a.index ?? 0));
      for (const token of ranked) {
        if (!token.item) continue;
        const label = dayLabel(token.item);
        if (!label) continue;
        setScrollDate((prev) => (prev === label ? prev : label));
        break;
      }
      const visible = new Set<string>();
      for (const token of viewableItems) {
        const item = token.item;
        if (item && (item.type === "message" || item.type === "card")) visible.add(item.key);
      }
      if (visible.size === 0) return;
      setMentionVisit((prev) => {
        const dismissed = new Set(prev.dismissed);
        let changed = false;
        for (const id of mentionQueueRef.current) {
          if (!visible.has(id) || dismissed.has(id)) continue;
          dismissed.add(id);
          changed = true;
        }
        return changed ? { ...prev, dismissed: [...dismissed] } : prev;
      });
    },
    [],
  );

  const onScroll = useCallback(
    (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      const y = e.nativeEvent.contentOffset.y;
      stickRef.current = y < 48;
      const away = y > 240;
      setAwayFromBottom((prev) => (prev === away ? prev : away));
      if (!away && t.newBelow > 0) t.clearNewBelow();
      if (dragging.current) revealDate();
    },
    [t, revealDate],
  );

  const onScrollBeginDrag = useCallback(() => {
    dragging.current = true;
    revealDate();
  }, [revealDate]);

  const onScrollEndDrag = useCallback((e: NativeSyntheticEvent<NativeScrollEvent>) => {
    if (Math.abs(e.nativeEvent.velocity?.y ?? 0) < 0.1) dragging.current = false;
  }, []);

  const onMomentumScrollBegin = useCallback(() => {
    dragging.current = true;
  }, []);

  const onMomentumScrollEnd = useCallback(() => {
    dragging.current = false;
  }, []);

  const newestKey = items[0] ? rowKeyOf(items[0]) : "";
  useLayoutEffect(() => {
    const should = forceSnap.current || stickRef.current;
    forceSnap.current = false;
    if (!should || !newestKey) return;
    const snap = () => listRef.current?.scrollToOffset({ offset: 0, animated: false });
    snap();
    const frame = requestAnimationFrame(snap);
    return () => cancelAnimationFrame(frame);
  }, [newestKey]);

  const scrollToBottom = useCallback(() => {
    listRef.current?.scrollToOffset({ offset: 0, animated: true });
    t.clearNewBelow();
  }, [t]);

  useEffect(() => {
    if (!messageId || t.loading || scrolledTo.current === messageId) return;
    const index = items.findIndex((it) => it.key === messageId);
    if (index < 0) return;
    scrolledTo.current = messageId;
    const timer = setTimeout(() => {
      listRef.current?.scrollToIndex({ index, animated: false, viewPosition: 0.5 });
      setHighlightId(messageId);
    }, 60);
    const clear = setTimeout(() => setHighlightId((cur) => (cur === messageId ? null : cur)), 1700);
    return () => {
      clearTimeout(timer);
      clearTimeout(clear);
    };
  }, [messageId, t.loading, items]);

  useEffect(() => {
    const id = seekId.current;
    if (!id) return;
    const index = items.findIndex((it) => it.key === id);
    if (index < 0) return;
    seekId.current = null;
    const quiet = seekQuiet.current;
    seekQuiet.current = false;
    const timer = setTimeout(() => {
      listRef.current?.scrollToIndex({ index, animated: true, viewPosition: quiet ? 0.65 : 0.5 });
      if (!quiet) setHighlightId(id);
    }, 80);
    const clear = setTimeout(() => {
      if (!quiet) setHighlightId((cur) => (cur === id ? null : cur));
    }, 1700);
    return () => {
      clearTimeout(timer);
      clearTimeout(clear);
    };
  }, [seekTick, items]);

  const focusMatch = useCallback(
    (id: string) => {
      const index = items.findIndex((it) => it.key === id);
      if (index >= 0) {
        listRef.current?.scrollToIndex({ index, animated: true, viewPosition: 0.65 });
        return;
      }
      seekQuiet.current = true;
      seekId.current = id;
      setSeekTick((n) => n + 1);
      t.openAround(id);
    },
    [items, t],
  );
  const search = useChatSearch(threadId, searchOpen, focusMatch);
  const searchQuery = searchOpen ? search.query.trim() : "";

  const jumpToMessage = useCallback(
    (id: string) => {
      const index = items.findIndex((it) => it.key === id);
      if (index === -1) {
        seekQuiet.current = false;
        seekId.current = id;
        setSeekTick((n) => n + 1);
        t.openAround(id);
        return;
      }
      listRef.current?.scrollToIndex({ index, animated: true, viewPosition: 0.5 });
      setHighlightId(id);
      setTimeout(() => setHighlightId((cur) => (cur === id ? null : cur)), 1600);
    },
    [items, t],
  );

  const jumpToMention = useCallback(() => {
    const id = mentionQueue[0];
    if (!id) return;
    setMentionVisit((prev) =>
      prev.dismissed.includes(id) ? prev : { ...prev, dismissed: [...prev.dismissed, id] },
    );
    jumpToMessage(id);
  }, [mentionQueue, jumpToMessage]);

  // ── Message actions ────────────────────────────────────────────────────────
  const openActions = useCallback((held: HeldMessage) => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    setOpenedAt(Date.now());
    setActionTarget(held);
  }, []);

  const showCopied = useCallback((text: string) => {
    setToast(text);
    setTimeout(() => setToast((cur) => (cur === text ? null : cur)), 1600);
  }, []);

  const exportAttachment = useCallback(
    (attachment: Attachment) => {
      setToast("Preparing share…");
      void shareAttachment(attachment)
        .then(
          () => setToast((cur) => (cur === "Preparing share…" ? null : cur)),
          (e: unknown) => {
            setToast((cur) => (cur === "Preparing share…" ? null : cur));
            Alert.alert("Couldn't share", e instanceof Error ? e.message : "Please try again.");
          },
        );
    },
    [],
  );

  const exportText = useCallback((text: string) => {
    void shareText(text).catch((e: unknown) => {
      Alert.alert("Couldn't share", e instanceof Error ? e.message : "Please try again.");
    });
  }, []);

  /** Swipe-to-reply and the "Reply" action both land here. */
  const startReply = useCallback(
    (m: Message) => {
      setMode({ kind: "new", replyTo: m });
    },
    [setMode],
  );

  /**
   * On iOS, presenting a native share sheet or another <Modal> on the same tick
   * that a React Native <Modal> starts dismissing is silently dropped by UIKit.
   */
  const afterModalDismiss = useCallback((fn: () => void) => {
    if (Platform.OS === "ios") {
      setTimeout(fn, 350);
    } else {
      fn();
    }
  }, []);

  const runAction = useCallback(
    (action: MessageAction) => {
      const m = actionTarget?.message;
      setActionTarget(null);
      if (!m) return;
      switch (action) {
        case "reply":
          setMode({ kind: "new", replyTo: m });
          break;
        case "copy": {
          const text = isCardMessage(m) ? previewOf(m) : m.body;
          void Clipboard.setStringAsync(text).then(
            (ok) => showCopied(ok ? "Copied" : "Couldn't copy"),
            () => showCopied("Couldn't copy"),
          );
          break;
        }
        case "share": {
          const card = isCardMessage(m) ? cardFor(m, { memberId: t.memberId, isClient }) : null;
          const text = card ? formatCardShareText(m, card) : m.body.trim();
          const attachments = m.attachments;
          if (attachments.length === 0) {
            if (text) afterModalDismiss(() => exportText(text));
          } else if (attachments.length === 1 && !text) {
            afterModalDismiss(() => exportAttachment(attachments[0]));
          } else {
            afterModalDismiss(() => setSharePicker({ text, attachments }));
          }
          break;
        }
        case "forward": {
          const payload = forwardPayloadOf(m);
          if (!payload) break;
          afterModalDismiss(() => {
            stageForwardPayload(payload);
            router.push("/forward");
          });
          break;
        }
        case "star":
          void t.toggleImportant(m.id);
          break;
        case "info":
          setInfoMessageId(m.id);
          break;
        case "edit":
          setMode({ kind: "edit", message: m });
          break;
      }
    },
    [actionTarget, t, isClient, setMode, showCopied, exportText, exportAttachment, afterModalDismiss, router],
  );

  const deleteHeld = useCallback(
    (scope: DeleteScope) => {
      const m = actionTarget?.message;
      setActionTarget(null);
      if (!m) return;
      void t.remove(m.id, scope).catch((e: unknown) => {
        Alert.alert("Couldn't delete", e instanceof Error ? e.message : "Please try again.");
      });
    },
    [actionTarget, t],
  );

  const reactFromSheet = useCallback(
    (emoji: string) => {
      const m = actionTarget?.message;
      setActionTarget(null);
      if (m) void t.react(m.id, emoji);
    },
    [actionTarget, t],
  );

  const onPendingPress = useCallback((localId: string, failed: boolean, error?: string) => {
    if (!failed) return;
    Alert.alert("Not sent", error ?? "Couldn't send this message.", [
      { text: "Delete", style: "destructive", onPress: () => discardRef.current(localId) },
      { text: "Try again", onPress: () => retryRef.current(localId) },
      { text: "Cancel", style: "cancel" },
    ]);
  }, []);

  const onPressReaction = useCallback((mm: Message) => {
    setReactionMessage(mm);
  }, []);

  const goBack = useCallback(() => {
    if (router.canGoBack()) router.back();
    else router.replace("/");
  }, [router]);

  // ── Rendering ──────────────────────────────────────────────────────────────
  // Deps intentionally omit `t` and typing — those change every typing tick.
  const renderItem = useCallback(
    ({ item }: { item: ListItem }) => {
      switch (item.type) {
        case "day":
          return (
            <View style={styles.chipRow}>
              <View style={styles.dateBadge}>
                <Text style={styles.chipText}>{item.label}</Text>
              </View>
            </View>
          );
        case "activity":
          return (
            <View style={styles.chipRow}>
              <View style={styles.dateBadge}>
                <Text style={styles.chipText}>{item.message.body}</Text>
              </View>
            </View>
          );
        case "unread":
          return (
            <View style={styles.unreadRow}>
              <Text style={styles.unreadText}>
                {item.count} unread message{item.count === 1 ? "" : "s"}
              </Text>
            </View>
          );
        case "card": {
          const m = item.message;
          const card = cardFor(m, { memberId, isClient });
          if (!card) {
            // A kind this app doesn't know yet: show it as a normal bubble.
            const outgoing = m.authorId === memberId;
            return (
              <SwipeToReply enabled={canReply} onReply={() => startReply(m)}>
                <MessageBubble
                  message={m}
                  outgoing={outgoing}
                  showAuthor={isGroup && !outgoing}
                  gutter={isGroup && !outgoing}
                  tail
                  replyTo={m.replyToId ? (t.byId.get(m.replyToId) ?? m.replyTo ?? null) : null}
                  receipt={null}
                  memberId={memberId}
                  showTaskRef={showTaskRef}
                  onLongPress={openActions}
                  onPressReply={jumpToMessage}
                  onPressReaction={onPressReaction}
                  onOpenMedia={setViewer}
                  find={searchQuery}
                  active={search.activeId === m.id}
                />
              </SwipeToReply>
            );
          }
          return (
            <View style={highlightId === m.id ? styles.highlight : undefined}>
              <SwipeToReply enabled={canReply} onReply={() => startReply(m)}>
                <SystemCard
                  message={m}
                  card={card}
                  memberId={memberId}
                  onLongPress={openActions}
                  onPressReaction={onPressReaction}
                  onOpenMedia={setViewer}
                />
              </SwipeToReply>
            </View>
          );
        }
        case "pending": {
          const o = item.item;
          const fake: Message = {
            id: o.localId,
            authorId: memberId,
            authorName: "You",
            authorImageUrl: null,
            body: o.body,
            createdAt: o.createdAt,
            replyToId: o.replyToId,
            attachments: o.files.map(localAttachment),
            reactions: [],
            kind: "message",
            task: null,
            mentions: [],
            important: false,
          };
          const bubble = (
            <MessageBubble
              message={fake}
              outgoing
              showAuthor={false}
              tail={item.tail}
              replyTo={o.replyToId ? (t.byId.get(o.replyToId) ?? null) : null}
              receipt={o.status === "failed" ? "failed" : "pending"}
              memberId={memberId}
              onLongPress={() => onPendingPress(o.localId, o.status === "failed", o.error)}
              onPressReply={jumpToMessage}
              onPressReaction={NOOP}
              onOpenMedia={setViewer}
              find={searchQuery}
              active={false}
            />
          );
          if (o.status === "failed") {
            return (
              <Pressable onPress={() => onPendingPress(o.localId, true, o.error)}>
                {bubble}
                <Text style={styles.failedText}>Not sent · tap for options</Text>
              </Pressable>
            );
          }
          // Same wrapper tree as `case "message"` so settling from pending to
          // sent updates the receipt icon in place without unmounting the bubble.
          return (
            <View>
              <SwipeToReply enabled={false} onReply={NOOP}>
                {bubble}
              </SwipeToReply>
            </View>
          );
        }
        case "message":
        default: {
          const m = item.message;
          const highlighted = highlightId === m.id;
          return (
            <View style={highlighted ? styles.highlight : undefined}>
              <SwipeToReply
                enabled={canReply}
                onReply={() => startReply(m)}
                onSwipeLeft={item.outgoing ? () => setInfoMessageId(m.id) : undefined}
              >
                <MessageBubble
                  message={m}
                  outgoing={item.outgoing}
                  showAuthor={item.showAuthor}
                  gutter={isGroup && !item.outgoing}
                  tail={item.tail}
                  replyTo={m.replyToId ? (t.byId.get(m.replyToId) ?? m.replyTo ?? null) : null}
                  receipt={item.receipt}
                  memberId={memberId}
                  showTaskRef={showTaskRef}
                  onLongPress={openActions}
                  onPressReply={jumpToMessage}
                  onPressReaction={onPressReaction}
                  onOpenMedia={setViewer}
                  find={searchQuery}
                  active={search.activeId === m.id}
                />
              </SwipeToReply>
            </View>
          );
        }
      }
    },
    [
      memberId,
      isGroup,
      isClient,
      showTaskRef,
      highlightId,
      openActions,
      jumpToMessage,
      onPendingPress,
      onPressReaction,
      canReply,
      startReply,
      searchQuery,
      search.activeId,
      t.byId,
    ],
  );

  return (
    <View style={styles.screen}>
      <View style={styles.body}>
        {t.loading ? (
          <LoadingState />
        ) : t.error ? (
          <EmptyState
            icon="alert-circle-outline"
            title="Couldn't open this chat"
            body={t.error}
            actionLabel="Try again"
            onAction={() => void t.reload()}
          />
        ) : (
          <View style={styles.listWrap}>
            <KeyboardDock closed={0} opened={insets.bottom - space.sm} style={styles.listLift}>
            {items.length === 0 ? (
              <View style={styles.emptyList}>
                <EmptyState icon="chatbubble-ellipses-outline" title="No messages yet" body="Say hello 👋" />
              </View>
            ) : (
            <FlatList
              ref={listRef}
              style={styles.list}
              data={items}
              inverted
              keyExtractor={rowKeyOf}
              renderItem={renderItem}
              onEndReached={() => void t.loadOlder()}
              onEndReachedThreshold={0.6}
              onScroll={onScroll}
              onScrollBeginDrag={onScrollBeginDrag}
              onScrollEndDrag={onScrollEndDrag}
              onMomentumScrollBegin={onMomentumScrollBegin}
              onMomentumScrollEnd={onMomentumScrollEnd}
              onViewableItemsChanged={onViewableItemsChanged}
              viewabilityConfig={VIEWABILITY}
              scrollEventThrottle={64}
              onScrollToIndexFailed={(info) => {
                listRef.current?.scrollToOffset({ offset: info.averageItemLength * info.index, animated: true });
                setTimeout(() => listRef.current?.scrollToIndex({ index: info.index, animated: true, viewPosition: 0.5 }), 250);
              }}
              ListFooterComponent={
                t.loadingOlder ? (
                  <View style={styles.olderSpinner}>
                    <ActivityIndicator color={colors.textSecondary} />
                  </View>
                ) : !t.hasMore && items.length > 0 ? (
                  <View style={styles.chipRow}>
                    <View style={styles.chip}>
                      <Ionicons name="lock-closed" size={11} color={colors.dateChipText} />
                      <Text style={styles.chipText}> Messages in this chat are only visible to its members.</Text>
                    </View>
                  </View>
                ) : undefined
              }
              contentContainerStyle={[
                styles.listContent,
                {
                  paddingTop: space.sm + composerHeight + insets.bottom,
                  paddingBottom: insets.top + HEADER_ROW + voiceBarInset,
                },
              ]}
              automaticallyAdjustKeyboardInsets={false}
              keyboardDismissMode="interactive"
              keyboardShouldPersistTaps="handled"
              // Keep the view still while older pages load. New messages snap
              // into place above; a slow animated scroll reads as a linear slide.
              maintainVisibleContentPosition={{ minIndexForVisible: 0 }}
              removeClippedSubviews={Platform.OS === "android"}
              initialNumToRender={20}
              maxToRenderPerBatch={12}
              windowSize={9}
            />
            )}
            </KeyboardDock>

            <KeyboardDock
              closed={-(insets.bottom + composerHeight + space.sm)}
              opened={-(composerHeight + space.sm * 2)}
              style={styles.fabDock}
              pointerEvents={showJump || mentionQueue.length > 0 ? "box-none" : "none"}
            >
              {mentionQueue.length > 0 ? (
                <MentionJumpButton count={mentionQueue.length} onPress={jumpToMention} />
              ) : null}
              <Animated.View style={jumpFade} pointerEvents={showJump ? "auto" : "none"}>
                <JumpButton
                  count={t.newBelow}
                  onPress={t.anchored ? t.jumpToLatest : scrollToBottom}
                />
              </Animated.View>
            </KeyboardDock>
            <Animated.View pointerEvents="none" style={[styles.dateFloat, { top: insets.top + HEADER_ROW + voiceBarInset }, dateFade]}>
              {scrollDate ? (
                <View style={styles.dateBadge}>
                  <Text style={styles.chipText}>{scrollDate}</Text>
                </View>
              ) : null}
            </Animated.View>
          </View>
        )}

        {t.meta ? (
          <KeyboardDock
            closed={-insets.bottom}
            opened={-space.sm}
            pointerEvents={searchOpen ? "none" : "box-none"}
            style={[styles.composerDock, searchOpen && styles.composerHidden]}
          >
          <DockShade extend={insets.bottom}>
          <Composer
            meta={t.meta}
            mode={mode}
            memberId={t.memberId}
            incomingDraft={incomingDraft}
            onHeight={onComposerHeight}
            onCancelMode={() => setMode({ kind: "new", replyTo: null })}
            onSend={({ text, mentions, files }) => {
              stickRef.current = true;
              forceSnap.current = true;
              t.send({ text, mentions, files, replyToId: mode.kind === "new" ? (mode.replyTo?.id ?? null) : null });
            }}
            onSaveEdit={t.edit}
            onTyping={t.notifyTyping}
          />
          </DockShade>
          </KeyboardDock>
        ) : null}
      </View>

      <ChatHeader
        meta={t.meta}
        title={title}
        typingNames={typingNames}
        inboxUnread={inboxUnread}
        onBack={goBack}
        onSearch={() => setSearchOpen(true)}
        onOpenInfo={() =>
          router.push({ pathname: "/chat-info/[threadId]", params: { threadId } })
        }
        searching={searchOpen}
        query={search.query}
        onQuery={search.setQuery}
        onCloseSearch={() => {
          setSearchOpen(false);
          search.setQuery("");
        }}
      />
      {searchOpen && search.query.trim().length >= 2 ? (
        <KeyboardDock closed={-insets.bottom} opened={-space.sm} style={styles.matchDock}>
          <DockShade extend={insets.bottom}>
          <MatchBar
            index={search.index}
            count={search.hits.length}
            busy={search.busy}
            onOlder={search.older}
            onNewer={search.newer}
          />
          </DockShade>
        </KeyboardDock>
      ) : null}

      <MessageActions
        target={actionTarget}
        memberId={t.memberId}
        canReply={canReply}
        openedAt={openedAt}
        onClose={() => setActionTarget(null)}
        onReact={reactFromSheet}
        onAction={runAction}
        onDelete={deleteHeld}
      />

      {(() => {
        const infoMsg = infoMessageId ? (t.byId.get(infoMessageId) ?? null) : null;
        return (
          <MessageInfoModal
            message={infoMsg}
            replyTo={infoMsg?.replyToId ? (t.byId.get(infoMsg.replyToId) ?? infoMsg.replyTo ?? null) : null}
            memberId={t.memberId}
            peerMemberIds={t.meta?.peerMemberIds ?? []}
            memberNames={t.meta?.memberNames ?? {}}
            memberAvatars={t.meta?.memberAvatars ?? {}}
            peerReads={t.peerReads}
            peerDeliveries={t.peerDeliveries}
            onClose={() => setInfoMessageId(null)}
          />
        );
      })()}
      {toast ? (
        <View pointerEvents="none" style={styles.toastWrap}>
          <View style={styles.toast}>
            <Text style={styles.toastText}>{toast}</Text>
          </View>
        </View>
      ) : null}
      <MediaViewer open={viewer} context={t.meta?.title ?? null} memberId={t.memberId} onClose={() => setViewer(null)} />
      <Sheet visible={Boolean(sharePicker)} onClose={() => setSharePicker(null)}>
        {sharePicker?.text ? (
          <>
            <SheetItem
              icon="chatbubble-outline"
              label="Share message text"
              onPress={() => {
                const text = sharePicker.text;
                setSharePicker(null);
                afterModalDismiss(() => exportText(text));
              }}
            />
            {sharePicker.attachments.length > 0 ? <SheetSeparator /> : null}
          </>
        ) : null}
        {sharePicker?.attachments.map((att) => (
          <SheetItem
            key={att.id}
            icon={
              att.isImage
                ? "image-outline"
                : isVideoAttachment(att)
                  ? "videocam-outline"
                  : isVoiceAttachment(att)
                    ? "mic-outline"
                    : "document-text-outline"
            }
            label={att.name || (att.isImage ? "Photo" : isVideoAttachment(att) ? "Video" : "File")}
            onPress={() => {
              setSharePicker(null);
              afterModalDismiss(() => exportAttachment(att));
            }}
          />
        ))}
      </Sheet>
      <ReactionSheet
        message={reactionMessage}
        memberId={memberId}
        memberNames={t.meta?.memberNames ?? {}}
        onClose={() => setReactionMessage(null)}
        onReact={(id, emoji) => void t.react(id, emoji)}
      />
    </View>
  );
}

function MentionJumpButton({ count, onPress }: { count: number; onPress: () => void }) {
  const label = count > 1 ? `${count} mentions` : "Mention";
  const body = (
    <Text style={styles.mentionGlyph}>@</Text>
  );
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={`Jump to ${label}`}>
      {liquidGlass() ? (
        <GlassView glassEffectStyle="regular" colorScheme="dark" isInteractive style={styles.fab}>
          {body}
        </GlassView>
      ) : (
        <View style={[styles.fab, styles.fabSolid]}>{body}</View>
      )}
      <View style={styles.fabBadge}>
        <Text style={styles.fabBadgeText}>{count > 99 ? "99+" : count}</Text>
      </View>
    </Pressable>
  );
}

function JumpButton({ count, onPress }: { count: number; onPress: () => void }) {
  const icon = <Ionicons name="chevron-down" size={18} color={colors.textPrimary} />;
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel="Scroll to latest">
      {liquidGlass() ? (
        <GlassView glassEffectStyle="regular" colorScheme="dark" isInteractive style={styles.fab}>
          {icon}
        </GlassView>
      ) : (
        <View style={[styles.fab, styles.fabSolid]}>{icon}</View>
      )}
      {count > 0 ? (
        <View style={styles.fabBadge}>
          <Text style={styles.fabBadgeText}>{count > 99 ? "99+" : count}</Text>
        </View>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.chatWallpaper },
  body: { flex: 1 },
  listWrap: { flex: 1 },
  listLift: { flex: 1 },
  list: { flex: 1 },
  listContent: { paddingVertical: space.sm },
  emptyList: { flex: 1 },
  chipRow: { alignItems: "center", marginVertical: space.sm },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: colors.dateChipBg,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.sm,
    maxWidth: "88%",
  },
  chipText: { ...type.footnote, color: colors.dateChipText, textAlign: "center" },
  unreadRow: {
    alignItems: "center",
    backgroundColor: colors.unreadChipBg,
    paddingVertical: 6,
    marginVertical: space.sm,
  },
  unreadText: { ...type.footnote, color: colors.textSecondary },
  olderSpinner: { paddingVertical: space.md },
  highlight: { backgroundColor: "rgba(10, 132, 255, 0.14)" },
  failedText: { ...type.caption, color: colors.danger, alignSelf: "flex-end", marginRight: space.md, marginBottom: 4 },
  composerDock: { position: "absolute", left: 0, right: 0, bottom: 0 },
  composerHidden: { opacity: 0 },
  matchDock: { position: "absolute", left: 0, right: 0, bottom: 0, zIndex: 6 },
  fabDock: {
    position: "absolute",
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    gap: space.sm,
  },
  mentionGlyph: { ...type.title, color: colors.primary },
  dateFloat: { position: "absolute", left: 0, right: 0, alignItems: "center" },
  dateBadge: {
    backgroundColor: colors.dateChipBg,
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: radius.pill,
  },
  fab: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  fabSolid: {
    backgroundColor: colors.surface,
    shadowColor: "#000",
    shadowOpacity: 0.4,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
    elevation: 4,
  },
  fabBadge: {
    position: "absolute",
    top: -6,
    right: -4,
    minWidth: 18,
    height: 18,
    paddingHorizontal: 5,
    borderRadius: 9,
    backgroundColor: colors.primary,
    alignItems: "center",
    justifyContent: "center",
  },
  fabBadgeText: { color: colors.primaryText, fontSize: 11, fontWeight: "700" },
  toastWrap: { position: "absolute", left: 0, right: 0, bottom: 120, alignItems: "center" },
  toast: {
    backgroundColor: colors.surfaceElevated,
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: radius.pill,
  },
  toastText: { ...type.footnote, color: colors.textPrimary },
});
