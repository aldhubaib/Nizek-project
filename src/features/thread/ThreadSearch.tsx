import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { api } from "@/lib/api";
import { formatInboxTime } from "@/lib/format";
import type { MessageSearchHit } from "@/lib/types";
import { colors, radius, space, type } from "@/theme";

/** Search field and hits for the open chat only. */
export function ThreadSearch({
  threadId,
  top,
  onClose,
  onPick,
}: {
  threadId: string;
  top: number;
  onClose: () => void;
  onPick: (messageId: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<MessageSearchHit[]>([]);
  const [busy, setBusy] = useState(false);
  const [miss, setMiss] = useState(false);
  const seq = useRef(0);
  const q = query.trim();

  useEffect(() => {
    const id = ++seq.current;
    if (q.length < 2) return;
    const ctrl = new AbortController();
    const timer = setTimeout(() => {
      setBusy(true);
      setMiss(false);
      api.searchMessages(q, null, ctrl.signal, threadId).then(
        (res) => {
          if (id !== seq.current) return;
          setHits(res.messages);
          setMiss(res.messages.length === 0);
          setBusy(false);
        },
        (err: unknown) => {
          if (id !== seq.current || (err instanceof Error && err.name === "AbortError")) return;
          setHits([]);
          setMiss(true);
          setBusy(false);
        },
      );
    }, 180);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [q, threadId]);

  const shown = q.length >= 2 ? hits : [];

  return (
    <View style={[styles.wrap, { top }]}>
      <View style={styles.field}>
        <Ionicons name="search" size={18} color={colors.textSecondary} />
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="Search this chat"
          placeholderTextColor={colors.placeholder}
          style={styles.input}
          autoFocus
          autoCorrect={false}
          autoCapitalize="none"
          returnKeyType="search"
          keyboardAppearance="dark"
          selectionColor={colors.primary}
          accessibilityLabel="Search this chat"
        />
        {busy ? <ActivityIndicator color={colors.textSecondary} /> : null}
        <Pressable onPress={onClose} hitSlop={8} accessibilityRole="button" accessibilityLabel="Close search">
          <Ionicons name="close" size={20} color={colors.textSecondary} />
        </Pressable>
      </View>
      {q.length >= 2 && (shown.length > 0 || miss) ? (
        <ScrollView style={styles.results} keyboardShouldPersistTaps="handled">
          {miss ? (
            <Text style={styles.empty}>No messages</Text>
          ) : (
            shown.map((hit) => (
              <Pressable key={hit.id} onPress={() => onPick(hit.id)} style={styles.hit} accessibilityRole="button">
                <View style={styles.hitTop}>
                  <Text style={styles.author} numberOfLines={1}>
                    {hit.authorName}
                  </Text>
                  <Text style={styles.time}>{formatInboxTime(hit.createdAt)}</Text>
                </View>
                <Text style={styles.snippet} numberOfLines={2}>
                  {hit.snippet}
                </Text>
              </Pressable>
            ))
          )}
        </ScrollView>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: "absolute", left: space.md, right: space.md, zIndex: 18 },
  field: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    height: 44,
    paddingHorizontal: space.md,
    borderRadius: radius.pill,
    backgroundColor: colors.surfaceElevated,
  },
  input: { flex: 1, ...type.body, color: colors.textPrimary, padding: 0 },
  results: {
    marginTop: space.sm,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    overflow: "hidden",
    maxHeight: 320,
  },
  hit: { paddingHorizontal: space.md, paddingVertical: space.sm, gap: 2 },
  hitTop: { flexDirection: "row", alignItems: "center", gap: space.sm },
  author: { ...type.footnote, fontWeight: "600", color: colors.textPrimary, flex: 1 },
  time: { ...type.caption, color: colors.textTertiary },
  snippet: { ...type.footnote, color: colors.textSecondary },
  empty: { ...type.footnote, color: colors.textSecondary, padding: space.md, textAlign: "center" },
});
