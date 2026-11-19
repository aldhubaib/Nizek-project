import { useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { api } from "@/lib/api";
import type { MessageSearchHit } from "@/lib/types";
import { colors, space, type } from "@/theme";

const MIN_QUERY = 2;
const MAX_PAGES = 8;

/**
 * Finds messages in the open chat, newest first, and reports the one to show.
 * `onFocus` runs when a result should scroll into view (a new search, or a step).
 */
export function useChatSearch(threadId: string, enabled: boolean, onFocus: (messageId: string) => void) {
  const [query, setQueryState] = useState("");
  const [hits, setHits] = useState<MessageSearchHit[]>([]);
  const [index, setIndex] = useState(0);
  const [busy, setBusy] = useState(false);
  const seq = useRef(0);
  const onFocusRef = useRef(onFocus);
  useEffect(() => {
    onFocusRef.current = onFocus;
  });

  const setQuery = (next: string) => {
    setQueryState(next);
    setHits([]);
    setIndex(0);
    setBusy(next.trim().length >= MIN_QUERY);
  };

  useEffect(() => {
    if (!enabled) return;
    const q = query.trim();
    if (q.length < MIN_QUERY) return;
    const id = ++seq.current;
    const ctrl = new AbortController();
    const timer = setTimeout(() => {
      setBusy(true);
      void collect(threadId, q, ctrl.signal).then(
        (messages) => {
          if (id !== seq.current) return;
          setHits(messages);
          setIndex(0);
          setBusy(false);
          const first = messages[0];
          if (first) onFocusRef.current(first.id);
        },
        (err: unknown) => {
          if (id !== seq.current || (err instanceof Error && err.name === "AbortError")) return;
          setHits([]);
          setIndex(0);
          setBusy(false);
        },
      );
    }, 160);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [enabled, query, threadId]);

  const step = (dir: -1 | 1) => {
    const next = Math.max(0, Math.min(hits.length - 1, index + dir));
    if (next === index) return;
    setIndex(next);
    const hit = hits[next];
    if (hit) onFocusRef.current(hit.id);
  };

  return {
    query,
    setQuery,
    hits,
    index,
    busy,
    activeId: hits[index]?.id ?? null,
    older: () => step(1),
    newer: () => step(-1),
  };
}

async function collect(threadId: string, q: string, signal: AbortSignal): Promise<MessageSearchHit[]> {
  const all: MessageSearchHit[] = [];
  let cursor: { before: string; beforeId: string } | null = null;
  for (let page = 0; page < MAX_PAGES; page++) {
    const res = await api.searchMessages(q, cursor, signal, threadId);
    all.push(...res.messages);
    if (!res.hasMore || res.messages.length === 0) break;
    const last = res.messages[res.messages.length - 1];
    cursor = { before: last.createdAt, beforeId: last.id };
  }
  return all;
}

/** The bar above the keyboard: step through matches in this chat. */
export function MatchBar({
  index,
  count,
  busy,
  onOlder,
  onNewer,
}: {
  index: number;
  count: number;
  busy: boolean;
  onOlder: () => void;
  onNewer: () => void;
}) {
  const label = busy && count === 0 ? "Searching…" : count === 0 ? "No matches" : `${index + 1} of ${count} ${count === 1 ? "match" : "matches"}`;
  return (
    <View style={styles.bar}>
      <Pressable
        onPress={onOlder}
        disabled={count === 0 || index >= count - 1}
        accessibilityRole="button"
        accessibilityLabel="Older match"
        style={({ pressed }) => [styles.step, (count === 0 || index >= count - 1) && styles.stepOff, pressed && styles.stepOn]}
      >
        <Ionicons name="chevron-up" size={22} color={colors.textPrimary} />
      </Pressable>
      <Pressable
        onPress={onNewer}
        disabled={count === 0 || index <= 0}
        accessibilityRole="button"
        accessibilityLabel="Newer match"
        style={({ pressed }) => [styles.step, (count === 0 || index <= 0) && styles.stepOff, pressed && styles.stepOn]}
      >
        <Ionicons name="chevron-down" size={22} color={colors.textPrimary} />
      </Pressable>
      <Text style={styles.label} numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    height: 52,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: space.md,
    gap: space.sm,
    backgroundColor: colors.surface,
  },
  step: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.08)",
  },
  stepOn: { backgroundColor: "rgba(255,255,255,0.16)" },
  stepOff: { opacity: 0.3 },
  label: {
    ...type.subhead,
    color: colors.textSecondary,
    position: "absolute",
    left: 96,
    right: 96,
    textAlign: "center",
  },
});
