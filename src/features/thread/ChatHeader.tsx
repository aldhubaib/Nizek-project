import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from "react-native";
import type { ReactNode } from "react";
import { Ionicons } from "@expo/vector-icons";
import { GlassView } from "expo-glass-effect";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { ThreadMeta } from "@/lib/types";
import { firstName, formatUnreadBadge } from "@/lib/format";
import { colors, memberColor, space, type } from "@/theme";
import { liquidGlass } from "@/components/liquid-glass";
import { Avatar } from "@/components/Avatar";
import { ClientChip } from "@/components/ClientChip";

/** How tall the floating controls are, under the status bar. The list clears this. */
export const HEADER_ROW = 52;

const FADE = [1, 0.98, 0.92, 0.8, 0.62, 0.42, 0.24, 0.12, 0.04];

/**
 * Floating chat bar. A glass back bubble on the left, a glass island in the
 * middle (avatar, name, and the client badge). Search sits on the right.
 * The top of the screen fades to black, starting below the buttons, so they pop.
 */
export function ChatHeader({
  meta,
  title,
  typingNames,
  inboxUnread,
  onBack,
  onSearch,
}: {
  meta: ThreadMeta | null;
  title: string;
  typingNames: string[];
  inboxUnread: number;
  onBack: () => void;
  onSearch: () => void;
}) {
  const insets = useSafeAreaInsets();
  const typing = typingLabel(typingNames);
  const count = formatUnreadBadge(inboxUnread);

  return (
    <View style={styles.overlay} pointerEvents="box-none">
      <View pointerEvents="none" style={[styles.fade, { height: insets.top + HEADER_ROW + 44 }]}>
        {FADE.map((opacity, i) => (
          <View key={i} style={[styles.fadeBand, { backgroundColor: `rgba(0,0,0,${opacity})` }]} />
        ))}
      </View>

      <View style={[styles.row, { marginTop: insets.top }]} pointerEvents="box-none">
        <Pressable onPress={onBack} accessibilityRole="button" accessibilityLabel="Back" style={styles.back}>
          <Bubble style={styles.backBubble}>
            <Ionicons name="chevron-back" size={22} color={colors.textPrimary} />
            {count ? <Text style={styles.backCount}>{count}</Text> : null}
          </Bubble>
        </Pressable>

        <Bubble style={styles.island}>
          {meta ? (
            <Avatar
              uri={meta.avatarUrl}
              name={meta.title}
              size={28}
              color={memberColor(meta.threadId)}
              glyph={glyphFor(meta)}
              mark={meta.kind === "client" ? "people" : null}
            />
          ) : (
            <View style={styles.avatarPlaceholder} />
          )}
          <View style={styles.islandText}>
            <View style={styles.nameRow}>
              <Text style={styles.title} numberOfLines={1}>
                {title}
              </Text>
              {meta?.kind === "client" ? <ClientChip /> : null}
            </View>
            {typing ? (
              <Text style={styles.typing} numberOfLines={1}>
                {typing}
              </Text>
            ) : null}
          </View>
        </Bubble>

        <Pressable onPress={onSearch} accessibilityRole="button" accessibilityLabel="Search this chat" style={styles.search}>
          <Bubble style={styles.searchBubble}>
            <Ionicons name="search-outline" size={20} color={colors.textPrimary} />
          </Bubble>
        </Pressable>
      </View>
    </View>
  );
}

function Bubble({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  if (liquidGlass()) {
    return (
      <GlassView glassEffectStyle="regular" colorScheme="dark" isInteractive style={style}>
        {children}
      </GlassView>
    );
  }
  return <View style={[style, styles.bubbleSolid]}>{children}</View>;
}

function glyphFor(meta: ThreadMeta): "megaphone" | "people" | "briefcase" | null {
  if (meta.avatarUrl) return null;
  switch (meta.kind) {
    case "announcements":
      return "megaphone";
    case "project":
      return "briefcase";
    case "group":
    case "task":
    case "note-comment":
    case "task-comment":
      return "people";
    default:
      return null;
  }
}

export function typingLabel(names: string[]): string | null {
  if (names.length === 0) return null;
  const short = names.map(firstName);
  if (short.length === 1) return `${short[0]} is typing…`;
  if (short.length === 2) return `${short[0]} and ${short[1]} are typing…`;
  return `${short[0]} and ${short.length - 1} others are typing…`;
}

const styles = StyleSheet.create({
  overlay: { position: "absolute", top: 0, left: 0, right: 0, zIndex: 20 },
  fade: { position: "absolute", top: 0, left: 0, right: 0 },
  fadeBand: { flex: 1 },
  row: { height: HEADER_ROW, alignItems: "center", justifyContent: "center" },
  back: { position: "absolute", left: space.sm, top: 6 },
  backBubble: {
    height: 40,
    minWidth: 40,
    paddingHorizontal: 8,
    borderRadius: 20,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  backCount: { ...type.footnote, color: colors.textPrimary, fontWeight: "600", marginRight: 4 },
  island: {
    maxWidth: "56%",
    minHeight: 44,
    paddingLeft: 6,
    paddingRight: 12,
    paddingVertical: 6,
    borderRadius: 22,
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    overflow: "hidden",
  },
  islandText: { flexShrink: 1, gap: 1 },
  nameRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  search: { position: "absolute", right: space.sm, top: 6 },
  searchBubble: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  avatarPlaceholder: { width: 28, height: 28, borderRadius: 14, backgroundColor: colors.surfaceElevated },
  title: { ...type.subhead, fontWeight: "600", color: colors.textPrimary, flexShrink: 1 },
  typing: { ...type.caption, color: colors.primaryStrong },
  bubbleSolid: { backgroundColor: "rgba(28, 28, 30, 0.92)" },
});
