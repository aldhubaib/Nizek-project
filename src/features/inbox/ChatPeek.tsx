import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ClientChip } from "@/components/ClientChip";
import { api } from "@/lib/api";
import { formatBubbleTime } from "@/lib/format";
import type { InboxThread, Message } from "@/lib/types";
import { colors, radius, space, type } from "@/theme";

const PEEK_LIMIT = 8;

function peekText(message: Message): string {
  const text = message.body.trim();
  if (text) return text;
  if (message.attachments.some((item) => item.isImage)) return "Photo";
  if (message.attachments.length > 0) return "Attachment";
  return "Message";
}

/**
 * Press-and-hold look at a chat. Loads messages and nothing else: no mark-read,
 * no "I'm in this chat", so the badge and their receipt stay as they were.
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
  const [messages, setMessages] = useState<Message[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    api.thread(thread.id).then(
      (res) => {
        if (cancelled) return;
        const page = res.page.messages;
        setMessages(page.slice(-PEEK_LIMIT));
      },
      (err: unknown) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : "Couldn't load this chat");
      },
    );
    return () => {
      cancelled = true;
    };
  }, [thread.id]);

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="Close preview">
        <Pressable
          style={[styles.card, { marginTop: insets.top + space.xxl, marginBottom: insets.bottom + space.xxl }]}
          onPress={() => {}}
        >
          <View style={styles.titleRow}>
            <Text style={styles.title} numberOfLines={1}>
              {thread.name}
            </Text>
            {thread.kind === "client" ? <ClientChip /> : null}
          </View>
          {error ? (
            <Text style={styles.empty}>{error}</Text>
          ) : messages == null ? (
            <ActivityIndicator color={colors.textSecondary} style={styles.loading} />
          ) : messages.length === 0 ? (
            <Text style={styles.empty}>No messages yet</Text>
          ) : (
            <ScrollView style={styles.scroll} contentContainerStyle={styles.messages}>
              {messages.map((message) => {
                const mine = message.authorId === memberId;
                return (
                  <View key={message.id} style={[styles.bubbleRow, mine && styles.bubbleRowMine]}>
                    <View style={[styles.bubble, mine ? styles.bubbleMine : styles.bubbleTheirs]}>
                      {mine ? null : (
                        <Text style={styles.author} numberOfLines={1}>
                          {message.authorName}
                        </Text>
                      )}
                      <Text style={styles.body}>{peekText(message)}</Text>
                      <Text style={[styles.time, mine && styles.timeMine]}>{formatBubbleTime(message.createdAt)}</Text>
                    </View>
                  </View>
                );
              })}
            </ScrollView>
          )}
        </Pressable>
      </Pressable>
    </Modal>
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
    maxHeight: "70%",
    paddingTop: space.lg,
    paddingBottom: space.md,
  },
  titleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.xs,
    paddingHorizontal: space.lg,
    marginBottom: space.md,
  },
  title: { ...type.title, color: colors.textPrimary, flexShrink: 1 },
  loading: { marginVertical: space.xxl },
  empty: { ...type.subhead, color: colors.textSecondary, paddingHorizontal: space.lg, paddingBottom: space.lg },
  scroll: { flexGrow: 0 },
  messages: { paddingHorizontal: space.md, gap: space.sm, paddingBottom: space.sm },
  bubbleRow: { alignItems: "flex-start" },
  bubbleRowMine: { alignItems: "flex-end" },
  bubble: { maxWidth: "84%", borderRadius: radius.bubble, paddingHorizontal: space.md, paddingVertical: space.sm },
  bubbleTheirs: { backgroundColor: colors.bubbleIn },
  bubbleMine: { backgroundColor: colors.bubbleOut },
  author: { ...type.caption, color: colors.link, marginBottom: 2 },
  body: { ...type.bubble, color: colors.textPrimary },
  time: { ...type.caption, color: colors.bubbleMeta, alignSelf: "flex-end", marginTop: 2 },
  timeMine: { color: colors.bubbleMeta },
});
