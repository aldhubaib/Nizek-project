import { memo, useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import { FlatList, Pressable, RefreshControl, StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { colors, space, type } from "@/theme";
import type { InboxThread } from "@/lib/types";
import { inboxAttention, useInbox } from "@/features/inbox/useInbox";
import { useInboxTyping } from "@/features/inbox/useInboxTyping";
import { ChatRow } from "@/features/inbox/ChatRow";
import { ChatPeek } from "@/features/inbox/ChatPeek";
import { FilterChips, type ChipDef, type InboxFilter } from "@/features/inbox/FilterChips";
import { NewDmSheet } from "@/features/inbox/NewDmSheet";
import { NewGroupSheet } from "@/features/inbox/NewGroupSheet";
import { SearchField } from "@/components/SearchField";
import { EmptyState, LoadingState } from "@/components/EmptyState";
import { useIsClient, useMe } from "@/features/session/me";
import { useVoiceBarInset } from "@/features/voice/VoiceMiniPlayer";

export default function ChatsScreen() {
  const insets = useSafeAreaInsets();
  const voiceBarInset = useVoiceBarInset();
  const router = useRouter();
  const isClient = useIsClient();
  const { threads, isLoading, isRefreshing, error, refetch, clearUnread, rememberUnread, markReadThread } = useInbox();
  const typing = useInboxTyping();
  const me = useMe();
  const [filter, setFilter] = useState<InboxFilter>("all");
  const [swipedId, setSwipedId] = useState<string | null>(null);
  const [peek, setPeek] = useState<InboxThread | null>(null);
  const [newDmOpen, setNewDmOpen] = useState(false);
  const [newGroupOpen, setNewGroupOpen] = useState(false);
  const isSystemAdmin = me.user.systemRole === "ADMIN";

  const chips = useMemo<ChipDef[]>(() => {
    const list: ChipDef[] = [{ id: "all", label: "All" }];
    if (!isClient) {
      if (threads.some((t) => t.kind === "project")) {
        list.push({ id: "projects", label: "Projects", count: unreadChats(threads, (t) => t.kind === "project") });
      }
      if (threads.some((t) => t.kind === "group")) {
        list.push({ id: "groups", label: "Groups", count: unreadChats(threads, (t) => t.kind === "group") });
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
      if (filter === "groups" && t.kind !== "group") return false;
      if (filter === "direct" && !isDirectMessage(t)) return false;
      if (filter === "clients" && t.kind !== "client") return false;
      return true;
    });
  }, [threads, filter]);

  const open = useCallback(
    (thread: InboxThread) => {
      setSwipedId(null);
      clearUnread(thread.id);
      router.push({ pathname: "/chat/[threadId]", params: { threadId: thread.id } });
    },
    [router, clearUnread],
  );

  const onUnreadAction = useCallback(
    (thread: InboxThread) => {
      setSwipedId(null);
      if (inboxAttention(thread) > 0) markReadThread(thread.id);
      else rememberUnread(thread.id);
    },
    [markReadThread, rememberUnread],
  );

  const onPeek = useCallback((thread: InboxThread) => {
    setSwipedId(null);
    setPeek(thread);
  }, []);

  const onSwipe = useCallback((threadId: string, openSwipe: boolean) => {
    setSwipedId(openSwipe ? threadId : null);
  }, []);

  const clearSwipe = useCallback(() => setSwipedId(null), []);

  // Typing ticks must not recreate renderItem — FlatList refreshes via extraData.
  const typingRef = useRef(typing);
  useLayoutEffect(() => {
    typingRef.current = typing;
  }, [typing]);

  const renderItem = useCallback(
    ({ item }: { item: InboxThread }) => (
      <InboxListRow
        thread={item}
        typingLabel={typingRef.current[item.id] ?? null}
        swiped={swipedId === item.id}
        onSwipe={onSwipe}
        onPress={open}
        onPeek={onPeek}
        onUnreadAction={onUnreadAction}
      />
    ),
    [swipedId, onSwipe, open, onPeek, onUnreadAction],
  );

  const listExtra = useMemo(() => ({ swipedId, typing }), [swipedId, typing]);

  const header = useMemo(
    () => (
      <View>
        <View style={styles.titleBlock}>
          <Text style={styles.largeTitle}>Chats</Text>
          {!isClient ? (
            <NewMessageButton onPress={() => setNewDmOpen(true)} />
          ) : null}
        </View>
        <Pressable onPress={() => router.push("/search")} accessibilityRole="button" accessibilityLabel="Search">
          <View pointerEvents="none">
            <SearchField value="" onChangeText={() => {}} placeholder="Search" />
          </View>
        </Pressable>
        <FilterChips chips={chips} value={filter} onChange={setFilter} />
      </View>
    ),
    [router, chips, filter, isClient],
  );

  const blocked = isLoading || (error != null && threads.length === 0);

  return (
    <View style={[styles.screen, { paddingTop: insets.top + voiceBarInset }]}>
      {/* Chats are created on the Nizek panel; the app only shows them. */}
      <FlatList
        data={blocked ? [] : visible}
        keyExtractor={threadKey}
        renderItem={renderItem}
        extraData={listExtra}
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
        onScrollBeginDrag={clearSwipe}
        initialNumToRender={14}
      />
      {peek ? <ChatPeek thread={peek} memberId={me.user.id} onClose={() => setPeek(null)} /> : null}
      {!isClient ? (
        <NewDmSheet
          visible={newDmOpen}
          onClose={() => setNewDmOpen(false)}
          onCreateGroup={isSystemAdmin ? () => setNewGroupOpen(true) : undefined}
        />
      ) : null}
      {isSystemAdmin ? (
        <NewGroupSheet visible={newGroupOpen} onClose={() => setNewGroupOpen(false)} />
      ) : null}
    </View>
  );
}

const threadKey = (t: InboxThread) => t.id;

/** Keeps ChatRow memo effective: swipe callback identity is stable per thread id. */
const InboxListRow = memo(function InboxListRow({
  thread,
  typingLabel,
  swiped,
  onSwipe,
  onPress,
  onPeek,
  onUnreadAction,
}: {
  thread: InboxThread;
  typingLabel: string | null;
  swiped: boolean;
  onSwipe: (threadId: string, open: boolean) => void;
  onPress: (thread: InboxThread) => void;
  onPeek: (thread: InboxThread) => void;
  onUnreadAction: (thread: InboxThread) => void;
}) {
  const handleSwipe = useCallback((open: boolean) => onSwipe(thread.id, open), [onSwipe, thread.id]);
  return (
    <ChatRow
      thread={thread}
      typingLabel={typingLabel}
      swiped={swiped}
      onSwipe={handleSwipe}
      onPress={onPress}
      onPeek={onPeek}
      onUnreadAction={onUnreadAction}
    />
  );
});

function Separator() {
  return <View style={styles.separator} />;
}

/** Filled plus. 32pt so it stays inside the 34pt Chats title. Hit slop keeps a 44pt target. */
function NewMessageButton({ onPress }: { onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel="New message"
      hitSlop={6}
      style={({ pressed }) => [styles.compose, pressed && styles.composePressed]}
    >
      <View style={styles.plus}>
        <View style={styles.plusBar} />
        <View style={[styles.plusBar, styles.plusBarVertical]} />
      </View>
    </Pressable>
  );
}

/** A person-to-person chat. Comment threads share the direct kind and stay out of DMs. */
function isDirectMessage(thread: InboxThread): boolean {
  return thread.oneToOne === true;
}

/** Chats in this list that still need attention. Absent when that is zero. */
function unreadChats(threads: InboxThread[], match: (thread: InboxThread) => boolean): number | undefined {
  const count = threads.reduce((sum, thread) => sum + (match(thread) && inboxAttention(thread) > 0 ? 1 : 0), 0);
  return count > 0 ? count : undefined;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.screen },
  titleBlock: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: space.lg,
    paddingTop: space.sm,
    paddingBottom: space.md,
  },
  largeTitle: { ...type.largeTitle, color: colors.textPrimary, flexShrink: 1 },
  compose: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.primary,
  },
  composePressed: { opacity: 0.72 },
  plus: {
    width: 14,
    height: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  plusBar: {
    position: "absolute",
    width: 14,
    height: 2.5,
    borderRadius: 1.25,
    backgroundColor: colors.primaryText,
  },
  plusBarVertical: {
    width: 2.5,
    height: 14,
  },
  separator: { height: StyleSheet.hairlineWidth, backgroundColor: colors.separator, marginLeft: 80 },
  emptyList: { flexGrow: 1 },
});
