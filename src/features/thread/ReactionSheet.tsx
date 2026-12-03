import { memo, useMemo, useRef } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Animated from "react-native-reanimated";
import { useSheetMotion } from "@/components/sheet-motion";
import { REACTION_EMOJIS, type Message } from "@/lib/types";
import { colors, radius, space, type } from "@/theme";

const QUICK = REACTION_EMOJIS.slice(0, 8);

type Props = {
  message: Message | null;
  memberId: string;
  memberNames: Record<string, string>;
  onClose: () => void;
  onReact: (messageId: string, emoji: string) => void;
};

export const ReactionSheet = memo(function ReactionSheet({
  message,
  memberId,
  memberNames,
  onClose,
  onReact,
}: Props) {
  const visible = message != null;
  const held = useRef<Message | null>(null);
  if (message) held.current = message;
  const shown = message ?? held.current;
  const { mounted, backdropStyle, sheetStyle } = useSheetMotion(visible, () => {
    held.current = null;
  });
  const insets = useSafeAreaInsets();
  const mine = useMemo(() => {
    if (!shown) return null;
    return shown.reactions.find((r) => r.memberIds.includes(memberId))?.emoji ?? null;
  }, [shown, memberId]);

  if (!mounted || !shown) return null;

  const pick = (emoji: string) => {
    onReact(shown.id, emoji);
    onClose();
  };

  return (
    <Modal visible={mounted} transparent animationType="none" onRequestClose={onClose} statusBarTranslucent>
      <View style={styles.root}>
        <Animated.View style={[styles.backdrop, backdropStyle]}>
          <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close reactions" />
        </Animated.View>
        <Animated.View style={[styles.card, sheetStyle, { paddingBottom: Math.max(insets.bottom, space.sm) }]}>
          <View style={styles.grabber} />
          <Text style={styles.title}>Reactions</Text>
          <View style={styles.quick}>
            {QUICK.map((emoji) => {
              const selected = mine === emoji;
              return (
                <Pressable
                  key={emoji}
                  onPress={() => pick(emoji)}
                  style={[styles.quickEmoji, selected && styles.quickEmojiOn]}
                  accessibilityRole="button"
                  accessibilityLabel={selected ? `Remove ${emoji}` : `React with ${emoji}`}
                >
                  <Text style={styles.quickEmojiText}>{emoji}</Text>
                </Pressable>
              );
            })}
          </View>
          <ScrollView style={styles.list} contentContainerStyle={styles.listContent}>
            {shown.reactions.map((group) => (
              <View key={group.emoji} style={styles.group}>
                <Pressable
                  onPress={() => pick(group.emoji)}
                  style={styles.groupHead}
                  accessibilityRole="button"
                  accessibilityLabel={
                    group.memberIds.includes(memberId) ? `Remove your ${group.emoji}` : `React with ${group.emoji}`
                  }
                >
                  <Text style={styles.groupEmoji}>{group.emoji}</Text>
                  <Text style={styles.groupCount}>{group.memberIds.length}</Text>
                </Pressable>
                {group.memberIds.map((id) => (
                  <Text key={id} style={styles.name} numberOfLines={1}>
                    {id === memberId ? "You" : memberNames[id]?.trim() || "Someone"}
                  </Text>
                ))}
              </View>
            ))}
          </ScrollView>
        </Animated.View>
      </View>
    </Modal>
  );
});

const styles = StyleSheet.create({
  root: { flex: 1, justifyContent: "flex-end" },
  backdrop: { ...StyleSheet.absoluteFill, backgroundColor: "rgba(0,0,0,0.45)" },
  card: {
    marginHorizontal: space.sm,
    maxHeight: "70%",
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    paddingTop: space.sm,
  },
  grabber: {
    alignSelf: "center",
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.separator,
    marginBottom: space.sm,
  },
  title: { ...type.body, color: colors.textPrimary, fontWeight: "600", paddingHorizontal: space.md, marginBottom: space.sm },
  quick: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: space.xs,
    paddingHorizontal: space.md,
    marginBottom: space.sm,
  },
  quickEmoji: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
  },
  quickEmojiOn: { backgroundColor: colors.reactionChipBg },
  quickEmojiText: { fontSize: 22 },
  list: { flexGrow: 0 },
  listContent: { paddingHorizontal: space.md, paddingBottom: space.md, gap: space.md },
  group: { gap: 2 },
  groupHead: { flexDirection: "row", alignItems: "center", gap: space.xs, minHeight: 44 },
  groupEmoji: { fontSize: 22 },
  groupCount: { ...type.footnote, color: colors.textSecondary },
  name: { ...type.body, color: colors.textPrimary, paddingLeft: 36 },
});
