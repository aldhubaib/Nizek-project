import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useQueryClient } from "@tanstack/react-query";
import * as Clipboard from "expo-clipboard";
import * as Haptics from "expo-haptics";
import { Ionicons } from "@expo/vector-icons";
import { colors, radius, space, type } from "@/theme";
import type { Attachment, InboxThread, Message } from "@/lib/types";
import { INBOX_QUERY_KEY, useInboxUnreadTotal } from "@/features/inbox/useInbox";
import { useThread, localAttachment } from "@/features/thread/useThread";
import { buildItems, type ListItem } from "@/features/thread/buildItems";
import { MessageBubble, previewOf } from "@/features/thread/MessageBubble";
import { SwipeToReply } from "@/features/thread/SwipeToReply";
import { SystemCard, cardFor, isCardMessage } from "@/features/thread/SystemCard";
import { Composer, type ComposerMode } from "@/features/thread/Composer";
import { ChatHeader } from "@/features/thread/ChatHeader";
import { MessageActions, type ActionTarget, type MessageAction } from "@/features/thread/MessageActions";
import { ImageViewer, VideoViewer } from "@/features/thread/Attachments";
import { EmptyState, LoadingState } from "@/components/EmptyState";
import { useIsClient } from "@/features/session/me";

export default function ChatScreen() {
  const { threadId, messageId: messageParam } = useLocalSearchParams<{
    threadId: string;
    messageId?: string;
  }>();
  const messageId = Array.isArray(messageParam) ? messageParam[0] : messageParam;
  const router = useRouter();
  const queryClient = useQueryClient();
  const inboxUnread = useInboxUnreadTotal();
  const isClient = useIsClient();
  const t = useThread(threadId, messageId);

  const listRef = useRef<FlatList<ListItem>>(null);
  const scrolledTo = useRef<string | null>(null);
  // Composer context (reply / edit) is per thread; a different thread starts clean.
  const [modeState, setModeState] = useState<{ threadId: string; mode: ComposerMode }>({
    threadId,
    mode: { kind: "new", replyTo: null },
  });
  const mode: ComposerMode = modeState.threadId === threadId ? modeState.mode : { kind: "new", replyTo: null };
  const setMode = useCallback((m: ComposerMode) => setModeState({ threadId, mode: m }), [threadId]);
  const [actionTarget, setActionTarget] = useState<ActionTarget | null>(null);
  const [viewerImage, setViewerImage] = useState<Attachment | null>(null);
  const [viewerVideo, setViewerVideo] = useState<Attachment | null>(null);
  const [highlightId, setHighlightId] = useState<string | null>(null);
  const [awayFromBottom, setAwayFromBottom] = useState(false);

  // Title straight from the chat list so the header never flashes empty.
  const inboxRow = queryClient.getQueryData<InboxThread[]>(INBOX_QUERY_KEY)?.find((x) => x.id === threadId);
  const title = t.meta?.title ?? inboxRow?.name ?? "";

  const isGroup = t.meta ? t.meta.kind !== "direct" : false;
  const items = useMemo(
    () =>
      buildItems({
        messages: t.messages,
        outbox: t.outbox,
        memberId: t.memberId,
        isGroup,
        peerReads: t.peerReads,
        peerCount: t.meta?.peerMemberIds.length ?? 0,
        memberNames: t.meta?.memberNames ?? {},
        unreadMarker: t.unreadMarker,
      }),
    [t.messages, t.outbox, t.memberId, isGroup, t.peerReads, t.meta, t.unreadMarker],
  );

  const typingNames = useMemo(
    () => t.typing.map((id) => t.meta?.memberNames[id] ?? "Someone"),
    [t.typing, t.meta],
  );

  // Who can we reply to? Reply-only rooms allow replies but not new posts.
  const canReply = Boolean(t.meta && !t.meta.inactive && !t.meta.readOnly);
  // Inside a task's own chat the "Task · T-001" chip would only repeat the header.
  const showTaskRef = !t.meta?.target.taskId;

  // ── Scrolling ──────────────────────────────────────────────────────────────
  const onScroll = useCallback(
    (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      const y = e.nativeEvent.contentOffset.y;
      const away = y > 240;
      setAwayFromBottom((prev) => (prev === away ? prev : away));
      if (!away && t.newBelow > 0) t.clearNewBelow();
    },
    [t],
  );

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

  const jumpToMessage = useCallback(
    (id: string) => {
      const index = items.findIndex((it) => it.key === id);
      if (index === -1) {
        Alert.alert("Message not loaded", "Scroll up to load older messages and try again.");
        return;
      }
      listRef.current?.scrollToIndex({ index, animated: true, viewPosition: 0.5 });
      setHighlightId(id);
      setTimeout(() => setHighlightId((cur) => (cur === id ? null : cur)), 1600);
    },
    [items],
  );

  // ── Message actions ────────────────────────────────────────────────────────
  const openActions = useCallback((m: Message) => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    setActionTarget({ message: m, openedAt: Date.now() });
  }, []);

  /** Swipe-to-reply and the "Reply" action both land here. */
  const startReply = useCallback(
    (m: Message) => {
      setMode({ kind: "new", replyTo: m });
    },
    [setMode],
  );

  const runAction = useCallback(
    (action: MessageAction) => {
      const m = actionTarget?.message;
      setActionTarget(null);
      if (!m) return;
      switch (action) {
        case "reply":
          setMode({ kind: "new", replyTo: m });
          break;
        case "copy":
          // Cards copy their readable summary, not the encoded payload.
          void Clipboard.setStringAsync(isCardMessage(m) ? previewOf(m) : m.body);
          break;
        case "star":
          void t.toggleImportant(m.id);
          break;
        case "edit":
          setMode({ kind: "edit", message: m });
          break;
        case "delete":
          Alert.alert("Delete message?", "This removes it for everyone in the chat.", [
            { text: "Cancel", style: "cancel" },
            {
              text: "Delete",
              style: "destructive",
              onPress: () =>
                void t.remove(m.id).catch((e: unknown) => {
                  Alert.alert("Couldn't delete", e instanceof Error ? e.message : "Please try again.");
                }),
            },
          ]);
          break;
      }
    },
    [actionTarget, t, setMode],
  );

  const reactFromSheet = useCallback(
    (emoji: string) => {
      const m = actionTarget?.message;
      setActionTarget(null);
      if (m) void t.react(m.id, emoji);
    },
    [actionTarget, t],
  );

  const onPendingPress = useCallback(
    (localId: string, failed: boolean, error?: string) => {
      if (!failed) return;
      Alert.alert("Not sent", error ?? "Couldn't send this message.", [
        { text: "Delete", style: "destructive", onPress: () => t.discard(localId) },
        { text: "Try again", onPress: () => t.retry(localId) },
        { text: "Cancel", style: "cancel" },
      ]);
    },
    [t],
  );

  const goBack = useCallback(() => {
    if (router.canGoBack()) router.back();
    else router.replace("/");
  }, [router]);

  // ── Rendering ──────────────────────────────────────────────────────────────
  const renderItem = useCallback(
    ({ item }: { item: ListItem }) => {
      switch (item.type) {
        case "day":
          return (
            <View style={styles.chipRow}>
              <View style={styles.chip}>
                <Text style={styles.chipText}>{item.label}</Text>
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
          const card = cardFor(m, { memberId: t.memberId, isClient });
          if (!card) {
            // A kind this app doesn't know yet: show it as a normal bubble.
            const outgoing = m.authorId === t.memberId;
            return (
              <SwipeToReply enabled={canReply} onReply={() => startReply(m)}>
                <MessageBubble
                  message={m}
                  outgoing={outgoing}
                  showAuthor={isGroup && !outgoing}
                  tail
                  replyTo={m.replyToId ? (t.byId.get(m.replyToId) ?? null) : null}
                  receipt={null}
                  seenBy={null}
                  memberId={t.memberId}
                  showTaskRef={showTaskRef}
                  onLongPress={openActions}
                  onPressReply={jumpToMessage}
                  onPressReaction={(mm, e) => void t.react(mm.id, e)}
                  onOpenImage={setViewerImage}
                  onOpenVideo={setViewerVideo}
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
                  memberId={t.memberId}
                  onLongPress={openActions}
                  onPressReaction={(mm, e) => void t.react(mm.id, e)}
                  onOpenImage={setViewerImage}
                  onOpenVideo={setViewerVideo}
                />
              </SwipeToReply>
            </View>
          );
        }
        case "pending": {
          const o = item.item;
          const fake: Message = {
            id: o.localId,
            authorId: t.memberId,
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
          return (
            <Pressable onPress={() => onPendingPress(o.localId, o.status === "failed", o.error)}>
              <MessageBubble
                message={fake}
                outgoing
                showAuthor={false}
                tail={item.tail}
                replyTo={o.replyToId ? (t.byId.get(o.replyToId) ?? null) : null}
                receipt={o.status === "failed" ? "failed" : "pending"}
                seenBy={null}
                memberId={t.memberId}
                onLongPress={() => onPendingPress(o.localId, o.status === "failed", o.error)}
                onPressReply={jumpToMessage}
                onPressReaction={() => {}}
                onOpenImage={setViewerImage}
                onOpenVideo={setViewerVideo}
              />
              {o.status === "failed" ? <Text style={styles.failedText}>Not sent · tap for options</Text> : null}
            </Pressable>
          );
        }
        case "message":
        default: {
          const m = item.message;
          const highlighted = highlightId === m.id;
          return (
            <View style={highlighted ? styles.highlight : undefined}>
              <SwipeToReply enabled={canReply} onReply={() => startReply(m)}>
                <MessageBubble
                  message={m}
                  outgoing={item.outgoing}
                  showAuthor={item.showAuthor}
                  tail={item.tail}
                  replyTo={m.replyToId ? (t.byId.get(m.replyToId) ?? null) : null}
                  receipt={item.receipt}
                  seenBy={item.seenBy}
                  memberId={t.memberId}
                  showTaskRef={showTaskRef}
                  onLongPress={openActions}
                  onPressReply={jumpToMessage}
                  onPressReaction={(mm, e) => void t.react(mm.id, e)}
                  onOpenImage={setViewerImage}
                  onOpenVideo={setViewerVideo}
                />
              </SwipeToReply>
            </View>
          );
        }
      }
    },
    [t, isGroup, isClient, showTaskRef, highlightId, openActions, jumpToMessage, onPendingPress, canReply, startReply],
  );

  return (
    <KeyboardAvoidingView
      style={styles.screen}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <ChatHeader meta={t.meta} title={title} typingNames={typingNames} inboxUnread={inboxUnread} onBack={goBack} />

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
            <FlatList
              ref={listRef}
              data={items}
              inverted
              keyExtractor={(it) => it.key}
              renderItem={renderItem}
              onEndReached={() => void t.loadOlder()}
              onEndReachedThreshold={0.6}
              onScroll={onScroll}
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
              ListEmptyComponent={
                <View style={styles.emptyInverted}>
                  <EmptyState icon="chatbubble-ellipses-outline" title="No messages yet" body="Say hello 👋" />
                </View>
              }
              contentContainerStyle={items.length === 0 ? styles.emptyList : styles.listContent}
              keyboardDismissMode="interactive"
              keyboardShouldPersistTaps="handled"
              // Keep the view still while older pages load above; follow new
              // messages when already (nearly) at the bottom.
              maintainVisibleContentPosition={{ minIndexForVisible: 0, autoscrollToTopThreshold: 120 }}
              removeClippedSubviews={Platform.OS === "android"}
              initialNumToRender={20}
              maxToRenderPerBatch={12}
              windowSize={9}
            />

            {awayFromBottom || t.newBelow > 0 || t.anchored ? (
              <Pressable
                onPress={t.anchored ? t.jumpToLatest : scrollToBottom}
                style={styles.fab}
                accessibilityRole="button"
                accessibilityLabel="Scroll to latest"
              >
                <Ionicons name="chevron-down" size={22} color={colors.textPrimary} />
                {t.newBelow > 0 ? (
                  <View style={styles.fabBadge}>
                    <Text style={styles.fabBadgeText}>{t.newBelow > 99 ? "99+" : t.newBelow}</Text>
                  </View>
                ) : null}
              </Pressable>
            ) : null}
          </View>
        )}

        {t.meta ? (
          <Composer
            meta={t.meta}
            mode={mode}
            memberId={t.memberId}
            onCancelMode={() => setMode({ kind: "new", replyTo: null })}
            onSend={({ text, mentions, files }) => {
              t.send({ text, mentions, files, replyToId: mode.kind === "new" ? (mode.replyTo?.id ?? null) : null });
              requestAnimationFrame(() => listRef.current?.scrollToOffset({ offset: 0, animated: true }));
            }}
            onSaveEdit={t.edit}
            onTyping={t.notifyTyping}
          />
        ) : null}
      </View>

      <MessageActions
        target={actionTarget}
        memberId={t.memberId}
        canReply={canReply}
        onClose={() => setActionTarget(null)}
        onReact={reactFromSheet}
        onAction={runAction}
      />
      <ImageViewer image={viewerImage} onClose={() => setViewerImage(null)} />
      <VideoViewer video={viewerVideo} onClose={() => setViewerVideo(null)} />
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.chatWallpaper },
  body: { flex: 1 },
  listWrap: { flex: 1 },
  listContent: { paddingVertical: space.sm },
  emptyList: { flexGrow: 1 },
  emptyInverted: { flex: 1, transform: [{ scaleY: -1 }] },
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
  fab: {
    position: "absolute",
    right: space.md,
    bottom: space.md,
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: colors.surface,
    alignItems: "center",
    justifyContent: "center",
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
});
