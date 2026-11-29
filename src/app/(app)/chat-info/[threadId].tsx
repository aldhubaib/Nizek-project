import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from "react-native";
import { Image } from "expo-image";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { Avatar } from "@/components/Avatar";
import { ClientChip } from "@/components/ClientChip";
import { EmptyState, LoadingState } from "@/components/EmptyState";
import { api } from "@/lib/api";
import type { Attachment, InboxThread, Message, ThreadMediaItem, ThreadMeta } from "@/lib/types";
import { INBOX_QUERY_KEY } from "@/features/inbox/useInbox";
import { useIsClient, useMe } from "@/features/session/me";
import { MediaViewer, type MediaOpen } from "@/features/thread/MediaViewer";
import { useVoiceBarInset } from "@/features/voice/VoiceMiniPlayer";
import { avatarSize, colors, memberColor, radius, space, type } from "@/theme";

type NotifyLevel = "all" | "mentions" | "none";

const NOTIFY_LEVELS: { id: NotifyLevel; label: string }[] = [
  { id: "all", label: "All messages" },
  { id: "mentions", label: "Mentions" },
  { id: "none", label: "Mute" },
];

type MemberRow = {
  id: string;
  name: string;
  imageUrl: string | null;
  role: string | null;
  isSelf: boolean;
};

export default function ChatInfoScreen() {
  const { threadId: raw } = useLocalSearchParams<{ threadId: string }>();
  const threadId = Array.isArray(raw) ? raw[0] : raw;
  const insets = useSafeAreaInsets();
  const voiceBarInset = useVoiceBarInset();
  const router = useRouter();
  const me = useMe();
  const isClient = useIsClient();
  const [viewer, setViewer] = useState<MediaOpen | null>(null);
  const [openingDm, setOpeningDm] = useState<string | null>(null);
  const [notifyLevel, setNotifyLevel] = useState<NotifyLevel | null>(null);
  const queryClient = useQueryClient();

  const metaQuery = useQuery({
    queryKey: ["thread-meta", threadId],
    queryFn: async () => (await api.thread(threadId)).meta,
    enabled: Boolean(threadId),
  });

  const mediaQuery = useInfiniteQuery({
    queryKey: ["thread-media", threadId],
    queryFn: async ({ pageParam }) => api.threadMedia(threadId, pageParam),
    initialPageParam: null as { before: string; beforeId: string } | null,
    getNextPageParam: (last) => {
      if (!last.hasMore || last.items.length === 0) return undefined;
      const tail = last.items[last.items.length - 1];
      return { before: tail.createdAt, beforeId: tail.id };
    },
    enabled: Boolean(threadId),
  });

  const meta = metaQuery.data ?? null;
  const members = useMemo(() => (meta ? membersOf(meta, me.user.id) : []), [meta, me.user.id]);
  const media = useMemo(
    () => mediaQuery.data?.pages.flatMap((page) => page.items) ?? [],
    [mediaQuery.data],
  );
  const { width } = useWindowDimensions();
  const tile = Math.floor((width - space.lg * 2 - space.xs * 2) / 3);

  const openMember = useCallback(
    async (member: MemberRow) => {
      if (isClient || member.isSelf || member.role === "Client" || openingDm) return;
      setOpeningDm(member.id);
      try {
        const { threadId: dmId } = await api.openDm(member.id);
        router.push({ pathname: "/chat/[threadId]", params: { threadId: dmId } });
      } catch (err) {
        Alert.alert("Couldn't open chat", err instanceof Error ? err.message : "Please try again.");
      } finally {
        setOpeningDm(null);
      }
    },
    [isClient, openingDm, router],
  );

  const level = notifyLevel ?? metaQuery.data?.notifications ?? "all";

  useEffect(() => {
    setNotifyLevel(null);
  }, [threadId]);

  const chooseLevel = useCallback(
    (next: NotifyLevel) => {
      if (!threadId || next === level) return;
      const previous = level;
      setNotifyLevel(next);
      const patch = (value: NotifyLevel) => {
        queryClient.setQueryData<InboxThread[]>(INBOX_QUERY_KEY, (prev) =>
          prev ? prev.map((t) => (t.id === threadId ? { ...t, notifications: value } : t)) : prev,
        );
        queryClient.setQueryData<ThreadMeta>(["thread-meta", threadId], (prev) =>
          prev ? { ...prev, notifications: value } : prev,
        );
      };
      patch(next);
      void api.setNotificationLevel(threadId, next).catch((err) => {
        setNotifyLevel(previous);
        patch(previous);
        Alert.alert(
          "Couldn't update notifications",
          err instanceof Error ? err.message : "Please try again.",
        );
      });
    },
    [threadId, level, queryClient],
  );

  const openMedia = useCallback(
    (item: ThreadMediaItem, index: number) => {
      const attachments: Attachment[] = media.map((m) => ({
        id: m.id,
        name: m.name,
        url: m.url,
        contentType: m.contentType,
        sizeBytes: m.sizeBytes,
        isImage: m.isImage,
      }));
      const fake: Message = {
        id: item.messageId,
        authorId: me.user.id,
        authorName: "Shared",
        authorImageUrl: null,
        body: "",
        createdAt: item.createdAt,
        replyToId: null,
        attachments,
        reactions: [],
        kind: "message",
        task: null,
        mentions: [],
        important: false,
      };
      setViewer({ media: attachments, index, message: fake });
    },
    [media, me.user.id],
  );

  if (!threadId) {
    return (
      <View style={styles.screen}>
        <EmptyState icon="alert-circle-outline" title="Missing chat" />
      </View>
    );
  }

  if (metaQuery.isLoading) {
    return (
      <View style={[styles.screen, { paddingTop: insets.top }]}>
        <LoadingState />
      </View>
    );
  }

  if (metaQuery.isError || !meta) {
    return (
      <View style={[styles.screen, { paddingTop: insets.top }]}>
        <EmptyState
          icon="cloud-offline-outline"
          title="Could not load chat info"
          body={metaQuery.error instanceof Error ? metaQuery.error.message : undefined}
          actionLabel="Try again"
          onAction={() => void metaQuery.refetch()}
        />
      </View>
    );
  }

  return (
    <View style={[styles.screen, { paddingTop: insets.top + voiceBarInset }]}>
      <View style={styles.nav}>
        <Pressable
          onPress={() => (router.canGoBack() ? router.back() : router.replace(`/chat/${threadId}`))}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel="Back"
          style={styles.back}
        >
          <Ionicons name="chevron-back" size={28} color={colors.textPrimary} />
        </Pressable>
        <Text style={styles.navTitle}>Chat info</Text>
        <View style={styles.back} />
      </View>

      <FlatList
        data={[{ key: "body" }]}
        keyExtractor={(row) => row.key}
        contentContainerStyle={{ paddingBottom: insets.bottom + space.xxl }}
        renderItem={() => (
          <View>
            <View style={styles.hero}>
              <Avatar
                uri={meta.avatarUrl}
                name={meta.title}
                size={avatarSize.large}
                color={memberColor(meta.threadId)}
                mark={meta.kind === "client" ? "people" : null}
              />
              <View style={styles.heroNameRow}>
                <Text style={styles.heroTitle}>{meta.title}</Text>
                {meta.kind === "client" ? <ClientChip /> : null}
              </View>
              {meta.subtitle ? <Text style={styles.heroSub}>{meta.subtitle}</Text> : null}
            </View>

            <Text style={styles.section}>Notifications</Text>
            {NOTIFY_LEVELS.map((option) => {
              const selected = level === option.id;
              return (
                <Pressable
                  key={option.id}
                  onPress={() => chooseLevel(option.id)}
                  style={({ pressed }) => [styles.memberRow, pressed && styles.pressed]}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  accessibilityLabel={option.label}
                >
                  <Text style={[styles.memberName, styles.levelLabel]}>{option.label}</Text>
                  {selected ? <Ionicons name="checkmark" size={22} color={colors.primary} /> : null}
                </Pressable>
              );
            })}

            <Text style={styles.section}>Members · {members.length}</Text>
            {members.map((member) => {
              const canDm = !isClient && !member.isSelf && member.role !== "Client";
              return (
              <Pressable
                key={member.id}
                onPress={() => void openMember(member)}
                disabled={!canDm || openingDm != null}
                style={({ pressed }) => [styles.memberRow, pressed && canDm && styles.pressed]}
                accessibilityRole="button"
                accessibilityState={{ disabled: !canDm }}
                accessibilityLabel={canDm ? `Message ${member.name}` : member.name}
              >
                <Avatar uri={member.imageUrl} name={member.name} size={44} color={memberColor(member.id)} />
                <View style={styles.memberBody}>
                  <Text style={styles.memberName} numberOfLines={1}>
                    {member.name}
                    {member.isSelf ? " (you)" : ""}
                  </Text>
                  {member.role ? (
                    <Text style={styles.memberRole} numberOfLines={1}>
                      {member.role}
                    </Text>
                  ) : null}
                </View>
                {openingDm === member.id ? <ActivityIndicator color={colors.primary} /> : null}
              </Pressable>
              );
            })}

            <Text style={styles.section}>Shared media</Text>
            {mediaQuery.isLoading ? (
              <ActivityIndicator color={colors.textSecondary} style={{ marginVertical: space.lg }} />
            ) : media.length === 0 ? (
              <Text style={styles.emptyMedia}>No photos, videos, or files yet.</Text>
            ) : (
              <View style={styles.grid}>
                {media.map((item, index) => (
                  <Pressable
                    key={item.id}
                    onPress={() => openMedia(item, index)}
                    style={[styles.tile, { width: tile, height: tile }]}
                    accessibilityRole="button"
                    accessibilityLabel={item.name}
                  >
                    {item.isImage ? (
                      <Image source={{ uri: item.url }} style={styles.tileImage} contentFit="cover" />
                    ) : (
                      <View style={styles.fileTile}>
                        <Ionicons name="document-text-outline" size={28} color={colors.textSecondary} />
                        <Text style={styles.fileName} numberOfLines={2}>
                          {item.name}
                        </Text>
                      </View>
                    )}
                  </Pressable>
                ))}
              </View>
            )}
            {mediaQuery.hasNextPage ? (
              <Pressable
                onPress={() => void mediaQuery.fetchNextPage()}
                style={styles.more}
                accessibilityRole="button"
              >
                {mediaQuery.isFetchingNextPage ? (
                  <ActivityIndicator color={colors.primary} />
                ) : (
                  <Text style={styles.moreText}>Load more</Text>
                )}
              </Pressable>
            ) : null}
          </View>
        )}
      />

      <MediaViewer
        open={viewer}
        context={meta.title}
        memberId={me.user.id}
        onClose={() => setViewer(null)}
      />
    </View>
  );
}

function membersOf(meta: ThreadMeta, selfId: string): MemberRow[] {
  const ids = Array.from(new Set([selfId, ...meta.peerMemberIds, ...Object.keys(meta.memberNames)]));
  return ids
    .map((id) => ({
      id,
      name: meta.memberNames[id] ?? "Someone",
      imageUrl: meta.memberAvatars?.[id] ?? null,
      role: meta.memberRoles?.[id] ?? null,
      isSelf: id === selfId,
    }))
    .sort((a, b) => {
      if (a.isSelf !== b.isSelf) return a.isSelf ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.screen },
  nav: {
    height: 44,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: space.sm,
  },
  back: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  navTitle: { ...type.title, color: colors.textPrimary },
  hero: { alignItems: "center", paddingHorizontal: space.lg, paddingVertical: space.xl, gap: space.sm },
  heroNameRow: { flexDirection: "row", alignItems: "center", gap: space.sm },
  heroTitle: { ...type.title, fontSize: 22, color: colors.textPrimary, textAlign: "center" },
  heroSub: { ...type.subhead, color: colors.textSecondary, textAlign: "center" },
  section: {
    ...type.footnote,
    color: colors.textSecondary,
    textTransform: "uppercase",
    letterSpacing: 0.4,
    paddingHorizontal: space.lg,
    paddingTop: space.xl,
    paddingBottom: space.sm,
  },
  memberRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    paddingHorizontal: space.lg,
    paddingVertical: space.sm,
    minHeight: 56,
  },
  pressed: { backgroundColor: colors.surfaceElevated },
  memberBody: { flex: 1, minWidth: 0 },
  memberName: { ...type.rowTitle, color: colors.textPrimary },
  levelLabel: { flex: 1 },
  memberRole: { ...type.footnote, color: colors.textSecondary, marginTop: 2 },
  emptyMedia: { ...type.subhead, color: colors.textSecondary, paddingHorizontal: space.lg, paddingBottom: space.lg },
  grid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: space.xs,
    paddingHorizontal: space.lg,
  },
  tile: { borderRadius: radius.sm, overflow: "hidden", backgroundColor: colors.surfaceElevated },
  tileImage: { width: "100%", height: "100%" },
  fileTile: { flex: 1, alignItems: "center", justifyContent: "center", padding: space.xs, gap: 4 },
  fileName: { ...type.caption, color: colors.textSecondary, textAlign: "center" },
  more: { alignItems: "center", paddingVertical: space.lg },
  moreText: { ...type.subhead, color: colors.primary, fontWeight: "600" },
});
