import { memo } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { Avatar } from "@/components/Avatar";
import { UnreadBadge } from "@/components/Badge";
import { formatInboxTime } from "@/lib/format";
import type { InboxThread } from "@/lib/types";
import { avatarSize, colors, space, type } from "@/theme";

type Props = {
  thread: InboxThread;
  typing: boolean;
  onPress: (thread: InboxThread) => void;
};

function avatarGlyph(thread: InboxThread): "megaphone" | "people" | "briefcase" | null {
  if (thread.kind === "announcements") return "megaphone";
  if (thread.kind === "project" && !thread.logoUrl) return "briefcase";
  if (thread.kind === "client" && !thread.logoUrl) return "people";
  return null;
}

function previewLine(thread: InboxThread): string {
  if (!thread.lastMessage) {
    return thread.kind === "announcements" ? "No announcements yet" : "No messages yet";
  }
  const author = thread.lastAuthor;
  // Group-style rooms say who wrote; a 1:1 shows "You:" only for own lines.
  const showAuthor = thread.kind !== "direct" || author === "You";
  return showAuthor && author ? `${author}: ${thread.lastMessage}` : thread.lastMessage;
}

export const ChatRow = memo(function ChatRow({ thread, typing, onPress }: Props) {
  const unread = thread.unread > 0;
  const glyph = avatarGlyph(thread);
  const uri = thread.logoUrl ?? thread.peerImageUrl;
  return (
    <Pressable
      onPress={() => onPress(thread)}
      accessibilityRole="button"
      accessibilityLabel={`${thread.name}, ${unread ? `${thread.unread} unread` : "no unread"}`}
      style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
    >
      <Avatar uri={uri} name={thread.name} color={thread.avatar} size={avatarSize.row} glyph={glyph} />
      <View style={styles.content}>
        <View style={styles.topLine}>
          <Text style={[styles.name, thread.inactive && styles.inactiveText]} numberOfLines={1}>
            {thread.name}
          </Text>
          <Text style={[styles.time, unread && styles.timeUnread]}>{formatInboxTime(thread.lastAt)}</Text>
        </View>
        <View style={styles.bottomLine}>
          {typing ? (
            <Text style={[styles.preview, styles.typing]} numberOfLines={2}>
              typing…
            </Text>
          ) : (
            <Text style={styles.preview} numberOfLines={2}>
              {thread.readOnly ? <Ionicons name="eye-outline" size={14} color={colors.textSecondary} /> : null}
              {thread.readOnly ? " " : ""}
              {previewLine(thread)}
            </Text>
          )}
          <View style={styles.trailing}>
            {thread.inactive ? (
              <Ionicons name="lock-closed" size={14} color={colors.textTertiary} />
            ) : null}
            <UnreadBadge count={thread.unread} />
          </View>
        </View>
      </View>
    </Pressable>
  );
});

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    paddingLeft: space.lg,
    paddingRight: space.lg,
    paddingVertical: 10,
    gap: space.md,
    backgroundColor: colors.screen,
  },
  rowPressed: { backgroundColor: colors.surface },
  content: { flex: 1, gap: 3, minHeight: 50, justifyContent: "center" },
  topLine: { flexDirection: "row", alignItems: "center", gap: space.sm },
  name: { ...type.rowTitle, color: colors.textPrimary, flex: 1 },
  inactiveText: { color: colors.textSecondary },
  time: { ...type.subhead, color: colors.textSecondary },
  timeUnread: { color: colors.primaryStrong },
  bottomLine: { flexDirection: "row", alignItems: "flex-start", gap: space.sm },
  preview: { ...type.subhead, color: colors.textSecondary, flex: 1, lineHeight: 20 },
  typing: { color: colors.primaryStrong },
  trailing: { flexDirection: "row", alignItems: "center", gap: space.xs, paddingTop: 1 },
});
