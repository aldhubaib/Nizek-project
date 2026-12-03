import { Platform, Pressable, StyleSheet, Text, TextInput, View, type StyleProp, type ViewStyle } from "react-native";
import type { ReactNode } from "react";
import { Ionicons } from "@expo/vector-icons";
import RawMaskedView from "@react-native-masked-view/masked-view";
import { BlurView } from "expo-blur";
import { GlassView } from "expo-glass-effect";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { ThreadMeta } from "@/lib/types";
import { firstName, formatUnreadBadge } from "@/lib/format";
import { colors, memberColor, space, type } from "@/theme";
import { liquidGlass } from "@/components/liquid-glass";
import { Avatar } from "@/components/Avatar";
import { ClientChip } from "@/components/ClientChip";

// The package's types target an older React class component.
const MaskedView = RawMaskedView as unknown as (props: {
  style?: StyleProp<ViewStyle>;
  pointerEvents?: "none";
  maskElement: ReactNode;
  children?: ReactNode;
}) => ReactNode;

/** How tall the floating controls are, under the status bar. The list clears this. */
export const HEADER_ROW = 56;

/** Fade under a docked bar. `extend` reaches past the bar to the screen bottom. */
export function DockShade({ extend, children }: { extend: number; children: ReactNode }) {
  return (
    <View>
      <View pointerEvents="none" style={[styles.dockShade, { bottom: -extend }]}>
        <EdgeFade edge="bottom" />
      </View>
      {children}
    </View>
  );
}

/** Strongest at the phone edge, gone at the inner edge of the bar. No plate. */
const TOP_SHADE =
  "linear-gradient(to bottom, rgba(0,0,0,0.55) 0%, rgba(0,0,0,0.18) 58%, rgba(0,0,0,0) 100%)";
const BOTTOM_SHADE =
  "linear-gradient(to bottom, rgba(0,0,0,0) 0%, rgba(0,0,0,0.18) 42%, rgba(0,0,0,0.55) 100%)";
const TOP_MASK = "linear-gradient(to bottom, black 0%, transparent 100%)";
const BOTTOM_MASK = "linear-gradient(to bottom, transparent 0%, black 100%)";

/**
 * A fade. Blur and darkness are strongest at the phone edge and reach nothing
 * at the inner edge of this box.
 */
export function EdgeFade({ edge }: { edge: "top" | "bottom" }) {
  const top = edge === "top";
  // Android BlurView clips this fade. A solid shade is the same edge, without the blur view.
  if (Platform.OS === "android") {
    return (
      <View
        pointerEvents="none"
        style={[styles.edge, styles.edgeFill, { experimental_backgroundImage: top ? TOP_SHADE : BOTTOM_SHADE }]}
      />
    );
  }
  return (
    <View pointerEvents="none" style={styles.edge}>
      <MaskedView
        pointerEvents="none"
        style={styles.edgeFill}
        maskElement={
          <View style={[styles.mask, { experimental_backgroundImage: top ? TOP_MASK : BOTTOM_MASK }]} />
        }
      >
        <BlurView intensity={100} tint="dark" blurMethod="dimezisBlurView" style={styles.edgeFill} />
      </MaskedView>
      <View
        pointerEvents="none"
        style={[styles.edgeFill, { experimental_backgroundImage: top ? TOP_SHADE : BOTTOM_SHADE }]}
      />
    </View>
  );
}

/**
 * Floating chat bar. A glass back bubble on the left, a glass island in the
 * middle (avatar, name, and the client badge). Search sits on the right.
 * Behind the controls, the chat blurs and darkens toward the top of the phone.
 * While searching, the island gives way to a field and a close button.
 */
export function ChatHeader({
  meta,
  title,
  typingNames,
  inboxUnread,
  onBack,
  onSearch,
  onOpenInfo,
  searching = false,
  query = "",
  onQuery,
  onCloseSearch,
}: {
  meta: ThreadMeta | null;
  title: string;
  typingNames: string[];
  inboxUnread: number;
  onBack: () => void;
  onSearch: () => void;
  /** Tap the center island → Chat Info. */
  onOpenInfo?: () => void;
  searching?: boolean;
  query?: string;
  onQuery?: (query: string) => void;
  onCloseSearch?: () => void;
}) {
  const insets = useSafeAreaInsets();
  const typing = typingLabel(typingNames);
  const count = formatUnreadBadge(inboxUnread);
  return (
    <View style={styles.overlay} pointerEvents="box-none">
      <View pointerEvents="none" style={[styles.fade, { height: insets.top + HEADER_ROW }]}>
        <EdgeFade edge="top" />
      </View>

      {searching ? (
        <View style={[styles.searchRow, { marginTop: insets.top }]}>
          <Bubble style={styles.searchField}>
            <Ionicons name="search" size={20} color={colors.textSecondary} />
            <TextInput
              value={query}
              onChangeText={onQuery}
              placeholder="Search"
              placeholderTextColor={colors.placeholder}
              style={styles.searchInput}
              autoFocus
              autoCorrect={false}
              autoCapitalize="none"
              returnKeyType="search"
              keyboardAppearance="dark"
              selectionColor={colors.primary}
              accessibilityLabel="Search this chat"
            />
            {query.length > 0 ? (
              <Pressable onPress={() => onQuery?.("")} hitSlop={8} accessibilityRole="button" accessibilityLabel="Clear search">
                <Ionicons name="close-circle" size={20} color={colors.textSecondary} />
              </Pressable>
            ) : null}
          </Bubble>
          <Pressable onPress={onCloseSearch} accessibilityRole="button" accessibilityLabel="Close search">
            <Bubble style={styles.iconBubble}>
              <Ionicons name="close" size={26} color={colors.textPrimary} />
            </Bubble>
          </Pressable>
        </View>
      ) : (
        <View style={[styles.row, { marginTop: insets.top }]} pointerEvents="box-none">
          <Pressable onPress={onBack} accessibilityRole="button" accessibilityLabel="Back" style={styles.back}>
            <Bubble style={styles.backBubble}>
              <Ionicons name="chevron-back" size={26} color={colors.textPrimary} />
              {count ? <Text style={styles.backCount}>{count}</Text> : null}
            </Bubble>
          </Pressable>

          <Pressable
            onPress={onOpenInfo}
            disabled={!onOpenInfo || !meta}
            accessibilityRole="button"
            accessibilityLabel={`${title}, chat info`}
            style={styles.islandPress}
          >
            <Bubble style={styles.island}>
              {meta ? (
                <Avatar
                  uri={meta.avatarUrl}
                  name={meta.title}
                  size={32}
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
          </Pressable>

          <Pressable onPress={onSearch} accessibilityRole="button" accessibilityLabel="Search this chat" style={styles.search}>
            <Bubble style={styles.iconBubble}>
              <Ionicons name="search-outline" size={24} color={colors.textPrimary} />
            </Bubble>
          </Pressable>
        </View>
      )}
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
  edge: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, overflow: "hidden" },
  edgeFill: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0 },
  mask: { flex: 1 },
  dockShade: { position: "absolute", top: 0, left: 0, right: 0 },
  row: { height: HEADER_ROW, alignItems: "center", justifyContent: "center" },
  back: { position: "absolute", left: space.sm, top: 5 },
  backBubble: {
    height: 46,
    minWidth: 46,
    paddingHorizontal: 10,
    borderRadius: 23,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  backCount: { fontSize: 17, fontWeight: "600", color: colors.textPrimary, marginRight: 2 },
  islandPress: { maxWidth: "60%" },
  island: {
    maxWidth: "100%",
    minHeight: 48,
    paddingLeft: 5,
    paddingRight: 14,
    paddingVertical: 4,
    borderRadius: 24,
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    overflow: "hidden",
  },
  islandText: { flexShrink: 1, gap: 1 },
  nameRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  search: { position: "absolute", right: space.sm, top: 5 },
  iconBubble: {
    width: 46,
    height: 46,
    borderRadius: 23,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  searchRow: {
    height: HEADER_ROW,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: space.sm,
    gap: space.sm,
  },
  searchField: {
    flex: 1,
    height: 44,
    borderRadius: 22,
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    paddingHorizontal: space.md,
    overflow: "hidden",
  },
  searchInput: { flex: 1, ...type.body, color: colors.textPrimary, padding: 0 },
  avatarPlaceholder: { width: 32, height: 32, borderRadius: 16, backgroundColor: colors.surfaceElevated },
  title: { fontSize: 16, fontWeight: "600", color: colors.textPrimary, flexShrink: 1 },
  typing: { ...type.caption, color: colors.primaryStrong },
  bubbleSolid: { backgroundColor: "rgba(28, 28, 30, 0.92)" },
});
