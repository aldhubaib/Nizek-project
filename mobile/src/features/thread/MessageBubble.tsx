import { memo, useRef, useState, type ElementRef, type ReactNode } from "react";
import { Pressable, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import type { Message, ReplyPreview } from "@/lib/types";
import type { ReceiptState } from "@/lib/read-receipts";
import { formatBubbleTime } from "@/lib/format";
import { splitMentions } from "@/lib/mentions";
import { firstUrl, openPanel, openUrl, splitLinks, taskPath } from "@/lib/panel-links";
import { colors, memberColor, radius, space, type } from "@/theme";
import { Avatar } from "@/components/Avatar";
import { Ticks } from "@/components/Ticks";
import { AttachmentList, type MediaHandlers } from "./Attachments";
import { LinkPreviewCard } from "./LinkPreviewCard";
import { cardPreview, fmtTaskNumber, isVideoAttachment } from "./cards";
import { isVoiceAttachment } from "@/features/voice/VoiceMessage";
import { formatVoiceClock } from "@/features/voice/waveform";
import type { HeldBubble, WindowFrame } from "./held-message";
import { useUploadProgress } from "./upload-progress";

/**
 * Vertical gap under a bubble that continues the same person.
 * Edit this to open or close the space inside a run.
 */
export const SAME_SENDER_GAP = 4;
/**
 * Vertical gap under the last bubble of a run, before the next person.
 * Edit this to open or close the space between people.
 */
export const NEXT_SENDER_GAP = 12;
/** A bubble taller than this collapses behind "Read more", the way WhatsApp does. */
const READ_MORE_LINES = 12;
const READ_MORE_CHARS = 700;

export type BubbleProps = MediaHandlers & {
  message: Message;
  outgoing: boolean;
  /** Show the sender's name (group rooms, first bubble of a run). */
  showAuthor: boolean;
  /** Last bubble of a run gets the little tail, and the avatar in a group. */
  tail: boolean;
  /** Group incoming rows keep an avatar column so every bubble in the run lines up. */
  gutter?: boolean;
  replyTo: Message | ReplyPreview | null;
  receipt: ReceiptState | "pending" | "failed" | null;
  memberId: string;
  /**
   * Show the "Task · T-001 title" chip when the message belongs to a task.
   * Off inside that task's own chat, where it would only repeat the header.
   */
  showTaskRef?: boolean;
  onLongPress: (held: HeldBubble) => void;
  onPressReply: (id: string) => void;
  onPressReaction: (m: Message, emoji: string) => void;
  /** In-chat search. Matches of `find` are marked; `active` is the one you're on. */
  find?: string;
  active?: boolean;
  /** Preview of a hold. Keeps Read more open if it was open when the hold started. */
  forceExpanded?: boolean;
};

/** WhatsApp's in-thread face. Only the last bubble of a run draws it. */
const AVATAR = 26;

export const MessageBubble = memo(function MessageBubble({
  message: m,
  outgoing,
  showAuthor,
  tail,
  gutter = false,
  replyTo,
  receipt,
  memberId,
  showTaskRef = true,
  onLongPress,
  onPressReply,
  onPressReaction,
  onOpenMedia,
  find: findProp = "",
  active = false,
  forceExpanded = false,
}: BubbleProps) {
  const hasText = m.body.trim().length > 0;
  const uploadProgress = useUploadProgress(outgoing && receipt === "pending" ? m.id : null);
  const imageOnly = !hasText && m.attachments.length > 0 && m.attachments.every((a) => a.isImage || isVideoAttachment(a));
  const { width: screenW } = useWindowDimensions();
  // Bubble cap (82%, or 78% with group avatar gutter) inside the row's padding,
  // minus the bubble's own horizontal padding so scrollable media never overhangs.
  const bubbleMax = Math.floor((screenW - space.sm * 2) * (gutter ? 0.78 : 0.82));
  const mediaWidth = bubbleMax - (imageOnly ? 6 : 18);
  const authorTint = memberColor(m.authorId);
  const link = hasText ? firstUrl(m.body) : null;
  const task = showTaskRef ? m.task : null;
  const rowRef = useRef<ElementRef<typeof View>>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const expanded = forceExpanded || expandedId === m.id;
  const find = findProp.trim();
  const clippedRaw = expanded ? null : clipBody(m.body);
  // The current search hit may sit past "Read more". Open that bubble so the word is visible.
  const matchHidden =
    active && !!clippedRaw && find.length >= 2 && !clippedRaw.toLowerCase().includes(find.toLowerCase());
  const clipped = matchHidden ? null : clippedRaw;
  const rtlText = hasText && hasRtlChars(clipped ?? m.body);
  const metaInline = hasText && !rtlText && !clipped && !link;
  const hold = () => {
    const node = rowRef.current;
    const finish = (frame: WindowFrame) =>
      onLongPress({
        kind: "bubble",
        message: m,
        frame,
        outgoing,
        showAuthor,
        tail,
        gutter,
        replyTo,
        receipt,
        showTaskRef,
        expanded,
      });
    if (!node) {
      finish({ x: 16, y: 160, width: 280, height: 64 });
      return;
    }
    node.measureInWindow((x, y, width, height) => finish({ x, y, width, height }));
  };

  return (
    <View ref={rowRef} style={[styles.row, tail ? styles.rowEnd : styles.rowTight, outgoing ? styles.rowOut : styles.rowIn]}>
      <View style={styles.cluster}>
        {gutter ? (
          <View style={styles.avatarSlot}>
            {tail ? (
              <Avatar name={m.authorName} uri={m.authorImageUrl} size={AVATAR} color={authorTint} />
            ) : null}
          </View>
        ) : null}
      <Pressable
        onLongPress={hold}
        delayLongPress={250}
        accessibilityRole="text"
        accessibilityLabel={`${outgoing ? "You" : m.authorName}: ${m.body}`}
        style={[
          styles.bubble,
          outgoing ? styles.bubbleOut : styles.bubbleIn,
          tail && (outgoing ? styles.tailOut : styles.tailIn),
          imageOnly && styles.bubbleImageOnly,
          gutter && styles.bubbleGutter,
        ]}
      >
        {tail ? <Tail outgoing={outgoing} /> : null}
        <View style={styles.stack}>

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
          <AttachmentList
            attachments={m.attachments}
            outgoing={outgoing}
            width={mediaWidth}
            compact={hasText}
            sentAt={m.createdAt}
            onOpenMedia={(media, index) => onOpenMedia({ media, index, message: m })}
            onLongPress={hold}
          />
        ) : null}

        {link ? (
          <LinkPreviewCard url={link} outgoing={outgoing} width={mediaWidth} onLongPress={hold} />
        ) : null}

        {hasText ? (
          <Text style={styles.body}>
            {splitMentions(clipped ?? m.body, m.mentions).map((part, i) =>
              part.mention ? (
                <Text key={i} style={styles.mention}>
                  {mark(part.text, find, active)}
                </Text>
              ) : (
                splitLinks(part.text).map((seg, j) =>
                  seg.url ? (
                    <Text
                      key={`${i}-${j}`}
                      selectable={false}
                      style={styles.link}
                      onPress={() => void openUrl(seg.url!)}
                      onLongPress={hold}
                      accessibilityRole="link"
                    >
                      {mark(seg.text, find, active)}
                    </Text>
                  ) : (
                    <Text key={`${i}-${j}`}>{mark(seg.text, find, active)}</Text>
                  ),
                )
              ),
            )}
            {clipped ? "…" : null}
            {/* Real glyphs matching bubble fill so Android honors the span (alpha=0 is ignored on nested Text).
                Skip for RTL text: BiDi puts trailing text on the left while the clock
                sits on the right, so RTL bubbles place the clock in flow below instead. */}
            {metaInline ? (
              <Text style={[styles.metaHold, { color: outgoing ? colors.bubbleOut : colors.bubbleIn }]}>
                {metaHold(m, outgoing, receipt)}
              </Text>
            ) : null}
          </Text>
        ) : null}
        {clipped ? (
          <Pressable onPress={() => setExpandedId(m.id)} onLongPress={hold} hitSlop={6} accessibilityRole="button" accessibilityLabel="Read more">
            <Text style={styles.readMore}>Read more</Text>
          </Pressable>
        ) : null}

        {hasText && !metaInline ? (
          <View pointerEvents="none" style={styles.metaFlow}>
            {m.important ? <Ionicons name="star" size={11} color={colors.bubbleMeta} /> : null}
            {m.edited ? <Text style={styles.metaText}>edited</Text> : null}
            {uploadProgress !== null ? (
              <Text style={styles.metaText}>{`${Math.round(uploadProgress * 100)}%`}</Text>
            ) : null}
            <Text style={styles.metaText}>{formatBubbleTime(m.createdAt)}</Text>
            {outgoing && receipt ? <Ticks state={receipt} size={15} /> : null}
          </View>
        ) : null}
        </View>

        {!hasText || metaInline ? (
          <View pointerEvents="none" style={[styles.meta, imageOnly && styles.metaOverlay]}>
            {m.important ? <Ionicons name="star" size={11} color={colors.bubbleMeta} /> : null}
            {m.edited ? <Text style={styles.metaText}>edited</Text> : null}
            {uploadProgress !== null ? (
              <Text style={styles.metaText}>{`${Math.round(uploadProgress * 100)}%`}</Text>
            ) : null}
            <Text style={styles.metaText}>{formatBubbleTime(m.createdAt)}</Text>
            {outgoing && receipt ? <Ticks state={receipt} size={15} /> : null}
          </View>
        ) : null}
      </Pressable>
      </View>

      {m.reactions.length > 0 ? (
        <View style={[styles.reactions, outgoing ? styles.reactionsOut : styles.reactionsIn, gutter && styles.reactionsGutter]}>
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
    </View>
  );
});

/** Case-insensitive slices, so a search word can be painted inside a bubble. */
function mark(text: string, find: string, active: boolean) {
  if (find.length < 2) return text;
  const lower = text.toLowerCase();
  const needle = find.toLowerCase();
  const out: ReactNode[] = [];
  let cursor = 0;
  let n = 0;
  while (cursor < text.length) {
    const at = lower.indexOf(needle, cursor);
    if (at < 0) {
      if (cursor === 0) return text;
      out.push(text.slice(cursor));
      break;
    }
    if (at > cursor) out.push(text.slice(cursor, at));
    out.push(
      <Text key={n} style={active ? styles.hitOn : styles.hit}>
        {text.slice(at, at + needle.length)}
      </Text>,
    );
    n += 1;
    cursor = at + needle.length;
  }
  return out;
}

function clipBody(body: string): string | null {
  const lines = body.split("\n");
  if (lines.length > READ_MORE_LINES) return lines.slice(0, READ_MORE_LINES).join("\n").replace(/\s+$/, "");
  if (body.length <= READ_MORE_CHARS) return null;
  const cut = body.slice(0, READ_MORE_CHARS);
  const space = cut.lastIndexOf(" ");
  return (space > READ_MORE_CHARS * 0.6 ? cut.slice(0, space) : cut).replace(/\s+$/, "");
}

function Tail({ outgoing }: { outgoing: boolean }) {
  return <View style={[styles.tail, outgoing ? styles.tailPointOut : styles.tailPointIn]} />;
}

export function previewOf(m: Message | ReplyPreview): string {
  const card = "kind" in m ? cardPreview(m) : null;
  if (card) return card;
  if (m.body.trim()) return m.body;
  const a = m.attachments[0];
  if (!a) return "";
  if (a.isImage) return "📷 Photo";
  if (isVideoAttachment(a)) return "🎬 Video";
  if (isVoiceAttachment(a)) return a.durationMs ? `🎤 Voice message · ${formatVoiceClock(a.durationMs)}` : "🎤 Voice message";
  return `📎 ${a.name}`;
}

const RTL_RE = /[\u0591-\u07FF\uFB1D-\uFDFD\uFE70-\uFEFC]/;
function hasRtlChars(text: string): boolean {
  return RTL_RE.test(text);
}

/**
 * Invisible copy of the clock row. Spaces are trimmed and do not wrap, so a
 * last line that already fills the bubble used to leave the real clock
 * hanging under the corner. These glyphs wrap with the sentence and grow it.
 */
function metaHold(m: Message, outgoing: boolean, receipt: BubbleProps["receipt"]): string {
  const parts: string[] = [];
  if (m.important) parts.push("★");
  if (m.edited) parts.push("edited");
  parts.push(formatBubbleTime(m.createdAt) || "00:00 PM");
  if (outgoing && receipt) parts.push("✓✓✓");
  return `\u00A0${parts.join("\u00A0")}`;
}

const MAX_WIDTH = "82%";

const styles = StyleSheet.create({
  // Tight inside a run. The last bubble (the one with the tail) opens a gap
  // before the next person's messages, the way WhatsApp stacks a conversation.
  row: { paddingHorizontal: space.sm },
  rowTight: { marginBottom: SAME_SENDER_GAP },
  rowEnd: { marginBottom: NEXT_SENDER_GAP },
  rowIn: { alignItems: "flex-start" },
  rowOut: { alignItems: "flex-end" },
  cluster: { flexDirection: "row", alignItems: "flex-end", maxWidth: "100%" },
  avatarSlot: { width: AVATAR, marginRight: 6 },
  bubble: {
    maxWidth: MAX_WIDTH,
    minWidth: 84,
    borderRadius: radius.bubble,
    paddingHorizontal: 9,
    paddingTop: 4,
    paddingBottom: 4,
  },
  stack: { gap: 4 },
  bubbleGutter: { maxWidth: "78%" },
  bubbleIn: { backgroundColor: colors.bubbleIn },
  bubbleOut: { backgroundColor: colors.bubbleOut },
  bubbleImageOnly: { padding: 3, paddingBottom: 3 },
  tailIn: { borderBottomLeftRadius: 4 },
  tailOut: { borderBottomRightRadius: 4 },
  tail: {
    position: "absolute",
    bottom: 0,
    width: 0,
    height: 0,
    borderTopWidth: 6,
    borderTopColor: "transparent",
  },
  tailPointIn: {
    left: -5,
    borderRightWidth: 6,
    borderRightColor: colors.bubbleIn,
  },
  tailPointOut: {
    right: -5,
    borderLeftWidth: 6,
    borderLeftColor: colors.bubbleOut,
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
  readMore: { ...type.subhead, color: colors.primaryStrong, fontWeight: "600", marginTop: 2 },
  hit: { backgroundColor: "rgba(255, 159, 10, 0.4)", color: colors.textPrimary },
  hitOn: { backgroundColor: colors.orange, color: "#241800" },
  mention: { color: colors.mention, fontWeight: "500" },
  link: { color: colors.link, textDecorationLine: "underline" },
  metaHold: { fontSize: 11 },
  metaFlow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-end",
    gap: 3,
    marginTop: -2,
  },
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
  reactionsGutter: { marginLeft: AVATAR + 6 },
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
});
