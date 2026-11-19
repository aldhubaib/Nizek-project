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

export type MessageAction = "reply" | "copy" | "star" | "edit" | "delete";
export type DeleteScope = "me" | "everyone";

const MENU_W = 216;
const ROW_H = 44;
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
  const id = m?.id ?? null;
  const [seen, setSeen] = useState(id);
  if (id !== seen) {
    setSeen(id);
    setPage("actions");
    setGrid(false);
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
  const fresh = m ? openedAt - new Date(m.createdAt).getTime() <= DELETE_FOR_EVERYONE_MS : false;
  const forEveryone = Boolean(own && fresh);

  const rows =
    page === "delete"
      ? (forEveryone ? 1 : 0) + 2
      : (canReply ? 1 : 0) + (hasText ? 1 : 0) + 1 + (own && plain && hasText ? 1 : 0) + 1;
  const emojiH = grid ? 232 : 52;
  const menuH = rows * ROW_H + 8;

  const frame = target?.frame;
  const alignRight = target?.kind === "bubble" && target.outgoing;
  const topLimit = insets.top + 8;
  const bottomLimit = screenH - Math.max(insets.bottom, 8) - 8;
  const tooTall = Boolean(frame && frame.height + emojiH + menuH + GAP * 2 > bottomLimit - (insets.top + 72));
  let shift = 0;
  if (frame && !tooTall) {
    const menuBottom = () => frame.y + shift + frame.height + GAP + menuH;
    const emojiTop = () => frame.y + shift - GAP - emojiH;
    if (menuBottom() > bottomLimit) shift -= menuBottom() - bottomLimit;
    if (emojiTop() < topLimit) {
      const room = bottomLimit - menuBottom();
      const need = topLimit - emojiTop();
      if (room > 0) shift += Math.min(room, need);
    }
  }
  const messageTop = frame ? (tooTall ? bottomLimit - menuH - GAP - frame.height : frame.y + shift) : 0;
  const menuY = frame ? (tooTall ? bottomLimit - menuH : messageTop + frame.height + GAP) : 0;
  // A message taller than the screen keeps its emoji on the visible part of the
  // bubble, under the status-bar fade, instead of pinning it to the top edge.
  const emojiY = frame ? (tooTall ? insets.top + 84 : messageTop - GAP - emojiH) : 0;
  const menuX = frame
    ? clampX(alignRight ? frame.x + frame.width - MENU_W : frame.x, MENU_W, screenW)
    : (screenW - MENU_W) / 2;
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
            <View pointerEvents="none" style={[styles.preview, { left: frame.x, top: messageTop, width: frame.width }]}>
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
                  onLongPress={() => {}}
                  onPressReply={() => {}}
                  onPressReaction={() => {}}
                  onOpenImage={() => {}}
                  onOpenVideo={() => {}}
                />
              ) : (
                <SystemCard
                  message={m}
                  card={target.card}
                  memberId={memberId}
                  onLongPress={() => {}}
                  onPressReaction={() => {}}
                  onOpenImage={() => {}}
                  onOpenVideo={() => {}}
                />
              )}
            </View>

            <View style={[styles.emojiDock, { left: pillX, top: emojiY, width: pillW }]}>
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
                  <Ionicons name={grid ? "chevron-up" : "chevron-down"} size={16} color={colors.textSecondary} />
                </Pressable>
              </GlassCard>
              {grid ? (
                <GlassCard style={styles.grid}>
                  {REACTION_EMOJIS.map((e) => (
                    <Emoji key={e} emoji={e} mine={m.reactions.some((r) => r.emoji === e && r.memberIds.includes(memberId))} onPress={() => onReact(e)} />
                  ))}
                </GlassCard>
              ) : null}
            </View>

            <View style={[styles.menuDock, { left: menuX, top: menuY, width: MENU_W }]}>
              <GlassCard style={styles.menu}>
                {page === "actions" ? (
                  <>
                    {canReply ? <MenuRow icon="arrow-undo-outline" label="Reply" onPress={() => onAction("reply")} /> : null}
                    {hasText ? <MenuRow icon="copy-outline" label="Copy" onPress={() => onAction("copy")} /> : null}
                    <MenuRow
                      icon={m.important ? "star" : "star-outline"}
                      label={m.important ? "Unstar" : "Star"}
                      onPress={() => onAction("star")}
                    />
                    {own && plain && hasText ? <MenuRow icon="pencil-outline" label="Edit" onPress={() => onAction("edit")} /> : null}
                    <MenuRow icon="trash-outline" label="Delete" destructive onPress={() => setPage("delete")} />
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
            </View>
          </Animated.View>
        ) : null}
      </View>
    </Modal>
  );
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
      <Ionicons name={icon} size={20} color={tint} />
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
  menu: { borderRadius: radius.lg, overflow: "hidden", paddingVertical: 4 },
  solid: { backgroundColor: colors.surface },
  row: {
    height: ROW_H,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 14,
  },
  rowPressed: { backgroundColor: "rgba(255,255,255,0.08)" },
  rowLabel: { ...type.subhead, flex: 1 },
  rule: { height: StyleSheet.hairlineWidth, backgroundColor: colors.separator, marginHorizontal: 12 },
});
