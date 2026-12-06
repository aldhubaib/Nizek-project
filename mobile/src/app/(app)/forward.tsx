import { useCallback, useMemo, useState } from "react";
import { Alert, Pressable, StyleSheet, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import * as Crypto from "expo-crypto";
import * as Haptics from "expo-haptics";
import { SearchField } from "@/components/SearchField";
import { EmptyState } from "@/components/EmptyState";
import { ChatPickerList } from "@/features/inbox/ChatPickerList";
import { useInbox } from "@/features/inbox/useInbox";
import { consumeForwardPayload } from "@/features/thread/forward-handoff";
import { useVoiceBarInset } from "@/features/voice/VoiceMiniPlayer";
import { api } from "@/lib/api";
import type { InboxThread } from "@/lib/types";
import { colors, space, type } from "@/theme";

export default function ForwardScreen() {
  const insets = useSafeAreaInsets();
  const voiceBarInset = useVoiceBarInset();
  const router = useRouter();
  const { threads, isLoading } = useInbox();
  const [query, setQuery] = useState("");
  const [payload] = useState(() => consumeForwardPayload());
  const [sending, setSending] = useState(false);

  const writableThreads = useMemo(() => {
    const q = query.trim().toLowerCase();
    return threads.filter((t) => {
      if (t.inactive || t.readOnly) return false;
      if (!q) return true;
      return t.name.toLowerCase().includes(q) || t.subtitle.toLowerCase().includes(q);
    });
  }, [threads, query]);

  const dismiss = useCallback(() => {
    if (router.canGoBack()) router.back();
    else router.replace("/");
  }, [router]);

  const pick = useCallback(
    async (thread: InboxThread) => {
      if (!payload || sending) return;
      setSending(true);
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
      try {
        const clientMessageId = Crypto.randomUUID();
        await api.send(thread.id, {
          body: payload.body,
          clientMessageId,
          replyToId: null,
          attachments: payload.attachments,
        });
        router.replace({ pathname: "/chat/[threadId]", params: { threadId: thread.id } });
      } catch (err) {
        setSending(false);
        Alert.alert("Could not forward", err instanceof Error ? err.message : "Please try again.");
      }
    },
    [payload, sending, router],
  );

  return (
    <View style={[styles.screen, { paddingTop: insets.top + voiceBarInset }]}>
      <View style={styles.header}>
        <Pressable onPress={dismiss} hitSlop={10} accessibilityRole="button" accessibilityLabel="Cancel">
          <Text style={styles.cancelText}>Cancel</Text>
        </Pressable>
        <Text style={styles.headerTitle}>Forward to</Text>
        <View style={styles.headerSpacer} />
      </View>

      {!payload ? (
        <EmptyState
          icon="arrow-redo-outline"
          title="Nothing to forward"
          body="Go back and choose a message again."
          actionLabel="Back"
          onAction={dismiss}
        />
      ) : (
        <>
          <SearchField value={query} onChangeText={setQuery} placeholder="Search chats" />
          <ChatPickerList
            threads={writableThreads}
            loading={isLoading}
            query={query}
            onPick={(thread) => void pick(thread)}
            accessibilityVerb="Forward to"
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
});
