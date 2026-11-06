import { memo } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import type { Message } from "@/lib/types";
import type { ReceiptState } from "@/lib/read-receipts";
import { formatBubbleTime } from "@/lib/format";
import { splitMentions } from "@/lib/mentions";
import { firstUrl, openPanel, openUrl, splitLinks, taskPath } from "@/lib/panel-links";
import { colors, memberColor, radius, space, type } from "@/theme";
import { Ticks } from "@/components/Ticks";
import { AttachmentList, type MediaHandlers } from "./Attachments";
import { LinkPreviewCard } from "./LinkPreviewCard";
import { cardPreview, fmtTaskNumber, isVideoAttachment } from "./cards";
import { isVoiceAttachment } from "@/features/voice/VoiceMessage";

export type BubbleProps = MediaHandlers & {
  message: Message;
  outgoing: boolean;
  /** Show the sender's name (group rooms, first bubble of a run). */
  showAuthor: boolean;
  /** First bubble of a run gets the little tail. */
  tail: boolean;
  replyTo: Message | null;
  receipt: ReceiptState | "pending" | "failed" | null;
  seenBy: string | null;
  memberId: string;
  /**
   * Show the "Task · T-001 title" chip when the message belongs to a task.
   * Off inside that task's own chat, where it would only repeat the header.
   */
  showTaskRef?: boolean;
  onLongPress: (m: Message) => void;
  onPressReply: (id: string) => void;
  onPressReaction: (m: Message, emoji: string) => void;
};

const MEDIA_WIDTH = 240;

export const MessageBubble = memo(function MessageBubble({
  message: m,
  outgoing,
  showAuthor,
  tail,
  replyTo,
  receipt,
  seenBy,
  memberId,
  showTaskRef = true,
  onLongPress,
  onPressReply,
  onPressReaction,
  onOpenImage,
  onOpenVideo,
}: BubbleProps) {
  const hasText = m.body.trim().length > 0;
  const imageOnly = !hasText && m.attachments.length > 0 && m.attachments.every((a) => a.isImage);
  const authorTint = memberColor(m.authorId);
  const link = hasText ? firstUrl(m.body) : null;
  const task = showTaskRef ? m.task : null;

  return (
    <View style={[styles.row, outgoing ? styles.rowOut : styles.rowIn]}>
      <Pressable
        onLongPress={() => onLongPress(m)}
        delayLongPress={250}
        accessibilityRole="text"
        accessibilityLabel={`${outgoing ? "You" : m.authorName}: ${m.body}`}
        style={({ pressed }) => [
          styles.bubble,
          outgoing ? styles.bubbleOut : styles.bubbleIn,
          pressed && (outgoing ? styles.bubbleOutPressed : styles.bubbleInPressed),
          tail && (outgoing ? styles.tailOut : styles.tailIn),
          imageOnly && styles.bubbleImageOnly,
        ]}
      >
        {tail ? <Tail outgoing={outgoing} /> : null}

        {showAuthor && !outgoing ? (
          <Text style={[styles.author, { color: authorTint }]} numberOfLines={1}>
            {m.authorName}
          </Text>
        ) : null}

        {replyTo || m.replyToId ? (
          <Pressable
            onPress={() => m.replyToId && onPressReply(m.replyToId)}
            style={[styles.quote, { backgroundColor: outgoing ? colors.quoteBgOut : colors.quoteBgIn }]}
            accessibilityRole="button"
            accessibilityLabel="Show replied message"
          >
            <View style={[styles.quoteBar, { backgroundColor: replyTo ? memberColor(replyTo.authorId) : colors.textSecondary }]} />
            <View style={{ flex: 1 }}>
              <Text style={[styles.quoteAuthor, { color: replyTo ? memberColor(replyTo.authorId) : colors.textSecondary }]} numberOfLines={1}>
                {replyTo ? (replyTo.authorId === memberId ? "You" : replyTo.authorName) : "Message"}
              </Text>
              <Text style={styles.quoteBody} numberOfLines={2}>
                {replyTo ? previewOf(replyTo) : "Not loaded"}
              </Text>
            </View>
          </Pressable>
        ) : null}

        {task ? (
          <Pressable
            onPress={() => void openPanel(taskPath(task.projectId, task.id))}
            style={[styles.taskChip, { backgroundColor: outgoing ? colors.quoteBgOut : colors.quoteBgIn }]}
            accessibilityRole="link"
            accessibilityLabel={`Open task ${fmtTaskNumber(task.number)} ${task.title}`}
          >
            <Ionicons name="checkbox-outline" size={14} color={colors.link} />
            <Text style={styles.taskChipText} numberOfLines={1}>
              <Text style={styles.taskChipLabel}>Task · </Text>
              <Text style={styles.taskChipCode}>{fmtTaskNumber(task.number)}</Text> {task.title}
            </Text>
            <Ionicons name="chevron-forward" size={13} color={colors.textTertiary} />
          </Pressable>
        ) : null}

        {m.attachments.length > 0 ? (
          <AttachmentList attachments={m.attachments} outgoing={outgoing} onOpenImage={onOpenImage} onOpenVideo={onOpenVideo} />
        ) : null}

        {hasText ? (
          <Text style={styles.body} selectable>
            {splitMentions(m.body, m.mentions).map((part, i) =>
              part.mention ? (
                <Text key={i} style={styles.mention}>
                  {part.text}
                </Text>
              ) : (
                splitLinks(part.text).map((seg, j) =>
                  seg.url ? (
                    <Text
                      key={`${i}-${j}`}
                      style={styles.link}
                      onPress={() => void openUrl(seg.url!)}
                      onLongPress={() => onLongPress(m)}
                      accessibilityRole="link"
                    >
                      {seg.text}
                    </Text>
                  ) : (
                    <Text key={`${i}-${j}`}>{seg.text}</Text>
                  ),
                )
              ),
            )}
            {/* Reserve room so the time never overlaps the last line. */}
            <Text>{metaSpacer(m, outgoing, receipt)}</Text>
          </Text>
        ) : null}

        {link ? (
          // Extra bottom room: the time floats over the bubble's last child.
          <View style={styles.previewWrap}>
            <LinkPreviewCard url={link} outgoing={outgoing} width={MEDIA_WIDTH} />
          </View>
        ) : null}

        <View style={[styles.meta, imageOnly && styles.metaOverlay]}>
          {m.important ? <Ionicons name="star" size={11} color={colors.bubbleMeta} /> : null}
          {m.edited ? <Text style={styles.metaText}>Edited</Text> : null}
          <Text style={styles.metaText}>{formatBubbleTime(m.createdAt)}</Text>
          {outgoing && receipt ? <Ticks state={receipt} size={15} /> : null}
        </View>
      </Pressable>

      {m.reactions.length > 0 ? (
        <View style={[styles.reactions, outgoing ? styles.reactionsOut : styles.reactionsIn]}>
          {m.reactions.map((r) => {
            const mine = r.memberIds.includes(memberId);
            return (
              <Pressable
                key={r.emoji}
                onPress={() => onPressReaction(m, r.emoji)}
                style={[styles.reactionChip, mine && styles.reactionChipMine]}
                accessibilityRole="button"
                accessibilityLabel={`${r.emoji} ${r.memberIds.length}`}
              >
                <Text style={styles.reactionEmoji}>{r.emoji}</Text>
                {r.memberIds.length > 1 ? <Text style={styles.reactionCount}>{r.memberIds.length}</Text> : null}
              </Pressable>
            );
          })}
        </View>
      ) : null}

      {seenBy ? <Text style={styles.seenBy}>{seenBy}</Text> : null}
    </View>
  );
});

function Tail({ outgoing }: { outgoing: boolean }) {
  return (
    <View
      style={[
        styles.tail,
        outgoing
          ? { right: -6, borderLeftColor: colors.bubbleOut, borderLeftWidth: 8, borderBottomColor: "transparent" }
          : { left: -6, borderRightColor: colors.bubbleIn, borderRightWidth: 8, borderBottomColor: "transparent" },
      ]}
    />
  );
}

export function previewOf(m: Message): string {
  const card = cardPreview(m);
  if (card) return card;
  if (m.body.trim()) return m.body;
  const a = m.attachments[0];
  if (!a) return "";
  if (a.isImage) return "📷 Photo";
  if (isVideoAttachment(a)) return "🎬 Video";
  if (isVoiceAttachment(a)) return "🎤 Voice message";
  return `📎 ${a.name}`;
}

/**
 * Enough trailing spaces for the floating time + ticks. Measured in the body
 * font (a third-of-an-em space ≈ 5.7 pt at 17 pt), so "12:34 PM" in 11 pt
 * caption type needs about ten of them.
 */
function metaSpacer(m: Message, outgoing: boolean, receipt: BubbleProps["receipt"]): string {
  let n = 10; // "12:34 PM"
  if (m.edited) n += 7;
  if (m.important) n += 3;
  if (outgoing && receipt) n += 5;
  return "\u2004".repeat(n);
}

const MAX_WIDTH = "82%";

const styles = StyleSheet.create({
  row: { paddingHorizontal: space.sm, marginVertical: 1 },
  rowIn: { alignItems: "flex-start" },
  rowOut: { alignItems: "flex-end" },
  bubble: {
    maxWidth: MAX_WIDTH,
    minWidth: 84,
    borderRadius: radius.bubble,
    paddingHorizontal: 9,
    paddingTop: 6,
    paddingBottom: 6,
    gap: 4,
  },
  bubbleIn: { backgroundColor: colors.bubbleIn },
  bubbleOut: { backgroundColor: colors.bubbleOut },
  bubbleInPressed: { backgroundColor: colors.bubbleInPressed },
  bubbleOutPressed: { backgroundColor: colors.bubbleOutPressed },
  bubbleImageOnly: { padding: 3, paddingBottom: 3 },
  tailIn: { borderTopLeftRadius: 2 },
  tailOut: { borderTopRightRadius: 2 },
  tail: {
    position: "absolute",
    top: 0,
    width: 0,
    height: 0,
    borderBottomWidth: 10,
  },
  author: { ...type.footnote, fontWeight: "600", marginBottom: 1 },
  quote: {
    flexDirection: "row",
    borderRadius: radius.sm,
    overflow: "hidden",
    paddingRight: space.sm,
    paddingVertical: 5,
    gap: space.sm,
  },
  quoteBar: { width: 4 },
  quoteAuthor: { ...type.footnote, fontWeight: "600" },
  quoteBody: { ...type.footnote, color: colors.textSecondary, marginTop: 1 },
  body: { ...type.bubble, color: colors.textPrimary },
  mention: { color: colors.mention, fontWeight: "500" },
  link: { color: colors.link, textDecorationLine: "underline" },
  previewWrap: { marginBottom: 14 },
  taskChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderRadius: radius.sm,
    paddingHorizontal: 8,
    paddingVertical: 5,
  },
  taskChipText: { ...type.footnote, color: colors.textPrimary, flex: 1 },
  taskChipLabel: { color: colors.textSecondary },
  taskChipCode: { fontWeight: "700", color: colors.link },
  meta: {
    position: "absolute",
    right: 7,
    bottom: 4,
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
  },
  metaOverlay: {
    right: 8,
    bottom: 6,
    backgroundColor: "rgba(0,0,0,0.45)",
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: radius.pill,
  },
  metaText: { ...type.caption, color: colors.bubbleMeta },
  reactions: { flexDirection: "row", flexWrap: "wrap", gap: 4, marginTop: -6, marginBottom: 2 },
  reactionsIn: { marginLeft: 6 },
  reactionsOut: { marginRight: 6 },
  reactionChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    paddingHorizontal: 7,
    height: 24,
    borderRadius: radius.pill,
    backgroundColor: colors.reactionChipBg,
    borderWidth: 1,
    borderColor: colors.chatWallpaper,
  },
  reactionChipMine: { borderColor: colors.primary },
  reactionEmoji: { fontSize: 14 },
  reactionCount: { ...type.caption, color: colors.textSecondary, fontWeight: "600" },
  seenBy: { ...type.caption, color: colors.textTertiary, marginTop: 2, marginRight: 4 },
});
