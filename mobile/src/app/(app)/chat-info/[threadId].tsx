import { useCallback, useMemo, useState } from "react";
import {
  ActionSheetIOS,
  ActivityIndicator,
  Alert,
  FlatList,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from "react-native";
import { Image } from "expo-image";
import * as ImagePicker from "expo-image-picker";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useInfiniteQuery, useQuery, useQueryClient, type InfiniteData } from "@tanstack/react-query";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { GlassView } from "expo-glass-effect";
import { Avatar } from "@/components/Avatar";
import { ClientChip } from "@/components/ClientChip";
import { EmptyState, LoadingState } from "@/components/EmptyState";
import { liquidGlass } from "@/components/liquid-glass";
import { api, uploadFile } from "@/lib/api";
import { formatBytes, formatInboxTime } from "@/lib/format";
import { openUrl } from "@/lib/panel-links";
import type {
  Attachment,
  ImportantMessage,
  InboxThread,
  Message,
  ThreadLink,
  ThreadLinkPage,
  ThreadMediaItem,
  ThreadMediaPage,
  ThreadMeta,
} from "@/lib/types";
import { INBOX_QUERY_KEY } from "@/features/inbox/useInbox";
import { previewAttachment } from "@/features/share/export";
import { useIsClient, useMe } from "@/features/session/me";
import { MediaViewer, type MediaOpen } from "@/features/thread/MediaViewer";
import { AddGroupMembersSheet, RenameGroupSheet } from "@/features/thread/GroupManageSheets";
import { useVoiceBarInset } from "@/features/voice/VoiceMiniPlayer";
import { avatarSize, colors, memberColor, radius, space, type } from "@/theme";

type NotifyLevel = "all" | "mentions" | "none";
type SharedTab = "media" | "links" | "docs";
type Cursor = { before: string; beforeId: string } | null;

const NOTIFY_LEVELS: { id: NotifyLevel; label: string }[] = [
  { id: "all", label: "All messages" },
  { id: "mentions", label: "Mentions" },
  { id: "none", label: "Mute" },
];

const SHARED_TABS: { id: SharedTab; label: string }[] = [
  { id: "media", label: "Media" },
  { id: "links", label: "Links" },
  { id: "docs", label: "Docs" },
];

/** How many rows to show before "See all". Media is two rows of three. */
const MEMBER_PREVIEW = 6;
const MEDIA_PREVIEW = 6;
const ROW_PREVIEW = 4;

type MemberRow = {
  id: string;
  name: string;
  imageUrl: string | null;
  role: string | null;
  isSelf: boolean;
};

type InfoRow =
  | { key: string; kind: "hero" }
  | { key: string; kind: "heading"; title: string }
  | { key: string; kind: "member"; member: MemberRow }
  | { key: string; kind: "tabs" }
  | { key: string; kind: "status"; label: string; onPress?: () => void }
  | { key: string; kind: "media"; items: { item: ThreadMediaItem; index: number }[] }
  | { key: string; kind: "doc"; item: ThreadMediaItem }
  | { key: string; kind: "link"; item: ThreadLink }
  | { key: string; kind: "fold"; label: string; onPress: () => void }
  | { key: string; kind: "more" }
  | { key: string; kind: "notify" }
  | { key: string; kind: "star"; message: ImportantMessage }
  | { key: string; kind: "group-archive" };

export default function ChatInfoScreen() {
  const { threadId: raw } = useLocalSearchParams<{ threadId: string }>();
  const threadId = Array.isArray(raw) ? raw[0] : raw;
  const insets = useSafeAreaInsets();
  const voiceBarInset = useVoiceBarInset();
  const router = useRouter();
  const me = useMe();
  const isClient = useIsClient();
  const queryClient = useQueryClient();
  const { width } = useWindowDimensions();
  const tile = Math.floor((width - space.lg * 2 - space.xs * 2) / 3);

  const [viewer, setViewer] = useState<MediaOpen | null>(null);
  const [openingDm, setOpeningDm] = useState<string | null>(null);
  const [renameOpen, setRenameOpen] = useState(false);
  const [addMembersOpen, setAddMembersOpen] = useState(false);
  const [groupBusy, setGroupBusy] = useState(false);
  const [notifyOverride, setNotifyOverride] = useState<{ threadId: string; level: NotifyLevel } | null>(null);
  const [tab, setTab] = useState<SharedTab>("media");
  const [fold, setFold] = useState({ id: "", members: false, shared: false, starred: false });
  const open = useMemo(
    () => (fold.id === threadId ? fold : { id: threadId ?? "", members: false, shared: false, starred: false }),
    [fold, threadId],
  );

  const metaQuery = useQuery({
    queryKey: ["thread-meta", threadId],
    queryFn: async () => (await api.thread(threadId)).meta,
    enabled: Boolean(threadId),
  });

  const mediaQuery = useInfiniteQuery({
    queryKey: ["thread-media", threadId, "media"],
    queryFn: async ({ pageParam }) => api.threadMedia(threadId, "media", pageParam),
    initialPageParam: null as Cursor,
    getNextPageParam: nextCursor,
    enabled: Boolean(threadId) && tab === "media",
  });

  const docsQuery = useInfiniteQuery({
    queryKey: ["thread-media", threadId, "docs"],
    queryFn: async ({ pageParam }) => api.threadMedia(threadId, "docs", pageParam),
    initialPageParam: null as Cursor,
    getNextPageParam: nextCursor,
    enabled: Boolean(threadId) && tab === "docs",
  });

  const linksQuery = useInfiniteQuery({
    queryKey: ["thread-links", threadId],
    queryFn: async ({ pageParam }) => api.threadLinks(threadId, pageParam),
    initialPageParam: null as Cursor,
    getNextPageParam: (last: ThreadLinkPage) => {
      if (!last.hasMore || last.items.length === 0) return undefined;
      const tail = last.items[last.items.length - 1];
      return { before: tail.createdAt, beforeId: tail.messageId };
    },
    enabled: Boolean(threadId) && tab === "links",
  });

  const starredQuery = useQuery({
    queryKey: ["important", threadId],
    queryFn: async () => (await api.important(threadId)).messages,
    enabled: Boolean(threadId),
  });

  const meta = metaQuery.data ?? null;
  const members = useMemo(() => (meta ? membersOf(meta, me.user.id) : []), [meta, me.user.id]);
  const media = useMemo(() => pagesOf(mediaQuery.data), [mediaQuery.data]);
  const docs = useMemo(() => pagesOf(docsQuery.data), [docsQuery.data]);
  const links = useMemo(
    () => linksQuery.data?.pages.flatMap((page) => page.items) ?? [],
    [linksQuery.data],
  );
  const level =
    (notifyOverride && notifyOverride.threadId === threadId ? notifyOverride.level : null) ??
    meta?.notifications ??
    "all";
  const levelLabel = NOTIFY_LEVELS.find((option) => option.id === level)?.label ?? "All messages";

  const activeQuery = tab === "media" ? mediaQuery : tab === "docs" ? docsQuery : linksQuery;

  const groupConversationId =
    meta?.kind === "group" && meta.canManageGroup ? (meta.target.conversationId ?? null) : null;

  const refreshGroup = useCallback(() => {
    if (!threadId) return;
    void queryClient.invalidateQueries({ queryKey: ["thread-meta", threadId] });
    void queryClient.invalidateQueries({ queryKey: ["thread", threadId] });
    void queryClient.invalidateQueries({ queryKey: INBOX_QUERY_KEY });
    if (groupConversationId) {
      void queryClient.invalidateQueries({ queryKey: ["group-details", groupConversationId] });
    }
  }, [queryClient, threadId, groupConversationId]);

  const handleGroupPhoto = useCallback(() => {
    if (!groupConversationId || groupBusy) return;
    const pickAndUpload = async () => {
      const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) {
        Alert.alert(
          "Photos permission needed",
          "Allow photo library access in Settings to change the group photo.",
        );
        return;
      }
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.85,
      });
      if (result.canceled || !result.assets[0]) return;
      const asset = result.assets[0];
      setGroupBusy(true);
      try {
        const uploaded = await uploadFile({
          uri: asset.uri,
          name: asset.fileName ?? `group-${Date.now()}.jpg`,
          mimeType: asset.mimeType ?? "image/jpeg",
          size: asset.fileSize ?? null,
        });
        await api.updateGroup(groupConversationId, { avatarUrl: uploaded.url });
        refreshGroup();
      } catch (err) {
        Alert.alert("Couldn't update photo", err instanceof Error ? err.message : "Please try again.");
      } finally {
        setGroupBusy(false);
      }
    };

    const removePhoto = async () => {
      setGroupBusy(true);
      try {
        await api.updateGroup(groupConversationId, { avatarUrl: null });
        refreshGroup();
      } catch (err) {
        Alert.alert("Couldn't remove photo", err instanceof Error ? err.message : "Please try again.");
      } finally {
        setGroupBusy(false);
      }
    };

    if (!meta?.avatarUrl) {
      void pickAndUpload();
      return;
    }

    if (Platform.OS === "ios") {
      ActionSheetIOS.showActionSheetWithOptions(
        {
          options: ["Choose new photo", "Remove photo", "Cancel"],
          destructiveButtonIndex: 1,
          cancelButtonIndex: 2,
        },
        (idx) => {
          if (idx === 0) void pickAndUpload();
          else if (idx === 1) void removePhoto();
        },
      );
      return;
    }

    Alert.alert("Group photo", undefined, [
      { text: "Choose new photo", onPress: () => void pickAndUpload() },
      { text: "Remove photo", style: "destructive", onPress: () => void removePhoto() },
      { text: "Cancel", style: "cancel" },
    ]);
  }, [groupConversationId, groupBusy, meta?.avatarUrl, refreshGroup]);

  const removeMember = useCallback(
    async (member: MemberRow) => {
      if (!groupConversationId || groupBusy) return;
      setGroupBusy(true);
      try {
        await api.removeGroupMember(groupConversationId, member.id);
        refreshGroup();
        if (member.isSelf) {
          router.replace("/");
        }
      } catch (err) {
        Alert.alert("Couldn't remove member", err instanceof Error ? err.message : "Please try again.");
      } finally {
        setGroupBusy(false);
      }
    },
    [groupConversationId, groupBusy, refreshGroup, router],
  );

  const toggleGroupArchive = useCallback(() => {
    if (!groupConversationId || !meta || groupBusy) return;
    const nextArchived = !meta.inactive;
    const run = async () => {
      setGroupBusy(true);
      try {
        await api.setGroupArchived(groupConversationId, nextArchived);
        refreshGroup();
      } catch (err) {
        Alert.alert(
          nextArchived ? "Couldn't archive group" : "Couldn't unarchive group",
          err instanceof Error ? err.message : "Please try again.",
        );
      } finally {
        setGroupBusy(false);
      }
    };
    Alert.alert(
      nextArchived ? "Archive group?" : "Unarchive group?",
      nextArchived
        ? "This group will become read-only and move to Inactive. Message history is preserved."
        : "Members will be able to send messages in this group again.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: nextArchived ? "Archive" : "Unarchive",
          style: nextArchived ? "destructive" : "default",
          onPress: () => void run(),
        },
      ],
    );
  }, [groupConversationId, meta, groupBusy, refreshGroup]);

  const openMember = useCallback(
    async (member: MemberRow) => {
      const canDm = !isClient && !member.isSelf && member.role !== "Client";
      const canRemove = Boolean(groupConversationId && members.length > 1);
      if (!canDm && !canRemove) return;

      const startDm = async () => {
        if (openingDm) return;
        setOpeningDm(member.id);
        try {
          const { threadId: dmId } = await api.openDm(member.id);
          router.push({ pathname: "/chat/[threadId]", params: { threadId: dmId } });
        } catch (err) {
          Alert.alert("Couldn't open chat", err instanceof Error ? err.message : "Please try again.");
        } finally {
          setOpeningDm(null);
        }
      };

      if (!canRemove) {
        await startDm();
        return;
      }

      if (Platform.OS === "ios") {
        const options = canDm
          ? [`Message ${member.name}`, "Remove from group", "Cancel"]
          : ["Remove from group", "Cancel"];
        const destructiveIndex = canDm ? 1 : 0;
        const cancelIndex = options.length - 1;
        ActionSheetIOS.showActionSheetWithOptions(
          {
            title: member.name,
            options,
            destructiveButtonIndex: destructiveIndex,
            cancelButtonIndex: cancelIndex,
          },
          (idx) => {
            if (canDm && idx === 0) void startDm();
            else if (idx === destructiveIndex) void removeMember(member);
          },
        );
        return;
      }

      Alert.alert(member.name, undefined, [
        ...(canDm ? [{ text: `Message ${member.name}`, onPress: () => void startDm() }] : []),
        { text: "Remove from group", style: "destructive" as const, onPress: () => void removeMember(member) },
        { text: "Cancel", style: "cancel" as const },
      ]);
    },
    [isClient, groupConversationId, members.length, openingDm, router, removeMember],
  );

  const chooseLevel = useCallback(
    (next: NotifyLevel) => {
      if (!threadId || next === level) return;
      const previous = level;
      setNotifyOverride({ threadId, level: next });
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
        setNotifyOverride({ threadId, level: previous });
        patch(previous);
        Alert.alert(
          "Couldn't update notifications",
          err instanceof Error ? err.message : "Please try again.",
        );
      });
    },
    [threadId, level, queryClient],
  );

  const openNotify = useCallback(() => {
    const labels = NOTIFY_LEVELS.map((option) => option.label);
    const pick = (index: number) => {
      const next = NOTIFY_LEVELS[index];
      if (next) chooseLevel(next.id);
    };
    if (Platform.OS === "ios") {
      ActionSheetIOS.showActionSheetWithOptions(
        { options: [...labels, "Cancel"], cancelButtonIndex: labels.length, title: "Notifications" },
        pick,
      );
      return;
    }
    Alert.alert(
      "Notifications",
      undefined,
      [
        ...NOTIFY_LEVELS.map((option, index) => ({ text: option.label, onPress: () => pick(index) })),
        { text: "Cancel", style: "cancel" as const },
      ],
    );
  }, [chooseLevel]);

  const showInChat = useCallback(
    (messageId: string) => {
      if (!threadId) return;
      router.push({ pathname: "/chat/[threadId]", params: { threadId, messageId } });
    },
    [router, threadId],
  );

  const openMedia = useCallback(
    (index: number) => {
      const attachments = media.map(asAttachment);
      const item = media[index];
      if (!item) return;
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

  const openDoc = useCallback(async (item: ThreadMediaItem) => {
    const file = asAttachment(item);
    try {
      const opened = await previewAttachment(file);
      if (!opened && file.url.startsWith("http")) await openUrl(file.url);
    } catch {
      if (file.url.startsWith("http")) void openUrl(file.url);
      else Alert.alert("Couldn't open file", "Please try again.");
    }
  }, []);

  const toggleFold = useCallback(
    (which: "members" | "shared" | "starred") => {
      setFold({ ...open, [which]: !open[which] });
    },
    [open],
  );

  const rows = useMemo(() => {
    if (!meta) return [];
    const list: InfoRow[] = [{ key: "hero", kind: "hero" }, { key: "members-h", kind: "heading", title: `Members · ${members.length}` }];
    const shownMembers = open.members ? members : members.slice(0, MEMBER_PREVIEW);
    for (const member of shownMembers) list.push({ key: `member-${member.id}`, kind: "member", member });
    if (members.length > MEMBER_PREVIEW) {
      list.push({
        key: "members-fold",
        kind: "fold",
        label: open.members ? "Show less" : `See all ${members.length}`,
        onPress: () => toggleFold("members"),
      });
    }
    list.push({ key: "shared-h", kind: "heading", title: "Shared" }, { key: "tabs", kind: "tabs" });

    if (activeQuery.isLoading) {
      list.push({ key: "shared-loading", kind: "status", label: "Loading…" });
    } else if (activeQuery.isError) {
      list.push({
        key: "shared-error",
        kind: "status",
        label: "Couldn't load this. Tap to try again.",
        onPress: () => void activeQuery.refetch(),
      });
    } else if (tab === "media") {
      pushShared(list, {
        empty: media.length === 0 ? "No photos or videos yet." : null,
        count: media.length,
        limit: MEDIA_PREVIEW,
        open: open.shared,
        hasNextPage: Boolean(activeQuery.hasNextPage),
        onToggle: () => toggleFold("shared"),
        render: () => {
          const indexed = media.map((item, index) => ({ item, index }));
          const shown = open.shared ? indexed : indexed.slice(0, MEDIA_PREVIEW);
          chunk(shown, 3).forEach((items, row) => {
            list.push({ key: `media-${row}-${items[0].item.id}`, kind: "media", items });
          });
        },
      });
    } else if (tab === "docs") {
      pushShared(list, {
        empty: docs.length === 0 ? "No documents yet." : null,
        count: docs.length,
        limit: ROW_PREVIEW,
        open: open.shared,
        hasNextPage: Boolean(activeQuery.hasNextPage),
        onToggle: () => toggleFold("shared"),
        render: () => {
          const shown = open.shared ? docs : docs.slice(0, ROW_PREVIEW);
          for (const item of shown) list.push({ key: `doc-${item.id}`, kind: "doc", item });
        },
      });
    } else {
      pushShared(list, {
        empty: links.length === 0 ? "No links yet." : null,
        count: links.length,
        limit: ROW_PREVIEW,
        open: open.shared,
        hasNextPage: Boolean(activeQuery.hasNextPage),
        onToggle: () => toggleFold("shared"),
        render: () => {
          const shown = open.shared ? links : links.slice(0, ROW_PREVIEW);
          for (const item of shown) list.push({ key: `link-${item.id}`, kind: "link", item });
        },
      });
    }
    list.push({ key: "notify-h", kind: "heading", title: "Notifications" }, { key: "notify", kind: "notify" });
    list.push({ key: "star-h", kind: "heading", title: "Starred" });
    const stars = starredQuery.data ?? [];
    if (starredQuery.isPending) {
      list.push({ key: "star-loading", kind: "status", label: "Loading…" });
    } else if (starredQuery.isError) {
      list.push({
        key: "star-error",
        kind: "status",
        label: "Couldn't load starred messages. Tap to try again.",
        onPress: () => void starredQuery.refetch(),
      });
    } else if (stars.length === 0) {
      list.push({ key: "star-empty", kind: "status", label: "No starred messages." });
    } else {
      const shown = open.starred ? stars : stars.slice(0, ROW_PREVIEW);
      for (const message of shown) list.push({ key: `star-${message.id}`, kind: "star", message });
      if (stars.length > ROW_PREVIEW) {
        list.push({
          key: "star-fold",
          kind: "fold",
          label: open.starred ? "Show less" : `See all ${stars.length}`,
          onPress: () => toggleFold("starred"),
        });
      }
    }
    if (groupConversationId) {
      list.push({ key: "group-archive", kind: "group-archive" });
    }
    return list;
  }, [meta, members, tab, media, docs, links, activeQuery, starredQuery, open, toggleFold, groupConversationId]);

  const goBack = () => {
    if (router.canGoBack()) router.back();
    else if (threadId) router.replace(`/chat/${threadId}`);
  };

  if (!threadId) {
    return (
      <View style={styles.screen}>
        <EmptyState icon="alert-circle-outline" title="Missing chat" />
      </View>
    );
  }

  if (metaQuery.isLoading) {
    return (
      <View style={[styles.screen, { paddingTop: insets.top + voiceBarInset }]}>
        <View style={styles.nav}>
          <GlassBack onPress={goBack} />
          <Text style={styles.navTitle}>Chat info</Text>
          <View style={styles.backSpacer} />
        </View>
        <LoadingState />
      </View>
    );
  }

  if (metaQuery.isError || !meta) {
    return (
      <View style={[styles.screen, { paddingTop: insets.top + voiceBarInset }]}>
        <View style={styles.nav}>
          <GlassBack onPress={goBack} />
          <Text style={styles.navTitle}>Chat info</Text>
          <View style={styles.backSpacer} />
        </View>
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
        <GlassBack onPress={goBack} />
        <Text style={styles.navTitle}>Chat info</Text>
        <View style={styles.backSpacer} />
      </View>

      <FlatList
        data={rows}
        keyExtractor={(row) => row.key}
        contentContainerStyle={{ paddingBottom: insets.bottom + space.xxl }}
        renderItem={({ item }) => {
          switch (item.kind) {
            case "hero":
              return (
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
                  {groupConversationId ? (
                    <View style={styles.groupActions}>
                      <Pressable
                        onPress={() => setRenameOpen(true)}
                        disabled={groupBusy}
                        style={({ pressed }) => [styles.groupActionBtn, pressed && styles.pressed]}
                        accessibilityRole="button"
                      >
                        <Ionicons name="pencil-outline" size={18} color={colors.primary} />
                        <Text style={styles.groupActionLabel}>Rename</Text>
                      </Pressable>
                      <Pressable
                        onPress={handleGroupPhoto}
                        disabled={groupBusy}
                        style={({ pressed }) => [styles.groupActionBtn, pressed && styles.pressed]}
                        accessibilityRole="button"
                      >
                        <Ionicons name="camera-outline" size={18} color={colors.primary} />
                        <Text style={styles.groupActionLabel}>Photo</Text>
                      </Pressable>
                      <Pressable
                        onPress={() => setAddMembersOpen(true)}
                        disabled={groupBusy}
                        style={({ pressed }) => [styles.groupActionBtn, pressed && styles.pressed]}
                        accessibilityRole="button"
                      >
                        <Ionicons name="person-add-outline" size={18} color={colors.primary} />
                        <Text style={styles.groupActionLabel}>Add</Text>
                      </Pressable>
                    </View>
                  ) : null}
                </View>
              );
            case "heading":
              return <Text style={styles.section}>{item.title}</Text>;
            case "member": {
              const member = item.member;
              const canDm = !isClient && !member.isSelf && member.role !== "Client";
              const canInteract = canDm || Boolean(groupConversationId && members.length > 1);
              return (
                <Pressable
                  onPress={() => void openMember(member)}
                  disabled={!canInteract || openingDm != null || groupBusy}
                  style={({ pressed }) => [styles.memberRow, pressed && canInteract && styles.pressed]}
                  accessibilityRole="button"
                  accessibilityState={{ disabled: !canInteract }}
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
            }
            case "tabs":
              return (
                <View style={styles.tabs} accessibilityRole="tablist">
                  {SHARED_TABS.map((option) => {
                    const selected = tab === option.id;
                    return (
                      <Pressable
                        key={option.id}
                        onPress={() => {
                          setTab(option.id);
                          setFold({ ...open, shared: false });
                        }}
                        style={styles.tab}
                        accessibilityRole="tab"
                        accessibilityState={{ selected }}
                      >
                        <Text style={[styles.tabLabel, selected && styles.tabLabelOn]}>{option.label}</Text>
                        <View style={[styles.tabUnderline, selected && styles.tabUnderlineOn]} />
                      </Pressable>
                    );
                  })}
                </View>
              );
            case "status":
              return (
                <Pressable onPress={item.onPress} disabled={!item.onPress} style={styles.statusRow}>
                  <Text style={styles.statusText}>{item.label}</Text>
                </Pressable>
              );
            case "media":
              return (
                <View style={styles.mediaRow}>
                  {item.items.map(({ item: file, index }) => (
                    <Pressable
                      key={file.id}
                      onPress={() => openMedia(index)}
                      style={[styles.tile, { width: tile, height: tile }]}
                      accessibilityRole="button"
                      accessibilityLabel={file.name}
                    >
                      {file.isImage ? (
                        <Image source={{ uri: file.url }} style={styles.tileImage} contentFit="cover" />
                      ) : (
                        <View style={styles.videoTile}>
                          <Ionicons name="play" size={22} color={colors.textPrimary} />
                        </View>
                      )}
                    </Pressable>
                  ))}
                </View>
              );
            case "doc": {
              const bytes = formatBytes(item.item.sizeBytes);
              const when = formatInboxTime(item.item.createdAt);
              const metaLine = [bytes, when].filter(Boolean).join(" · ");
              return (
                <View style={styles.fileRow}>
                  <Pressable
                    onPress={() => void openDoc(item.item)}
                    style={({ pressed }) => [styles.fileMain, pressed && styles.pressed]}
                    accessibilityRole="button"
                    accessibilityLabel={item.item.name}
                  >
                    <Ionicons name="document-text-outline" size={26} color={colors.textSecondary} />
                    <View style={styles.memberBody}>
                      <Text style={styles.memberName} numberOfLines={1}>
                        {item.item.name}
                      </Text>
                      {metaLine ? <Text style={styles.memberRole}>{metaLine}</Text> : null}
                    </View>
                  </Pressable>
                  <JumpButton onPress={() => showInChat(item.item.messageId)} />
                </View>
              );
            }
            case "link":
              return (
                <View style={styles.fileRow}>
                  <Pressable
                    onPress={() => void openUrl(item.item.url)}
                    style={({ pressed }) => [styles.fileMain, pressed && styles.pressed]}
                    accessibilityRole="link"
                    accessibilityLabel={item.item.url}
                  >
                    <Ionicons name="link-outline" size={26} color={colors.textSecondary} />
                    <View style={styles.memberBody}>
                      <Text style={styles.memberName} numberOfLines={1}>
                        {item.item.host}
                      </Text>
                      <Text style={styles.memberRole} numberOfLines={1}>
                        {item.item.url}
                      </Text>
                    </View>
                  </Pressable>
                  <JumpButton onPress={() => showInChat(item.item.messageId)} />
                </View>
              );
            case "fold":
              return (
                <Pressable onPress={item.onPress} style={styles.fold} accessibilityRole="button">
                  <Text style={styles.moreText}>{item.label}</Text>
                </Pressable>
              );
            case "more":
              return (
                <Pressable
                  onPress={() => void activeQuery.fetchNextPage()}
                  style={styles.more}
                  accessibilityRole="button"
                >
                  {activeQuery.isFetchingNextPage ? (
                    <ActivityIndicator color={colors.primary} />
                  ) : (
                    <Text style={styles.moreText}>Load more</Text>
                  )}
                </Pressable>
              );
            case "notify":
              return (
                <Pressable
                  onPress={openNotify}
                  style={({ pressed }) => [styles.memberRow, pressed && styles.pressed]}
                  accessibilityRole="button"
                  accessibilityLabel={`Notifications, ${levelLabel}`}
                >
                  <Text style={styles.memberName}>Notifications</Text>
                  <View style={styles.notifyChoice}>
                    <Text style={styles.notifyValue}>{levelLabel}</Text>
                    <Ionicons name="chevron-down" size={16} color={colors.textTertiary} />
                  </View>
                </Pressable>
              );
            case "star":
              return (
                <Pressable
                  onPress={() => showInChat(item.message.id)}
                  style={({ pressed }) => [styles.starRow, pressed && styles.pressed]}
                  accessibilityRole="button"
                  accessibilityLabel={`Starred message from ${item.message.authorName}`}
                >
                  <View style={styles.starHead}>
                    <Text style={styles.starAuthor} numberOfLines={1}>
                      {item.message.authorName}
                    </Text>
                    <Text style={styles.memberRole}>{formatInboxTime(item.message.createdAt)}</Text>
                  </View>
                  <Text style={styles.starBody} numberOfLines={2}>
                    {item.message.body || "Attachment"}
                  </Text>
                </Pressable>
              );
            case "group-archive":
              return (
                <Pressable
                  onPress={toggleGroupArchive}
                  disabled={groupBusy}
                  style={({ pressed }) => [styles.archiveBtn, pressed && styles.pressed]}
                  accessibilityRole="button"
                >
                  <Ionicons
                    name={meta.inactive ? "refresh-outline" : "archive-outline"}
                    size={18}
                    color={meta.inactive ? colors.primary : colors.danger}
                  />
                  <Text
                    style={[
                      styles.archiveLabel,
                      meta.inactive ? styles.archiveLabelRestore : styles.archiveLabelDanger,
                    ]}
                  >
                    {meta.inactive ? "Unarchive group" : "Archive group"}
                  </Text>
                </Pressable>
              );
            default:
              return null;
          }
        }}
      />

      <MediaViewer
        open={viewer}
        context={meta.title}
        memberId={me.user.id}
        onClose={() => setViewer(null)}
      />
      {groupConversationId ? (
        <>
          <RenameGroupSheet
            visible={renameOpen}
            conversationId={groupConversationId}
            initialTitle={meta.title}
            onClose={() => setRenameOpen(false)}
            onSaved={refreshGroup}
          />
          <AddGroupMembersSheet
            visible={addMembersOpen}
            conversationId={groupConversationId}
            onClose={() => setAddMembersOpen(false)}
            onAdded={refreshGroup}
          />
        </>
      ) : null}
    </View>
  );
}

function GlassBack({ onPress }: { onPress: () => void }) {
  const icon = <Ionicons name="chevron-back" size={26} color={colors.textPrimary} />;
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel="Back" hitSlop={8}>
      {liquidGlass() ? (
        <GlassView glassEffectStyle="regular" colorScheme="dark" isInteractive style={styles.backCircle}>
          {icon}
        </GlassView>
      ) : (
        <View style={[styles.backCircle, styles.backSolid]}>{icon}</View>
      )}
    </Pressable>
  );
}

function JumpButton({ onPress }: { onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      hitSlop={8}
      style={styles.jump}
      accessibilityRole="button"
      accessibilityLabel="Show in chat"
    >
      <Ionicons name="chatbubble-outline" size={20} color={colors.primary} />
    </Pressable>
  );
}

function nextCursor(last: ThreadMediaPage): Cursor | undefined {
  if (!last.hasMore || last.items.length === 0) return undefined;
  const tail = last.items[last.items.length - 1];
  return { before: tail.createdAt, beforeId: tail.id };
}

function pagesOf(data: InfiniteData<ThreadMediaPage> | undefined): ThreadMediaItem[] {
  return data?.pages.flatMap((page) => page.items) ?? [];
}

function chunk<T>(items: T[], size: number): T[][] {
  const rows: T[][] = [];
  for (let i = 0; i < items.length; i += size) rows.push(items.slice(i, i + size));
  return rows;
}

function pushShared(
  list: InfoRow[],
  input: {
    empty: string | null;
    count: number;
    limit: number;
    open: boolean;
    hasNextPage: boolean;
    onToggle: () => void;
    render: () => void;
  },
) {
  if (input.empty) {
    list.push({ key: "shared-empty", kind: "status", label: input.empty });
    return;
  }
  input.render();
  if (input.open && input.hasNextPage) list.push({ key: "more", kind: "more" });
  if (input.count > input.limit || input.hasNextPage) {
    list.push({
      key: "shared-fold",
      kind: "fold",
      label: input.open ? "Show less" : "See all",
      onPress: input.onToggle,
    });
  }
}

function asAttachment(item: ThreadMediaItem): Attachment {
  const contentType =
    item.isVideo && !(item.contentType ?? "").startsWith("video/") ? "video/mp4" : item.contentType;
  return {
    id: item.id,
    name: item.name,
    url: item.url,
    contentType,
    sizeBytes: item.sizeBytes,
    isImage: item.isImage && !item.isVideo,
  };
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
    minHeight: 54,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: space.sm,
  },
  backCircle: {
    width: 46,
    height: 46,
    borderRadius: 23,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  backSolid: { backgroundColor: "rgba(28, 28, 30, 0.92)" },
  backSpacer: { width: 46, height: 46 },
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
  memberRole: { ...type.footnote, color: colors.textSecondary, marginTop: 2 },
  tabs: { flexDirection: "row", paddingHorizontal: space.lg, gap: space.lg },
  tab: { paddingTop: space.xs, minHeight: 44, justifyContent: "flex-end" },
  tabLabel: { ...type.subhead, color: colors.textSecondary, fontWeight: "600" },
  tabLabelOn: { color: colors.primary },
  tabUnderline: { height: 2, marginTop: space.sm, borderRadius: 1 },
  tabUnderlineOn: { backgroundColor: colors.primary },
  statusRow: { paddingHorizontal: space.lg, paddingVertical: space.md },
  statusText: { ...type.subhead, color: colors.textSecondary },
  mediaRow: {
    flexDirection: "row",
    gap: space.xs,
    paddingHorizontal: space.lg,
    marginBottom: space.xs,
  },
  tile: { borderRadius: radius.sm, overflow: "hidden", backgroundColor: colors.surfaceElevated },
  tileImage: { width: "100%", height: "100%" },
  videoTile: { flex: 1, alignItems: "center", justifyContent: "center" },
  fileRow: { flexDirection: "row", alignItems: "center", paddingRight: space.sm },
  fileMain: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    paddingLeft: space.lg,
    paddingVertical: space.sm,
    minHeight: 56,
  },
  jump: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  fold: { paddingHorizontal: space.lg, minHeight: 44, justifyContent: "center" },
  more: { alignItems: "center", paddingVertical: space.lg },
  moreText: { ...type.subhead, color: colors.primary, fontWeight: "600" },
  notifyChoice: { marginLeft: "auto", flexDirection: "row", alignItems: "center", gap: 4 },
  notifyValue: { ...type.subhead, color: colors.primary, fontWeight: "600" },
  starRow: { paddingHorizontal: space.lg, paddingVertical: space.md, gap: space.xs },
  starHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.sm },
  starAuthor: { ...type.subhead, fontWeight: "600", color: colors.textPrimary, flex: 1 },
  starBody: { ...type.subhead, color: colors.textSecondary },
  groupActions: {
    flexDirection: "row",
    gap: space.sm,
    marginTop: space.md,
  },
  groupActionBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.xs,
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    minHeight: 40,
  },
  groupActionLabel: { ...type.subhead, color: colors.primary, fontWeight: "600" },
  archiveBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: space.sm,
    marginTop: space.xl,
    marginHorizontal: space.lg,
    paddingVertical: space.md,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    minHeight: 48,
  },
  archiveLabel: { ...type.body, fontWeight: "600" },
  archiveLabelRestore: { color: colors.primary },
  archiveLabelDanger: { color: colors.danger },
});
