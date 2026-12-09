import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
  type LayoutChangeEvent,
  type ScrollViewInstance,
} from "react-native";
import Animated, { runOnJS, useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ClientChip } from "@/components/ClientChip";
import { api } from "@/lib/api";
import { formatBubbleTime, formatDayChip } from "@/lib/format";
import type { InboxThread, Message } from "@/lib/types";
import { colors, radius, space, type } from "@/theme";
import { motionEnter, motionExit } from "@/theme/motion";
import { isVideoAttachment } from "@/features/thread/cards";
import { isVoiceAttachment } from "@/features/voice/VoiceMessage";
import { peekAnchor, peekNeedsOlder, type PeekAnchor } from "./peek-anchor";

const OLDER_CAP = 3;

function formatVoiceClock(ms: number): string {
  const totalSec = Math.max(0, Math.round(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}

function peekText(message: Message): string {
  const text = message.body.trim();
  if (text) return text;
  const first = message.attachments[0];
  if (first) {
    if (isVoiceAttachment(first)) {
      return first.durationMs ? `🎤 Voice message (${formatVoiceClock(first.durationMs)})` : "🎤 Voice message";
    }
    if (first.isImage) return "📷 Photo";
    if (isVideoAttachment(first)) return "🎬 Video";
    return first.name ? `📎 ${first.name}` : "📎 Attachment";
  }
  return "Message";
}

/**
 * Press-and-hold look at a chat. Loads messages and nothing else: no mark-read,
 * no "I'm in this chat", so the badge and their receipt stay as they were.
 * Caught up: the newest message sits on the bottom. Unread: that pill is the
 * vertical center of the message area.
 */
export function ChatPeek({
  thread,
  memberId,
  onClose,
}: {
  thread: InboxThread;
  memberId: string;
  onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const [messages, setMessages] = useState<Message[] | null>(null);
  const [anchor, setAnchor] = useState<PeekAnchor>({ kind: "end" });
  const [error, setError] = useState<string | null>(null);
  const [closing, setClosing] = useState(false);
  const progress = useSharedValue(0);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  });

  const finishClose = useCallback(() => {
    onCloseRef.current();
  }, []);

  useEffect(() => {
    if (!closing) {
      progress.value = withTiming(1, motionEnter);
      return;
    }
    progress.value = withTiming(0, motionExit, (done) => {
      if (done) runOnJS(finishClose)();
    });
  }, [closing, progress, finishClose]);

  const dismiss = useCallback(() => setClosing(true), []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await api.thread(thread.id);
        let page = res.page.messages;
        let hasMore = res.page.hasMore;
        const lastReadAt = res.page.lastReadAt;
        const unreadCount = res.page.unreadCount;
        let older = 0;
        while (peekNeedsOlder(page, lastReadAt, unreadCount) && hasMore && older < OLDER_CAP) {
          const oldest = page[0];
          if (!oldest) break;
          const next = await api.olderMessages(thread.id, oldest.id);
          const seen = new Set(page.map((m) => m.id));
          page = [...next.messages.filter((m) => !seen.has(m.id)), ...page];
          hasMore = next.hasMore;
          older += 1;
        }
        if (cancelled) return;
        let nextAnchor = peekAnchor(page, memberId, lastReadAt, unreadCount);
        if (nextAnchor.kind === "end" && peekNeedsOlder(page, lastReadAt, unreadCount)) {
          const first = page.find((m) => m.authorId !== memberId);
          if (first) nextAnchor = { kind: "unread", count: unreadCount, messageId: first.id };
        }
        setAnchor(nextAnchor);
        setMessages(page);
      } catch (err) {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : "Couldn't load this chat");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [thread.id, memberId]);

  const fade = useAnimatedStyle(() => ({ opacity: progress.value }));
  const pop = useAnimatedStyle(() => ({
    opacity: progress.value,
    transform: [{ scale: 0.92 + progress.value * 0.08 }],
  }));

  const cardHeight = Math.min(
    Math.round(height * 0.68),
    height - insets.top - insets.bottom - space.lg * 2,
  );

  return (
    <Modal visible transparent animationType="none" onRequestClose={dismiss} statusBarTranslucent>
      <Animated.View style={[styles.backdrop, fade]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={dismiss} accessibilityLabel="Close preview" />
        <Animated.View
          style={[
            styles.card,
            pop,
            {
              height: cardHeight,
              marginTop: insets.top + space.lg,
              marginBottom: insets.bottom + space.lg,
            },
          ]}
        >
          <View style={styles.titleBand}>
            <View style={styles.titleGroup}>
              <Text style={styles.title} numberOfLines={1}>
                {thread.name}
              </Text>
              {thread.kind === "client" ? <ClientChip /> : null}
            </View>
          </View>
          {error ? (
            <Text style={styles.empty}>{error}</Text>
          ) : messages == null ? (
            <ActivityIndicator color={colors.textSecondary} style={styles.loading} />
          ) : messages.length === 0 ? (
            <Text style={styles.empty}>No messages yet</Text>
          ) : (
            <PeekScroll messages={messages} anchor={anchor} memberId={memberId} />
          )}
        </Animated.View>
      </Animated.View>
    </Modal>
  );
}

function PeekScroll({
  messages,
  anchor,
  memberId,
}: {
  messages: Message[];
  anchor: PeekAnchor;
  memberId: string;
}) {
  const scrollRef = useRef<ScrollViewInstance>(null);
  const viewport = useRef(0);
  const band = useRef<{ y: number; height: number } | null>(null);

  const place = useCallback(() => {
    const scroll = scrollRef.current;
    if (!scroll || viewport.current <= 0) return;
    if (anchor.kind === "end") {
      scroll.scrollToEnd({ animated: false });
      return;
    }
    if (!band.current) return;
    const y = band.current.y + band.current.height / 2 - viewport.current / 2;
    scroll.scrollTo({ y: Math.max(0, y), animated: false });
  }, [anchor]);

  const onViewport = useCallback(
    (e: LayoutChangeEvent) => {
      viewport.current = e.nativeEvent.layout.height;
      place();
    },
    [place],
  );

  const onBand = useCallback(
    (e: LayoutChangeEvent) => {
      band.current = { y: e.nativeEvent.layout.y, height: e.nativeEvent.layout.height };
      place();
    },
    [place],
  );

  const rows: ReactNode[] = [];
  let prevDay = "";
  for (const message of messages) {
    const day = formatDayChip(message.createdAt);
    if (day !== prevDay) {
      rows.push(<DayPill key={`day-${message.id}`} label={day} />);
      prevDay = day;
    }
    if (anchor.kind === "unread" && message.id === anchor.messageId) {
      rows.push(
        <View key="unread" onLayout={onBand} style={styles.pillWrap}>
          <View style={styles.pill}>
            <Text style={styles.pillText}>
              {anchor.count} unread message{anchor.count === 1 ? "" : "s"}
            </Text>
          </View>
        </View>,
      );
    }
    const mine = message.authorId === memberId;
    rows.push(
      <View key={message.id} style={[styles.bubbleRow, mine && styles.bubbleRowMine]}>
        <View style={[styles.bubble, mine ? styles.bubbleMine : styles.bubbleTheirs]}>
          {mine ? null : (
            <Text style={styles.author} numberOfLines={1}>
              {message.authorName}
            </Text>
          )}
          <Text style={styles.body} numberOfLines={8}>
            {peekText(message)}
          </Text>
          <Text style={styles.time}>{formatBubbleTime(message.createdAt)}</Text>
        </View>
      </View>,
    );
  }

  return (
    <ScrollView
      ref={scrollRef}
      style={styles.scroll}
      contentContainerStyle={styles.messages}
      onLayout={onViewport}
      onContentSizeChange={() => place()}
    >
      {rows}
    </ScrollView>
  );
}

function DayPill({ label }: { label: string }) {
  return (
    <View style={styles.pillWrap}>
      <View style={styles.pill}>
        <Text style={styles.pillText}>{label}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: colors.overlay,
    justifyContent: "center",
    paddingHorizontal: space.xl,
  },
  card: {
    backgroundColor: colors.screen,
    borderRadius: radius.lg,
    overflow: "hidden",
  },
  titleBand: {
    backgroundColor: colors.surface,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
    minHeight: 48,
  },
  titleGroup: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: space.xs,
    maxWidth: "100%",
  },
  title: { ...type.title, color: colors.textPrimary, flexShrink: 1, textAlign: "center" },
  loading: { marginVertical: space.xxl },
  empty: { ...type.subhead, color: colors.textSecondary, paddingHorizontal: space.lg, paddingBottom: space.lg },
  scroll: { flex: 1 },
  messages: { paddingHorizontal: space.md, paddingVertical: space.sm, gap: space.sm },
  pillWrap: { alignItems: "center", marginVertical: space.xs },
  pill: {
    backgroundColor: colors.dateChipBg,
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: radius.pill,
  },
  pillText: { ...type.footnote, color: colors.dateChipText, textAlign: "center" },
  bubbleRow: { alignItems: "flex-start" },
  bubbleRowMine: { alignItems: "flex-end" },
  bubble: { maxWidth: "84%", borderRadius: radius.bubble, paddingHorizontal: space.md, paddingVertical: space.sm },
  bubbleTheirs: { backgroundColor: colors.bubbleIn },
  bubbleMine: { backgroundColor: colors.bubbleOut },
  author: { ...type.caption, color: colors.link, marginBottom: 2 },
  body: { ...type.bubble, color: colors.textPrimary },
  time: { ...type.caption, color: colors.bubbleMeta, alignSelf: "flex-end", marginTop: 2 },
});
