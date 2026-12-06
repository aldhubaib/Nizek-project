import { memo, useRef, type ElementRef } from "react";
import { Pressable, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import type { Message } from "@/lib/types";
import { formatBubbleTime } from "@/lib/format";
import { openPanel } from "@/lib/panel-links";
import { colors, memberColor, radius, space, type } from "@/theme";
import { Avatar } from "@/components/Avatar";
import { AttachmentList, type MediaHandlers } from "./Attachments";
import type { Card } from "./cards";
import type { HeldCard, WindowFrame } from "./held-message";

export { cardFor, isCardMessage } from "./cards";

const CARD_MAX = 360;
const CARD_PAD = space.md;

type Props = MediaHandlers & {
  message: Message;
  card: Card;
  memberId: string;
  /** Star / reactions / reply live in the same long-press menu as bubbles. */
  onLongPress: (held: HeldCard) => void;
  onPressReaction: (m: Message, emoji: string) => void;
};

/**
 * The phone version of the panel's `ActivityCard`: who posted it, a coloured
 * category line, the title, the project, a status pill, then the details.
 * Tapping anywhere opens the matching panel page in the in-app browser;
 * long-pressing opens the usual message menu (no edit/delete on cards, as on
 * the panel).
 */
export const SystemCard = memo(function SystemCard({
  message: m,
  card,
  memberId,
  onLongPress,
  onPressReaction,
  onOpenMedia,
}: Props) {
  const open = card.path ? () => void openPanel(card.path!) : undefined;
  const { width: screenWidth } = useWindowDimensions();
  const wrapRef = useRef<ElementRef<typeof View>>(null);
  const hold = () => {
    const node = wrapRef.current;
    const finish = (frame: WindowFrame) => onLongPress({ kind: "card", message: m, frame, card });
    if (!node) {
      finish({ x: 16, y: 160, width: screenWidth - 32, height: 160 });
      return;
    }
    node.measureInWindow((x, y, width, height) => finish({ x, y, width, height }));
  };
  // Media inside the card fills its inner width (card = screen minus margins,
  // capped; minus padding and the 3 pt accent border).
  const innerWidth = Math.min(CARD_MAX, screenWidth - space.lg * 2) - CARD_PAD * 2 - 3;

  return (
    <View ref={wrapRef} style={styles.wrap}>
      <Pressable
        onPress={open}
        onLongPress={hold}
        delayLongPress={250}
        accessibilityRole={open ? "button" : "text"}
        accessibilityLabel={`${card.category}: ${card.title}`}
        accessibilityHint={open ? "Opens on the Nizek panel" : undefined}
        style={({ pressed }) => [styles.card, { borderLeftColor: card.accent }, pressed && open && styles.cardPressed]}
      >
        {/* Author line — the bot or the person whose action produced the card. */}
        <View style={styles.authorRow}>
          <Avatar name={m.authorName} uri={m.authorImageUrl} size={20} color={memberColor(m.authorId)} />
          <Text style={[styles.author, { color: memberColor(m.authorId) }]} numberOfLines={1}>
            {m.authorId === memberId ? "You" : m.authorName}
          </Text>
          <Text style={styles.time}>{formatBubbleTime(m.createdAt)}</Text>
        </View>

        <View style={styles.head}>
          <View style={[styles.iconWrap, { backgroundColor: tint(card.accent) }]}>
            <Ionicons name={card.icon} size={16} color={card.accent} />
          </View>
          <View style={{ flex: 1, gap: 1 }}>
            <Text style={[styles.category, { color: card.accent }]} numberOfLines={1}>
              {card.category}
            </Text>
            <Text style={styles.title} numberOfLines={3}>
              {card.title}
            </Text>
            {card.projectName ? (
              <Text style={styles.project} numberOfLines={1}>
                {card.projectName}
              </Text>
            ) : null}
          </View>
          {card.status ? (
            <View style={[styles.pill, { borderColor: tint(card.accent, 0.45) }]}>
              <Text style={[styles.pillText, { color: card.accent }]} numberOfLines={2}>
                {card.status}
              </Text>
            </View>
          ) : null}
        </View>

        {card.quote ? (
          <View style={[styles.quote, { borderLeftColor: tint(card.accent, 0.6) }]}>
            <Text style={styles.quoteText} numberOfLines={6}>
              {card.quote}
            </Text>
          </View>
        ) : null}

        {card.lines.map((line, i) => (
          <Text key={i} style={styles.line}>
            {line}
          </Text>
        ))}

        {card.scopeLine ? (
          <Text style={styles.scope} numberOfLines={2}>
            {card.scopeLine}
          </Text>
        ) : null}

        {card.mentionsAll ? (
          <View style={styles.allChip}>
            <Text style={styles.allChipText}>@all</Text>
          </View>
        ) : null}

        {card.attachments.length > 0 ? (
          <View style={styles.media}>
            <AttachmentList
              attachments={card.attachments}
              outgoing={false}
              width={innerWidth}
              onOpenMedia={(media, index) => onOpenMedia({ media, index, message: m })}
              onLongPress={hold}
            />
          </View>
        ) : null}

        {card.footer ? (
          <View style={styles.footer}>
            <Text style={styles.footerText}>{card.footer}</Text>
          </View>
        ) : null}

        {card.extraActions.map((a) => (
          <Pressable
            key={a.label}
            onPress={() => void openPanel(a.path)}
            accessibilityRole="button"
            style={({ pressed }) => [styles.action, styles.actionStrong, { borderColor: tint(card.accent, 0.5) }, pressed && { opacity: 0.7 }]}
          >
            <Ionicons name={a.icon} size={15} color={card.accent} />
            <Text style={[styles.actionText, { color: card.accent }]} numberOfLines={1}>
              {a.label}
            </Text>
          </Pressable>
        ))}

        {card.actionLabel && card.path ? (
          <View style={styles.action}>
            <Ionicons name="open-outline" size={15} color={card.accent} />
            <Text style={[styles.actionText, { color: card.accent }]} numberOfLines={1}>
              {card.actionLabel}
            </Text>
            <Ionicons name="chevron-forward" size={14} color={colors.textTertiary} />
          </View>
        ) : null}

        {m.important ? <Ionicons name="star" size={11} color={colors.textTertiary} style={styles.star} /> : null}
      </Pressable>

      {m.reactions.length > 0 ? (
        <View style={styles.reactions}>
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

/** Hex accent → translucent version for backgrounds and borders. */
function tint(hex: string, alpha = 0.16): string {
  const h = hex.replace("#", "");
  if (h.length !== 6) return hex;
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

const styles = StyleSheet.create({
  wrap: { alignItems: "center", paddingHorizontal: space.lg, marginVertical: space.xs },
  card: {
    width: "100%",
    maxWidth: CARD_MAX,
    backgroundColor: colors.systemCardBg,
    borderRadius: radius.lg,
    borderLeftWidth: 3,
    paddingVertical: space.sm,
    paddingHorizontal: CARD_PAD,
    gap: space.sm,
  },
  cardPressed: { backgroundColor: colors.surfaceElevated },
  authorRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  author: { ...type.footnote, fontWeight: "600", color: colors.textSecondary, flex: 1 },
  time: { ...type.caption, color: colors.textTertiary },
  head: { flexDirection: "row", alignItems: "flex-start", gap: space.sm },
  iconWrap: { width: 30, height: 30, borderRadius: 15, alignItems: "center", justifyContent: "center", marginTop: 1 },
  category: { ...type.caption, fontWeight: "700", letterSpacing: 0.6 },
  title: { ...type.subhead, fontWeight: "600", color: colors.textPrimary },
  project: { ...type.footnote, color: colors.textSecondary },
  pill: {
    borderWidth: 1,
    borderRadius: radius.pill,
    paddingHorizontal: 8,
    paddingVertical: 3,
    maxWidth: 120,
    alignSelf: "flex-start",
  },
  pillText: { ...type.caption, fontWeight: "600", textAlign: "center" },
  quote: {
    borderLeftWidth: 2,
    paddingLeft: space.sm,
    paddingVertical: 2,
  },
  quoteText: { ...type.subhead, color: colors.textSecondary, lineHeight: 20, fontStyle: "italic" },
  line: { ...type.subhead, color: colors.textPrimary, lineHeight: 20 },
  scope: { ...type.footnote, color: colors.textPrimary, fontFamily: "Menlo", fontVariant: ["tabular-nums"] },
  allChip: {
    alignSelf: "flex-start",
    borderWidth: 1,
    borderColor: colors.separator,
    borderRadius: radius.sm,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  allChipText: { ...type.caption, fontWeight: "600", color: colors.textPrimary },
  media: { marginTop: 2 },
  footer: {
    borderWidth: 1,
    borderStyle: "dashed",
    borderColor: colors.separator,
    borderRadius: radius.sm,
    paddingHorizontal: space.sm,
    paddingVertical: 6,
  },
  footerText: { ...type.caption, color: colors.textSecondary, lineHeight: 15 },
  action: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingTop: 6,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.separator,
  },
  actionStrong: {
    borderTopWidth: 1,
    borderWidth: 1,
    borderRadius: radius.sm,
    paddingHorizontal: space.sm,
    paddingVertical: 6,
  },
  actionText: { ...type.footnote, fontWeight: "600", flex: 1 },
  star: { position: "absolute", right: 10, bottom: 8 },
  reactions: { flexDirection: "row", flexWrap: "wrap", gap: 4, marginTop: -6, width: "100%", maxWidth: CARD_MAX, paddingLeft: 8 },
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
