import { useCallback, useMemo, useState } from "react";
import { FlatList, Pressable, RefreshControl, StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors, space, type } from "@/theme";
import type { InboxThread } from "@/lib/types";
import { useInbox } from "@/features/inbox/useInbox";
import { useInboxTyping } from "@/features/inbox/useInboxTyping";
import { ChatRow } from "@/features/inbox/ChatRow";
import { FilterChips, type ChipDef, type InboxFilter } from "@/features/inbox/FilterChips";
import { SearchField } from "@/components/SearchField";
import { EmptyState, LoadingState } from "@/components/EmptyState";
import { useIsClient } from "@/features/session/me";

export default function ChatsScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const isClient = useIsClient();
  const { threads, isLoading, isRefreshing, error, refetch, clearUnread } = useInbox();
  const typing = useInboxTyping();
  const [filter, setFilter] = useState<InboxFilter>("all");

  const chips = useMemo<ChipDef[]>(() => {
    const list: ChipDef[] = [{ id: "all", label: "All" }];
    if (!isClient) {
      if (threads.some((t) => t.kind === "project")) {
        list.push({ id: "projects", label: "Projects", count: unreadChats(threads, (t) => t.kind === "project") });
      }
      if (threads.some((t) => t.kind === "client")) {
        list.push({ id: "clients", label: "Clients", count: unreadChats(threads, (t) => t.kind === "client") });
      }
      if (threads.some(isDirectMessage)) {
        list.push({ id: "direct", label: "DMs", count: unreadChats(threads, isDirectMessage) });
      }
    }
    return list;
  }, [threads, isClient]);

  const visible = useMemo(() => {
    return threads.filter((t) => {
      if (filter === "projects" && t.kind !== "project") return false;
      if (filter === "direct" && !isDirectMessage(t)) return false;
      if (filter === "clients" && t.kind !== "client") return false;
      return true;
    });
  }, [threads, filter]);

  const open = useCallback(
    (thread: InboxThread) => {
      clearUnread(thread.id);
      router.push({ pathname: "/chat/[threadId]", params: { threadId: thread.id } });
    },
    [router, clearUnread],
  );

  const header = (
    <View>
      <View style={styles.titleBlock}>
        <Text style={styles.largeTitle}>Chats</Text>
      </View>
      <Pressable onPress={() => router.push("/search")} accessibilityRole="button" accessibilityLabel="Search">
        <View pointerEvents="none">
          <SearchField value="" onChangeText={() => {}} placeholder="Search" />
        </View>
      </Pressable>
      <FilterChips chips={chips} value={filter} onChange={setFilter} />
    </View>
  );

  const blocked = isLoading || (error != null && threads.length === 0);

  return (
    <View style={[styles.screen, { paddingTop: insets.top }]}>
      {/* Chats are created on the Nizek panel; the app only shows them. */}
      <FlatList
        data={blocked ? [] : visible}
        keyExtractor={(t) => t.id}
        renderItem={({ item }) => <ChatRow thread={item} typing={typing.has(item.id)} onPress={open} />}
        ListHeaderComponent={header}
        ItemSeparatorComponent={Separator}
        ListEmptyComponent={
          isLoading ? (
            <LoadingState />
          ) : error && threads.length === 0 ? (
            <EmptyState
              icon="cloud-offline-outline"
              title="Couldn't load chats"
              body={error instanceof Error ? error.message : undefined}
              actionLabel="Try again"
              onAction={() => void refetch()}
            />
          ) : (
            <EmptyState
              icon="chatbubbles-outline"
              title="No chats yet"
              body={
                isClient
                  ? "Your project chat will appear here once it is enabled."
                  : "Chats you are part of on the Nizek panel will appear here."
              }
            />
          )
        }
        contentContainerStyle={blocked || visible.length === 0 ? styles.emptyList : undefined}
        contentInsetAdjustmentBehavior="automatic"
        refreshControl={
          <RefreshControl refreshing={isRefreshing} onRefresh={() => void refetch()} tintColor={colors.textSecondary} />
        }
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
        initialNumToRender={14}
      />
    </View>
  );
}

function Separator() {
  return <View style={styles.separator} />;
}

/** A person-to-person chat. Comment threads share the direct kind and stay out of DMs. */
function isDirectMessage(thread: InboxThread): boolean {
  return thread.oneToOne === true;
}

/** Chats in this list that still have something unread. Absent when that is zero. */
function unreadChats(threads: InboxThread[], match: (thread: InboxThread) => boolean): number | undefined {
  const count = threads.reduce((sum, thread) => sum + (match(thread) && thread.unread > 0 ? 1 : 0), 0);
  return count > 0 ? count : undefined;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.screen },
  titleBlock: {
    paddingHorizontal: space.lg,
    paddingTop: space.sm,
    paddingBottom: space.md,
  },
  largeTitle: { ...type.largeTitle, color: colors.textPrimary },
  separator: { height: StyleSheet.hairlineWidth, backgroundColor: colors.separator, marginLeft: 80 },
  emptyList: { flexGrow: 1 },
});
