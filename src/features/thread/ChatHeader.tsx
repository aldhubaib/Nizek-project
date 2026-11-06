import { Pressable, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { ThreadMeta } from "@/lib/types";
import { firstName, formatUnreadBadge } from "@/lib/format";
import { colors, memberColor, space, type } from "@/theme";
import { Avatar } from "@/components/Avatar";

/** WhatsApp chat nav bar: back + unread count, avatar, title, live subtitle. */
export function ChatHeader({
  meta,
  title,
  typingNames,
  inboxUnread,
  onBack,
}: {
  meta: ThreadMeta | null;
  title: string;
  typingNames: string[];
  inboxUnread: number;
  onBack: () => void;
}) {
  const insets = useSafeAreaInsets();
  const subtitle = typingLabel(typingNames) ?? meta?.subtitle ?? "";

  return (
    <View style={[styles.bar, { paddingTop: insets.top }]}>
      <Pressable onPress={onBack} hitSlop={10} accessibilityRole="button" accessibilityLabel="Back" style={styles.back}>
        <Ionicons name="chevron-back" size={30} color={colors.primary} />
        {inboxUnread > 0 ? <Text style={styles.backCount}>{formatUnreadBadge(inboxUnread)}</Text> : null}
      </Pressable>

      <View style={styles.center}>
        {meta ? (
          <Avatar
            uri={meta.avatarUrl}
            name={meta.title}
            size={36}
            color={memberColor(meta.threadId)}
            glyph={glyphFor(meta)}
          />
        ) : (
          <View style={styles.avatarPlaceholder} />
        )}
        <View style={{ flex: 1 }}>
          <Text style={styles.title} numberOfLines={1}>
            {title}
          </Text>
          {subtitle ? (
            <Text style={[styles.subtitle, typingNames.length > 0 && styles.typing]} numberOfLines={1}>
              {subtitle}
            </Text>
          ) : null}
        </View>
      </View>
    </View>
  );
}

function glyphFor(meta: ThreadMeta): "megaphone" | "people" | "briefcase" | null {
  if (meta.avatarUrl) return null;
  switch (meta.kind) {
    case "announcements":
      return "megaphone";
    case "project":
    case "client":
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
  bar: {
    backgroundColor: colors.headerBg,
    flexDirection: "row",
    alignItems: "center",
    paddingRight: space.md,
    paddingBottom: 6,
    minHeight: 44,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.separator,
  },
  back: { flexDirection: "row", alignItems: "center", paddingLeft: 2, paddingRight: 4, height: 44 },
  backCount: { ...type.subhead, color: colors.primary, fontWeight: "600", marginLeft: -4 },
  center: { flex: 1, flexDirection: "row", alignItems: "center", gap: space.sm },
  avatarPlaceholder: { width: 36, height: 36, borderRadius: 18, backgroundColor: colors.surfaceElevated },
  title: { ...type.title, color: colors.textPrimary },
  subtitle: { ...type.footnote, color: colors.textSecondary, marginTop: 1 },
  typing: { color: colors.primaryStrong },
});
