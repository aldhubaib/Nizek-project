import { useCallback, useMemo, useState } from "react";
import { FlatList, RefreshControl, StyleSheet, Text, View } from "react-native";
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
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<InboxFilter>("all");

  const chips = useMemo<ChipDef[]>(() => {
    const unread = threads.filter((t) => t.unread > 0).length;
    const list: ChipDef[] = [
      { id: "all", label: "All" },
      { id: "unread", label: "Unread", count: unread },
    ];
    if (!isClient) {
      if (threads.some((t) => t.kind === "project")) list.push({ id: "projects", label: "Projects" });
      if (threads.some((t) => t.kind === "direct")) list.push({ id: "direct", label: "Direct" });
      if (threads.some((t) => t.kind === "client")) list.push({ id: "clients", label: "Clients" });
    }
    return list;
  }, [threads, isClient]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return threads.filter((t) => {
      if (filter === "unread" && t.unread <= 0) return false;
      if (filter === "projects" && t.kind !== "project") return false;
      if (filter === "direct" && t.kind !== "direct") return false;
      if (filter === "clients" && t.kind !== "client") return false;
      if (!q) return true;
      return (
        t.name.toLowerCase().includes(q) ||
        t.lastMessage.toLowerCase().includes(q) ||
        t.subtitle.toLowerCase().includes(q)
      );
    });
  }, [threads, filter, query]);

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
      <SearchField value={query} onChangeText={setQuery} />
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
              icon={query ? "search-outline" : "chatbubbles-outline"}
              title={query ? "No results" : filter === "unread" ? "You're all caught up" : "No chats yet"}
              body={
                query
                  ? `Nothing matches “${query}”.`
                  : filter === "unread"
                    ? "New messages will show up here."
                    : isClient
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
