import { FlatList, Pressable, RefreshControl, StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { useQuery } from "@tanstack/react-query";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { api } from "@/lib/api";
import type { ImportantMessage } from "@/lib/types";
import { formatInboxTime } from "@/lib/format";
import { colors, space, type } from "@/theme";
import { EmptyState, LoadingState } from "@/components/EmptyState";
import { useVoiceBarInset } from "@/features/voice/VoiceMiniPlayer";

export const IMPORTANT_QUERY_KEY = ["important"] as const;

/** Starred messages across every chat, newest first (WhatsApp → Starred). */
export default function StarredScreen() {
  const insets = useSafeAreaInsets();
  const voiceBarInset = useVoiceBarInset();
  const router = useRouter();
  const q = useQuery({
    queryKey: IMPORTANT_QUERY_KEY,
    queryFn: async () => (await api.important()).messages,
  });

  const open = (m: ImportantMessage) =>
    router.push({ pathname: "/chat/[threadId]", params: { threadId: m.threadId, messageId: m.id } });

  return (
    <View style={[styles.screen, { paddingTop: insets.top + voiceBarInset }]}>
      <View style={styles.navBar}>
        <Text style={styles.largeTitle}>Starred</Text>
      </View>
      {q.isPending ? (
        <LoadingState />
      ) : q.isError ? (
        <EmptyState
          icon="cloud-offline-outline"
          title="Couldn't load starred messages"
          body={q.error instanceof Error ? q.error.message : undefined}
          actionLabel="Try again"
          onAction={() => void q.refetch()}
        />
      ) : (
        <FlatList
          data={q.data}
          keyExtractor={(m) => m.id}
          renderItem={({ item }) => <StarredRow message={item} onPress={open} />}
          ItemSeparatorComponent={() => <View style={styles.separator} />}
          ListEmptyComponent={
            <EmptyState
              icon="star-outline"
              title="No starred messages"
              body="Long-press a message and choose Star to keep it here."
            />
          }
          contentContainerStyle={q.data.length === 0 ? styles.emptyList : undefined}
          contentInsetAdjustmentBehavior="automatic"
          refreshControl={
            <RefreshControl
              refreshing={q.isFetching && !q.isPending}
              onRefresh={() => void q.refetch()}
              tintColor={colors.textSecondary}
            />
          }
        />
      )}
    </View>
  );
}

function StarredRow({ message: m, onPress }: { message: ImportantMessage; onPress: (m: ImportantMessage) => void }) {
  return (
    <Pressable
      onPress={() => onPress(m)}
      accessibilityRole="button"
      style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
    >
      <View style={styles.rowHead}>
        <Text style={styles.author} numberOfLines={1}>
          {m.authorName}
        </Text>
        <Ionicons name="chevron-forward" size={14} color={colors.textTertiary} />
        <Text style={styles.thread} numberOfLines={1}>
          {m.threadName}
        </Text>
        <Text style={styles.time}>{formatInboxTime(m.createdAt)}</Text>
      </View>
      <View style={styles.bubble}>
        <Text style={styles.body} numberOfLines={6}>
          {m.body || "📎 Attachment"}
        </Text>
        <View style={styles.bubbleMeta}>
          <Ionicons name="star" size={11} color={colors.bubbleMeta} />
        </View>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.screen },
  navBar: { paddingHorizontal: space.lg, paddingTop: space.sm, paddingBottom: space.sm },
  largeTitle: { ...type.largeTitle, color: colors.textPrimary },
  separator: { height: StyleSheet.hairlineWidth, backgroundColor: colors.separator, marginLeft: space.lg },
  emptyList: { flexGrow: 1 },
  row: { paddingHorizontal: space.lg, paddingVertical: space.md, gap: space.sm },
  rowPressed: { backgroundColor: colors.surface },
  rowHead: { flexDirection: "row", alignItems: "center", gap: 4 },
  author: { ...type.subhead, fontWeight: "600", color: colors.textPrimary, flexShrink: 1 },
  thread: { ...type.subhead, color: colors.textSecondary, flex: 1 },
  time: { ...type.footnote, color: colors.textSecondary },
  bubble: {
    alignSelf: "flex-start",
    backgroundColor: colors.bubbleIn,
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingTop: 7,
    paddingBottom: 8,
    maxWidth: "92%",
  },
  body: { ...type.bubble, color: colors.textPrimary },
  bubbleMeta: { alignSelf: "flex-end", marginTop: 2 },
});
