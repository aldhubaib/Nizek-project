import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FlatList, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { Image } from "expo-image";
import { useRouter } from "expo-router";
import { useIncomingShare } from "expo-sharing";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import * as Haptics from "expo-haptics";
import { Ionicons } from "@expo/vector-icons";
import { avatarSize, colors, radius, space, type } from "@/theme";
import { formatBytes } from "@/lib/format";
import type { InboxThread } from "@/lib/types";
import { useInbox } from "@/features/inbox/useInbox";
import { normalizeIncomingPayloads, type ShareDraft } from "@/features/share/incoming";
import { stageShareDraft } from "@/features/share/draft-handoff";
import { Avatar } from "@/components/Avatar";
import { ClientChip } from "@/components/ClientChip";
import { SearchField } from "@/components/SearchField";
import { EmptyState, LoadingState } from "@/components/EmptyState";
import { useVoiceBarInset } from "@/features/voice/VoiceMiniPlayer";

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

export default function ShareTargetScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { threads, isLoading: loadingInbox } = useInbox();
  const { sharedPayloads, resolvedSharedPayloads, isResolving, error, clearSharedPayloads } = useIncomingShare();

  const [query, setQuery] = useState("");
  const [draft, setDraft] = useState<ShareDraft | null>(null);
  const [preparing, setPreparing] = useState(true);
  const lastSignatureRef = useRef<string>("");

  const signature = useMemo(() => {
    const src = resolvedSharedPayloads.length > 0 ? resolvedSharedPayloads : sharedPayloads;
    return src.map((p) => `${p.shareType}:${p.value}:${"contentUri" in p ? (p.contentUri ?? "") : ""}`).join("|");
  }, [resolvedSharedPayloads, sharedPayloads]);

  useEffect(() => {
    if (isResolving) return;
    if (!signature) {
      const timer = setTimeout(() => {
        setDraft(null);
        setPreparing(false);
      }, 0);
      return () => clearTimeout(timer);
    }
    if (signature === lastSignatureRef.current) return;
    lastSignatureRef.current = signature;

    let cancelled = false;
    void normalizeIncomingPayloads(resolvedSharedPayloads, sharedPayloads).then((normalized) => {
      if (cancelled) return;
      setDraft(normalized);
      setPreparing(false);
    });
    return () => {
      cancelled = true;
    };
  }, [isResolving, signature, resolvedSharedPayloads, sharedPayloads]);

  const writableThreads = useMemo(() => {
    const q = query.trim().toLowerCase();
    return threads.filter((t) => {
      if (t.inactive || t.readOnly) return false;
      if (!q) return true;
      return t.name.toLowerCase().includes(q) || t.subtitle.toLowerCase().includes(q);
    });
  }, [threads, query]);

  const dismiss = useCallback(() => {
    clearSharedPayloads();
    if (router.canGoBack()) router.back();
    else router.replace("/");
  }, [clearSharedPayloads, router]);

  const pickThread = useCallback(
    (thread: InboxThread) => {
      if (!draft) return;
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
      stageShareDraft(thread.id, draft);
      clearSharedPayloads();
      router.replace({ pathname: "/chat/[threadId]", params: { threadId: thread.id } });
    },
    [draft, clearSharedPayloads, router],
  );

  const voiceBarInset = useVoiceBarInset();
  const hasContent = Boolean(draft && (draft.text.length > 0 || draft.files.length > 0));
  const busy = isResolving || preparing;

  return (
    <View style={[styles.screen, { paddingTop: insets.top + voiceBarInset }]}>
      <View style={styles.header}>
        <Pressable onPress={dismiss} hitSlop={10} accessibilityRole="button" accessibilityLabel="Cancel">
          <Text style={styles.cancelText}>Cancel</Text>
        </Pressable>
        <Text style={styles.headerTitle}>Send to</Text>
        <View style={styles.headerSpacer} />
      </View>

      {busy ? (
        <LoadingState />
      ) : error ? (
        <EmptyState
          icon="alert-circle-outline"
          title="Couldn't load shared item"
          body={error.message}
          actionLabel="Back to chats"
          onAction={dismiss}
        />
      ) : !hasContent ? (
        <EmptyState
          icon="share-outline"
          title="Nothing to share"
          body={draft?.warnings[0] ?? "The shared item could not be read."}
          actionLabel="Back to chats"
          onAction={dismiss}
        />
      ) : (
        <>
          <View style={styles.previewCard}>
            {draft && draft.files.length > 0 ? (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filesRow}>
                {draft.files.map((f, i) => (
                  <View key={`${f.uri}-${i}`} style={styles.fileChip}>
                    {f.isImage ? (
                      <Image source={{ uri: f.uri }} style={styles.fileThumb} contentFit="cover" />
                    ) : (
                      <View style={[styles.fileThumb, styles.fileDoc]}>
                        <Ionicons
                          name={
                            f.mimeType?.startsWith("video/")
                              ? "videocam"
                              : f.mimeType?.startsWith("audio/")
                                ? "mic"
                                : "document-text"
                          }
                          size={20}
                          color={f.mimeType?.startsWith("audio/") ? colors.primary : colors.textPrimary}
                        />
                      </View>
                    )}
                    <View style={styles.fileInfo}>
                      <Text style={styles.fileName} numberOfLines={1}>
                        {f.name}
                      </Text>
                      {f.size ? <Text style={styles.fileSize}>{formatBytes(f.size)}</Text> : null}
                    </View>
                  </View>
                ))}
              </ScrollView>
            ) : null}

            {draft?.text ? (
              <Text style={styles.previewText} numberOfLines={2}>
                {draft.text}
              </Text>
            ) : null}

            {draft && draft.warnings.length > 0 ? (
              <View style={styles.warningRow}>
                <Ionicons name="information-circle-outline" size={16} color={colors.warning} />
                <Text style={styles.warningText}>{draft.warnings.join(" ")}</Text>
              </View>
            ) : null}
          </View>

          <SearchField value={query} onChangeText={setQuery} placeholder="Search chats" />

          <FlatList
            data={writableThreads}
            keyExtractor={(t) => t.id}
            keyboardDismissMode="on-drag"
            keyboardShouldPersistTaps="handled"
            ItemSeparatorComponent={Separator}
            contentContainerStyle={
              writableThreads.length === 0 ? styles.emptyList : { paddingBottom: Math.max(insets.bottom, space.lg) }
            }
            renderItem={({ item }) => {
              const uri = item.logoUrl ?? item.peerImageUrl;
              const client = item.kind === "client";
              const sub = subtitleFor(item);
              return (
                <Pressable
                  onPress={() => pickThread(item)}
                  accessibilityRole="button"
                  accessibilityLabel={`Send to ${item.name}`}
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
              loadingInbox ? (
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
        </>
      )}
    </View>
  );
}

function Separator() {
  return <View style={styles.separator} />;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.screen },
  header: {
    height: 52,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: space.lg,
  },
  cancelText: { ...type.body, color: colors.primary },
  headerTitle: { ...type.rowTitle, color: colors.textPrimary },
  headerSpacer: { width: 54 },
  previewCard: {
    marginHorizontal: space.lg,
    marginBottom: space.md,
    padding: space.md,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    gap: space.sm,
  },
  filesRow: { gap: space.sm },
  fileChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    paddingRight: space.sm,
    borderRadius: radius.md,
    backgroundColor: colors.surfaceElevated,
    maxWidth: 210,
    overflow: "hidden",
  },
  fileThumb: { width: 44, height: 44, backgroundColor: colors.inputBg },
  fileDoc: { alignItems: "center", justifyContent: "center" },
  fileInfo: { flexShrink: 1 },
  fileName: { ...type.footnote, color: colors.textPrimary },
  fileSize: { ...type.caption, color: colors.textSecondary },
  previewText: { ...type.subhead, color: colors.textPrimary },
  warningRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  warningText: { ...type.caption, color: colors.warning, flex: 1 },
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
