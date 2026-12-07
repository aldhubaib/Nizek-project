import { useCallback, useEffect, useMemo, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { Image } from "expo-image";
import { useRouter } from "expo-router";
import { useIncomingShare } from "expo-sharing";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import * as Haptics from "expo-haptics";
import { Ionicons } from "@expo/vector-icons";
import { colors, radius, space, type } from "@/theme";
import { formatBytes } from "@/lib/format";
import type { InboxThread } from "@/lib/types";
import { useInbox } from "@/features/inbox/useInbox";
import { ChatPickerList } from "@/features/inbox/ChatPickerList";
import { normalizeIncomingPayloads, type ShareDraft } from "@/features/share/incoming";
import { stageShareDraft } from "@/features/share/draft-handoff";
import { SearchField } from "@/components/SearchField";
import { EmptyState, LoadingState } from "@/components/EmptyState";
import { useVoiceBarInset } from "@/features/voice/VoiceMiniPlayer";

export default function ShareTargetScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { threads, isLoading: loadingInbox } = useInbox();
  const { sharedPayloads, resolvedSharedPayloads, isResolving, error, clearSharedPayloads } = useIncomingShare();

  const [query, setQuery] = useState("");
  const [result, setResult] = useState<{ signature: string; draft: ShareDraft } | null>(null);
  const [timedOutFor, setTimedOutFor] = useState<string | null>(null);

  const rawSignature = useMemo(
    () => sharedPayloads.map((p) => `${p.shareType}:${p.value}`).join("|"),
    [sharedPayloads],
  );

  // Guard against `expo-sharing`'s URL resolution hanging on slow/blocked links
  // (e.g. WhatsApp shares): fall back to the raw payloads after 2.5s.
  useEffect(() => {
    if (!isResolving || !rawSignature) return;
    const timer = setTimeout(() => setTimedOutFor(rawSignature), 2500);
    return () => clearTimeout(timer);
  }, [isResolving, rawSignature]);

  const effectiveResolving = isResolving && timedOutFor !== rawSignature;

  const signature = useMemo(() => {
    const src = resolvedSharedPayloads.length > 0 ? resolvedSharedPayloads : sharedPayloads;
    return src
      .map((p) => `${p.shareType}:${p.value}:${"contentUri" in p ? (p.contentUri ?? "") : ""}`)
      .join("|");
  }, [resolvedSharedPayloads, sharedPayloads]);

  useEffect(() => {
    if (effectiveResolving || !signature) return;

    let cancelled = false;
    void normalizeIncomingPayloads(resolvedSharedPayloads, sharedPayloads)
      .then((normalized) => {
        if (cancelled) return;
        setResult({ signature, draft: normalized });
      })
      .catch(() => {
        if (cancelled) return;
        setResult({
          signature,
          draft: { text: "", files: [], warnings: ["Couldn't read the shared item."] },
        });
      });
    return () => {
      cancelled = true;
    };
  }, [effectiveResolving, signature, resolvedSharedPayloads, sharedPayloads]);

  const draft = signature && result?.signature === signature ? result.draft : null;
  const preparing = Boolean(signature) && result?.signature !== signature;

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
  const busy = !error && (effectiveResolving || preparing);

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

          <ChatPickerList
            threads={writableThreads}
            loading={loadingInbox}
            query={query}
            onPick={pickThread}
            bottomInset={insets.bottom}
          />
        </>
      )}
    </View>
  );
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
});
