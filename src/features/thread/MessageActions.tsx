import { useEffect, useState, type ReactNode } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View, type StyleProp, type ViewStyle } from "react-native";
import Animated, { useAnimatedStyle, useSharedValue, withSpring, withTiming } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { GlassView } from "expo-glass-effect";
import { DELETE_FOR_EVERYONE_MS, REACTION_EMOJIS } from "@/lib/types";
import { colors, radius, space, type } from "@/theme";
import { liquidGlass } from "@/components/liquid-glass";
import { MessageBubble } from "./MessageBubble";
import { SystemCard } from "./SystemCard";
import { isCardMessage } from "./cards";
import type { HeldMessage } from "./held-message";

export type MessageAction = "reply" | "copy" | "share" | "forward" | "star" | "info" | "edit" | "delete";
export type DeleteScope = "me" | "everyone";

const ROW_H = 40;
/** Minimum width of the action menu. Expands if a label (like "Delete for everyone") needs more. */
const MENU_MIN_W = 196;
const GAP = 8;
const QUICK = REACTION_EMOJIS.slice(0, 8);

export function MessageActions({
  target,
  memberId,
  canReply,
  openedAt,
  onClose,
  onReact,
  onAction,
  onDelete,
}: {
  target: HeldMessage | null;
  memberId: string;
  canReply: boolean;
  /** When the menu opened. Used to decide if "delete for everyone" is still allowed. */
  openedAt: number;
  onClose: () => void;
  onReact: (emoji: string) => void;
  onAction: (a: MessageAction) => void;
  onDelete: (scope: DeleteScope) => void;
}) {
  const m = target?.message ?? null;
  const { width: screenW, height: screenH } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [page, setPage] = useState<"actions" | "delete">("actions");
  const [grid, setGrid] = useState(false);
  const [bubbleH, setBubbleH] = useState<number | null>(null);
  const id = m?.id ?? null;
  const [seen, setSeen] = useState(id);
  if (id !== seen) {
    setSeen(id);
    setPage("actions");
    setGrid(false);
    setBubbleH(null);
  }

  const scale = useSharedValue(0.92);
  const fade = useSharedValue(0);
  useEffect(() => {
    if (!id) return;
    scale.value = 0.9;
    fade.value = 0;
    scale.value = withSpring(1, { damping: 14, stiffness: 340, mass: 0.5 });
    fade.value = withTiming(1, { duration: 120 });
  }, [id, scale, fade]);

  const pop = useAnimatedStyle(() => ({
    opacity: fade.value,
    transform: [{ scale: scale.value }],
  }));
  const dim = useAnimatedStyle(() => ({ opacity: fade.value }));

  const own = m?.authorId === memberId;
  const plain = m ? !isCardMessage(m) : false;
  const hasText = Boolean(m?.body.trim());
  const canShare = Boolean(m && (hasText || m.attachments.length > 0 || !plain));
  const canForward = Boolean(m && plain && (hasText || m.attachments.length > 0));
  const fresh = m ? openedAt - new Date(m.createdAt).getTime() <= DELETE_FOR_EVERYONE_MS : false;
  const forEveryone = Boolean(own && fresh);

  const rows =
    page === "delete"
      ? (forEveryone ? 1 : 0) + 2
      : (canReply ? 1 : 0) +
        (hasText ? 1 : 0) +
        (canShare ? 1 : 0) +
        (canForward ? 1 : 0) +
        1 +
        (own ? 1 : 0) +
        (own && plain ? 1 : 0) +
        (plain ? 1 : 0);
  const emojiH = grid ? 232 : 52;
  const menuH = rows * ROW_H + 8;

  const frame = target?.frame;
  const alignRight = target?.kind === "bubble" && target.outgoing;
  const topLimit = insets.top + 8;
  const bottomLimit = screenH - Math.max(insets.bottom, 8) - 8;
  // The held frame's height can be larger than the bubble we actually draw
  // (a Read more preview, or a measurement through the flipped list). Place
  // the menu from the height the preview lays out, so it sits on the bubble.
  const contentH = bubbleH ?? frame?.height ?? 0;
  const maxShown = Math.max(160, bottomLimit - topLimit - menuH - emojiH - GAP * 2);
  const shownH = Math.min(contentH, maxShown);
  const clip = contentH > shownH + 2;
  let messageTop = frame?.y ?? 0;
  if (frame && bubbleH != null) {
    const menuBottom = () => messageTop + shownH + GAP + menuH;
    const emojiTop = () => messageTop - GAP - emojiH;
    if (menuBottom() > bottomLimit) messageTop -= menuBottom() - bottomLimit;
    if (emojiTop() < topLimit) {
      const room = bottomLimit - menuBottom();
      const need = topLimit - emojiTop();
      if (room > 0) messageTop += Math.min(room, need);
    }
    if (messageTop < topLimit) messageTop = topLimit;
  }
  const menuY = messageTop + shownH + GAP;
  const emojiAbove = messageTop - GAP - emojiH;
  // When the bubble is pinned to the top of the screen, the emoji sits on
  // the first lines of it instead of leaving a gap or clipping off.
  const emojiY = emojiAbove >= topLimit - 4 ? emojiAbove : messageTop + 18;
  const menuLabels =
    page === "delete"
      ? [forEveryone ? "Delete for everyone" : "", "Delete for me", "Cancel"].filter((label) => label.length > 0)
      : [
          canReply ? "Reply" : "",
          hasText ? "Copy" : "",
          canShare ? "Share" : "",
          m?.important ? "Unstar" : "Star",
          own ? "Info" : "",
          own && plain ? "Edit" : "",
          plain ? "Delete" : "",
        ].filter((label) => label.length > 0);
  const menuW = menuWidth(menuLabels);
  const menuX = frame
    ? clampX(alignRight ? frame.x + frame.width - menuW : frame.x, menuW, screenW)
    : (screenW - menuW) / 2;
  const pillW = Math.min(300, screenW - 24);
  const pillX = frame
    ? clampX(alignRight ? frame.x + frame.width - pillW : frame.x, pillW, screenW)
    : (screenW - pillW) / 2;

  return (
    <Modal visible={Boolean(m && frame)} transparent animationType="none" onRequestClose={onClose} statusBarTranslucent>
      <View style={styles.screen}>
        <Animated.View style={[styles.backdrop, dim]} pointerEvents="none">
          {liquidGlass() ? (
            <GlassView glassEffectStyle="regular" colorScheme="dark" style={styles.fill} />
          ) : null}
          <View style={[styles.fill, { backgroundColor: liquidGlass() ? "rgba(0,0,0,0.55)" : "rgba(0,0,0,0.78)" }]} />
        </Animated.View>
        <Pressable style={styles.fill} onPress={onClose} accessibilityLabel="Close" />
        {m && frame && target ? (
          <Animated.View style={[styles.fill, pop]} pointerEvents="box-none">
            <View
              pointerEvents="none"
              style={[
                styles.preview,
                { left: frame.x, top: messageTop, width: frame.width },
                bubbleH != null && clip && { height: shownH, overflow: "hidden" },
              ]}
            >
              <View
                onLayout={(e) => {
                  const h = Math.round(e.nativeEvent.layout.height);
                  setBubbleH((cur) => (cur === h ? cur : h));
                }}
                style={bubbleH != null && clip ? styles.clippedInner : undefined}
              >
              {target.kind === "bubble" ? (
                <MessageBubble
                  message={m}
                  outgoing={target.outgoing}
                  showAuthor={target.showAuthor}
                  tail={target.tail}
                  gutter={target.gutter}
                  replyTo={target.replyTo}
                  receipt={target.receipt}
                  seenBy={target.seenBy}
                  memberId={memberId}
                  showTaskRef={target.showTaskRef}
                  forceExpanded={target.expanded}
                  onLongPress={() => {}}
                  onPressReply={() => {}}
                  onPressReaction={() => {}}
                  onOpenMedia={() => {}}
                />
              ) : (
                <SystemCard
                  message={m}
                  card={target.card}
                  memberId={memberId}
                  onLongPress={() => {}}
                  onPressReaction={() => {}}
                  onOpenMedia={() => {}}
                />
              )}
              </View>
            </View>

            {bubbleH != null ? <View style={[styles.emojiDock, { left: pillX, top: emojiY, width: pillW }]}>
              <GlassCard style={styles.emojiPill}>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.emojiRow}>
                  {QUICK.map((e) => (
                    <Emoji key={e} emoji={e} mine={m.reactions.some((r) => r.emoji === e && r.memberIds.includes(memberId))} onPress={() => onReact(e)} />
                  ))}
                </ScrollView>
                <Pressable
                  onPress={() => setGrid((v) => !v)}
                  accessibilityRole="button"
                  accessibilityLabel="More reactions"
                  style={styles.more}
                >
                  <Ionicons name={grid ? "chevron-up" : "chevron-down"} size={20} color={colors.textSecondary} />
                </Pressable>
              </GlassCard>
              {grid ? (
                <GlassCard style={styles.grid}>
                  {REACTION_EMOJIS.map((e) => (
                    <Emoji key={e} emoji={e} mine={m.reactions.some((r) => r.emoji === e && r.memberIds.includes(memberId))} onPress={() => onReact(e)} />
                  ))}
                </GlassCard>
              ) : null}
            </View> : null}

            {bubbleH != null ? <View style={[styles.menuDock, { left: menuX, top: menuY, width: menuW }]}>
              <GlassCard style={styles.menu}>
                {page === "actions" ? (
                  <>
                    {canReply ? <MenuRow icon="arrow-undo-outline" label="Reply" onPress={() => onAction("reply")} /> : null}
                    {hasText ? <MenuRow icon="copy-outline" label="Copy" onPress={() => onAction("copy")} /> : null}
                    {canShare ? <MenuRow icon="share-outline" label="Share" onPress={() => onAction("share")} /> : null}
                    {canForward ? (
                      <MenuRow icon="arrow-redo-outline" label="Forward" onPress={() => onAction("forward")} />
                    ) : null}
                    <MenuRow
                      icon={m.important ? "star" : "star-outline"}
                      label={m.important ? "Unstar" : "Star"}
                      onPress={() => onAction("star")}
                    />
                    {own ? <MenuRow icon="information-circle-outline" label="Info" onPress={() => onAction("info")} /> : null}
                    {own && plain ? <MenuRow icon="pencil-outline" label="Edit" onPress={() => onAction("edit")} /> : null}
                    {plain ? <MenuRow icon="trash-outline" label="Delete" destructive onPress={() => setPage("delete")} /> : null}
                  </>
                ) : (
                  <>
                    {forEveryone ? (
                      <MenuRow icon="people-outline" label="Delete for everyone" destructive onPress={() => onDelete("everyone")} />
                    ) : null}
                    <MenuRow icon="person-outline" label="Delete for me" destructive onPress={() => onDelete("me")} />
                    <View style={styles.rule} />
                    <MenuRow icon="close-outline" label="Cancel" onPress={() => setPage("actions")} />
                  </>
                )}
              </GlassCard>
            </View> : null}
          </Animated.View>
        ) : null}
      </View>
    </Modal>
  );
}

/** Wide enough for the longest label, plus a little air past the icon and the word. */
function menuWidth(labels: string[]) {
  const longest = labels.reduce((n, label) => Math.max(n, label.length), 0);
  return Math.max(MENU_MIN_W, 32 + 24 + 14 + Math.ceil(longest * 10) + 16);
}

function clampX(x: number, width: number, screenW: number) {
  return Math.max(12, Math.min(x, screenW - 12 - width));
}

function Emoji({ emoji, mine, onPress }: { emoji: string; mine: boolean; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`React ${emoji}`}
      style={[styles.emoji, mine && styles.emojiMine]}
    >
      <Text style={styles.emojiText}>{emoji}</Text>
    </Pressable>
  );
}

function MenuRow({
  icon,
  label,
  onPress,
  destructive,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  onPress: () => void;
  destructive?: boolean;
}) {
  const tint = destructive ? colors.danger : colors.textPrimary;
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}>
      <Ionicons name={icon} size={24} color={tint} />
      <Text style={[styles.rowLabel, { color: tint }]}>{label}</Text>
    </Pressable>
  );
}

function GlassCard({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  if (liquidGlass()) {
    return (
      <GlassView glassEffectStyle="regular" colorScheme="dark" style={style}>
        {children}
      </GlassView>
    );
  }
  return <View style={[style, styles.solid]}>{children}</View>;
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  fill: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0 },
  backdrop: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0 },
  preview: { position: "absolute" },
  clippedInner: { position: "absolute", left: 0, right: 0, bottom: 0 },
  emojiDock: { position: "absolute", gap: space.xs },
  emojiPill: {
    flexDirection: "row",
    alignItems: "center",
    height: 48,
    borderRadius: radius.pill,
    overflow: "hidden",
    paddingLeft: 4,
  },
  emojiRow: { alignItems: "center", paddingRight: 4 },
  more: { width: 36, height: 48, alignItems: "center", justifyContent: "center" },
  grid: {
    flexDirection: "row",
    flexWrap: "wrap",
    borderRadius: radius.lg,
    overflow: "hidden",
    padding: 4,
  },
  emoji: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  emojiMine: { backgroundColor: "rgba(255,255,255,0.12)" },
  emojiText: { fontSize: 24 },
  menuDock: { position: "absolute" },
  menu: { borderRadius: 22, overflow: "hidden", paddingVertical: 6, paddingHorizontal: 4 },
  solid: { backgroundColor: colors.surface },
  row: {
    height: ROW_H,
    width: "100%",
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    paddingHorizontal: 16,
  },
  rowPressed: { backgroundColor: "rgba(255,255,255,0.08)" },
  rowLabel: { ...type.body },
  rule: { height: StyleSheet.hairlineWidth, backgroundColor: colors.separator, marginHorizontal: 12 },
});
