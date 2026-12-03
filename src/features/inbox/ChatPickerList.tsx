import { FlatList, Pressable, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { Avatar } from "@/components/Avatar";
import { ClientChip } from "@/components/ClientChip";
import { EmptyState, LoadingState } from "@/components/EmptyState";
import type { InboxThread } from "@/lib/types";
import { avatarSize, colors, space, type } from "@/theme";

function avatarGlyph(thread: InboxThread): "megaphone" | "people" | "briefcase" | null {
  if (thread.kind === "announcements") return "megaphone";
  if (thread.kind === "project" && !thread.logoUrl) return "briefcase";
  return null;
}

function subtitleFor(thread: InboxThread): string {
  if (thread.subtitle) return thread.subtitle;
  switch (thread.kind) {
    case "project":
      return "Project chat";
    case "client":
      return "Client chat";
    case "direct":
      return "Direct message";
    default:
      return "";
  }
}

type Props = {
  threads: InboxThread[];
  loading?: boolean;
  query: string;
  onPick: (thread: InboxThread) => void;
  accessibilityVerb?: string;
  bottomInset?: number;
};

/** Shared chat picker used by Share and Forward. */
export function ChatPickerList({
  threads,
  loading,
  query,
  onPick,
  accessibilityVerb = "Send to",
  bottomInset = 0,
}: Props) {
  return (
    <FlatList
      data={threads}
      keyExtractor={(t) => t.id}
      keyboardDismissMode="on-drag"
      keyboardShouldPersistTaps="handled"
      ItemSeparatorComponent={Separator}
      contentContainerStyle={
        threads.length === 0 ? styles.emptyList : { paddingBottom: Math.max(bottomInset, space.lg) }
      }
      renderItem={({ item }) => {
        const uri = item.logoUrl ?? item.peerImageUrl;
        const client = item.kind === "client";
        const sub = subtitleFor(item);
        return (
          <Pressable
            onPress={() => onPick(item)}
            accessibilityRole="button"
            accessibilityLabel={`${accessibilityVerb} ${item.name}`}
            style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
          >
            <Avatar
              uri={uri}
              name={item.name}
              color={item.avatar}
              size={avatarSize.row}
              glyph={avatarGlyph(item)}
              mark={client ? "people" : null}
            />
            <View style={styles.rowBody}>
              <View style={styles.nameRow}>
                <Text style={styles.rowName} numberOfLines={1}>
                  {item.name}
                </Text>
                {client ? <ClientChip /> : null}
              </View>
              {sub ? (
                <Text style={styles.rowSub} numberOfLines={1}>
                  {sub}
                </Text>
              ) : null}
            </View>
            <Ionicons name="chevron-forward" size={18} color={colors.textTertiary} />
          </Pressable>
        );
      }}
      ListEmptyComponent={
        loading ? (
          <LoadingState />
        ) : (
          <EmptyState
            icon="chatbubbles-outline"
            title={query.trim() ? "No matching chats" : "No writable chats"}
            body={query.trim() ? "Try a different name." : "Open a chat you can send messages to."}
          />
        )
      }
    />
  );
}

function Separator() {
  return <View style={styles.separator} />;
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: space.lg,
    paddingVertical: 10,
    gap: space.md,
    backgroundColor: colors.screen,
  },
  rowPressed: { backgroundColor: colors.surface },
  rowBody: { flex: 1, minWidth: 0, gap: 2 },
  nameRow: { flexDirection: "row", alignItems: "center", gap: space.xs },
  rowName: { ...type.rowTitle, color: colors.textPrimary, flexShrink: 1 },
  rowSub: { ...type.subhead, color: colors.textSecondary },
  separator: { height: StyleSheet.hairlineWidth, backgroundColor: colors.separator, marginLeft: 80 },
  emptyList: { flexGrow: 1 },
});
