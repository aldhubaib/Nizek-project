import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Ionicons } from "@expo/vector-icons";
import { Avatar } from "@/components/Avatar";
import { SearchField } from "@/components/SearchField";
import { api } from "@/lib/api";
import { formatInboxTime } from "@/lib/format";
import type { InboxThread, MessageSearchHit, Person } from "@/lib/types";
import { INBOX_QUERY_KEY, useInbox } from "@/features/inbox/useInbox";
import { clearRecents, loadRecents, rememberRecent, type SearchRecent } from "@/features/search/recents";
import { useIsClient } from "@/features/session/me";
import { colors, memberColor, space, type } from "@/theme";

const SHOWN = 8;
const NO_HITS: MessageSearchHit[] = [];

function isOneToOne(thread: InboxThread): boolean {
  return thread.oneToOne === true || (thread.oneToOne == null && thread.subtitle === "Direct message");
}

export default function SearchScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const queryClient = useQueryClient();
  const isClient = useIsClient();
  const { threads } = useInbox();
  const [query, setQuery] = useState("");
  const [recents, setRecents] = useState<SearchRecent[]>([]);
  const [result, setResult] = useState<{ q: string; hits: MessageSearchHit[]; hasMore: boolean }>({
    q: "",
    hits: [],
    hasMore: false,
  });
  const [searchError, setSearchError] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const seq = useRef(0);

  const peopleQuery = useQuery({
    queryKey: ["people"],
    queryFn: async () => (await api.people()).people,
    enabled: !isClient,
    staleTime: 60_000,
  });

  useEffect(() => {
    void loadRecents().then(setRecents);
  }, []);

  const q = query.trim();
  const needle = q.toLowerCase();

  useEffect(() => {
    const id = ++seq.current;
    if (q.length < 2) return;
    const ctrl = new AbortController();
    const timer = setTimeout(() => {
      setSearchError(null);
      api.searchMessages(q, null, ctrl.signal).then(
        (res) => {
          if (id !== seq.current) return;
          setResult({ q, hits: res.messages, hasMore: res.hasMore });
        },
        (err: unknown) => {
          if (id !== seq.current) return;
          if (err instanceof Error && err.name === "AbortError") return;
          setSearchError(err instanceof Error ? err.message : "Couldn't search");
        },
      );
    }, 250);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [q]);

  const people = useMemo(() => {
    if (!needle || isClient) return [];
    return (peopleQuery.data ?? [])
      .filter(
        (person) =>
          person.name.toLowerCase().includes(needle) || person.email.toLowerCase().includes(needle),
      )
      .slice(0, SHOWN);
  }, [peopleQuery.data, needle, isClient]);

  const chats = useMemo(() => {
    if (!needle) return [];
    return threads
      .filter((thread) => !isOneToOne(thread) && thread.name.toLowerCase().includes(needle))
      .slice(0, SHOWN);
  }, [threads, needle]);

  const remember = useCallback(async (item: SearchRecent) => {
    setRecents(await rememberRecent(item));
  }, []);

  const openChat = useCallback(
    (threadId: string, messageId?: string) => {
      void remember({ kind: "chat", id: threadId });
      router.push({
        pathname: "/chat/[threadId]",
        params: messageId ? { threadId, messageId } : { threadId },
      });
    },
    [remember, router],
  );

  const openPerson = useCallback(
    async (person: Person) => {
      try {
        const { threadId } = await api.openDm(person.id);
        await remember({ kind: "person", id: person.id });
        void queryClient.invalidateQueries({ queryKey: INBOX_QUERY_KEY });
        router.push({ pathname: "/chat/[threadId]", params: { threadId } });
      } catch (err) {
        Alert.alert("Couldn't open chat", err instanceof Error ? err.message : "Try again.");
      }
    },
    [remember, queryClient, router],
  );

  const hits = result.q === q ? result.hits : NO_HITS;
  const hasMore = result.q === q && result.hasMore;
  const showResults = q.length > 0;
  const pending = q.length >= 2 && result.q !== q && !searchError;

  const loadMore = useCallback(async () => {
    const last = hits[hits.length - 1];
    if (!last || !hasMore || loadingMore || q.length < 2) return;
    setLoadingMore(true);
    try {
      const res = await api.searchMessages(q, { before: last.createdAt, beforeId: last.id });
      setResult((prev) =>
        prev.q === q ? { q, hits: [...prev.hits, ...res.messages], hasMore: res.hasMore } : prev,
      );
    } catch (err) {
      setSearchError(err instanceof Error ? err.message : "Couldn't search");
    } finally {
      setLoadingMore(false);
    }
  }, [hits, hasMore, loadingMore, q]);

  const nothing =
    showResults &&
    !searchError &&
    people.length === 0 &&
    chats.length === 0 &&
    hits.length === 0 &&
    !pending;

  return (
    <View style={[styles.screen, { paddingTop: insets.top }]}>
      <View style={styles.bar}>
        <Pressable
          onPress={() => router.back()}
          hitSlop={8}
          style={styles.back}
          accessibilityRole="button"
          accessibilityLabel="Back"
        >
          <Ionicons name="chevron-back" size={28} color={colors.textPrimary} />
        </Pressable>
        <SearchField value={query} onChangeText={setQuery} autoFocus bare placeholder="Search" />
      </View>

      <ScrollView
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentContainerStyle={{ paddingBottom: insets.bottom + space.xxl }}
      >
        {showResults ? (
          <>
            {chats.length > 0 ? (
              <Section title="Chats">
                {chats.map((thread) => (
                  <Pressable
                    key={thread.id}
                    onPress={() => openChat(thread.id)}
                    style={({ pressed }) => [styles.row, pressed && styles.pressed]}
                    accessibilityRole="button"
                    accessibilityLabel={thread.name}
                  >
                    <Avatar
                      uri={thread.logoUrl ?? thread.peerImageUrl}
                      name={thread.name}
                      color={thread.avatar}
                      size={44}
                    />
                    <View style={styles.rowBody}>
                      <Text style={styles.rowTitle} numberOfLines={1}>
                        {thread.name}
                      </Text>
                      <Text style={styles.rowSub} numberOfLines={1}>
                        {thread.subtitle}
                      </Text>
                    </View>
                  </Pressable>
                ))}
              </Section>
            ) : null}

            {people.length > 0 ? (
              <Section title="People">
                {people.map((person) => (
                  <Pressable
                    key={person.id}
                    onPress={() => void openPerson(person)}
                    style={({ pressed }) => [styles.row, pressed && styles.pressed]}
                    accessibilityRole="button"
                    accessibilityLabel={person.name}
                  >
                    <Avatar uri={person.imageUrl} name={person.name} color={memberColor(person.id)} size={44} />
                    <View style={styles.rowBody}>
                      <Text style={styles.rowTitle} numberOfLines={1}>
                        {person.name}
                      </Text>
                      <Text style={styles.rowSub} numberOfLines={1}>
                        {person.email}
                      </Text>
                    </View>
                  </Pressable>
                ))}
              </Section>
            ) : !isClient && peopleQuery.isError ? (
              <Section title="People">
                <Text style={styles.error}>
                  {peopleQuery.error instanceof Error ? peopleQuery.error.message : "Couldn't load people"}
                </Text>
              </Section>
            ) : null}

            {q.length >= 2 && (pending || searchError || hits.length > 0) ? (
              <Section title="Messages">
                {pending && hits.length === 0 ? (
                  <ActivityIndicator color={colors.textSecondary} style={styles.spinner} />
                ) : null}
                {searchError ? <Text style={styles.error}>{searchError}</Text> : null}
                {hits.map((hit) => (
                  <Pressable
                    key={hit.id}
                    onPress={() => openChat(hit.threadId, hit.id)}
                    style={({ pressed }) => [styles.row, pressed && styles.pressed]}
                    accessibilityRole="button"
                    accessibilityLabel={`${hit.threadName}. ${hit.snippet}`}
                  >
                    <View style={styles.rowBody}>
                      <View style={styles.hitTop}>
                        <Text style={styles.rowTitle} numberOfLines={1}>
                          {hit.threadName}
                        </Text>
                        <Text style={styles.time}>{formatInboxTime(hit.createdAt)}</Text>
                        {hit.starred ? (
                          <Ionicons name="star" size={14} color={colors.primaryStrong} />
                        ) : null}
                      </View>
                      <Text style={styles.snippet} numberOfLines={2}>
                        {hit.oneToOne ? null : <Text style={styles.author}>{hit.authorName}: </Text>}
                        <Highlighted text={hit.snippet} start={hit.matchStart} end={hit.matchEnd} />
                      </Text>
                    </View>
                  </Pressable>
                ))}
                {hasMore ? (
                  <Pressable onPress={() => void loadMore()} style={styles.more} accessibilityRole="button">
                    {loadingMore ? (
                      <ActivityIndicator color={colors.textSecondary} />
                    ) : (
                      <Text style={styles.moreLabel}>More messages</Text>
                    )}
                  </Pressable>
                ) : null}
              </Section>
            ) : null}

            {nothing ? (
              <Text style={styles.empty}>No results for “{q}”.</Text>
            ) : null}
          </>
        ) : (
          <Recents
            recents={recents}
            people={peopleQuery.data ?? []}
            threads={threads}
            onPerson={(person) => void openPerson(person)}
            onChat={(threadId) => openChat(threadId)}
            onClear={() => {
              void clearRecents().then(() => setRecents([]));
            }}
          />
        )}
      </ScrollView>
    </View>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>{title}</Text>
      {children}
    </View>
  );
}

function Highlighted({ text, start, end }: { text: string; start: number; end: number }) {
  if (end <= start) return <Text>{text}</Text>;
  return (
    <Text>
      {text.slice(0, start)}
      <Text style={styles.match}>{text.slice(start, end)}</Text>
      {text.slice(end)}
    </Text>
  );
}

function Recents({
  recents,
  people,
  threads,
  onPerson,
  onChat,
  onClear,
}: {
  recents: SearchRecent[];
  people: Person[];
  threads: InboxThread[];
  onPerson: (person: Person) => void;
  onChat: (threadId: string) => void;
  onClear: () => void;
}) {
  const rows = recents.flatMap((recent) => {
    if (recent.kind === "person") {
      const person = people.find((item) => item.id === recent.id);
      return person ? [{ key: `person-${person.id}`, name: person.name, uri: person.imageUrl, color: memberColor(person.id), onPress: () => onPerson(person) }] : [];
    }
    const thread = threads.find((item) => item.id === recent.id);
    return thread
      ? [{ key: `chat-${thread.id}`, name: thread.name, uri: thread.logoUrl ?? thread.peerImageUrl, color: thread.avatar, onPress: () => onChat(thread.id) }]
      : [];
  });

  if (rows.length === 0) {
    return <Text style={styles.hint}>Search for a person, a chat, or something that was said.</Text>;
  }

  return (
    <View style={styles.section}>
      <View style={styles.recentHead}>
        <Text style={styles.sectionTitle}>Recent</Text>
        <Pressable onPress={onClear} hitSlop={8} accessibilityRole="button" accessibilityLabel="Clear all">
          <Text style={styles.clear}>Clear all</Text>
        </Pressable>
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.recentRow}>
        {rows.map((row) => (
          <Pressable key={row.key} onPress={row.onPress} style={styles.recentItem} accessibilityRole="button" accessibilityLabel={row.name}>
            <Avatar uri={row.uri} name={row.name} color={row.color} size={64} />
            <Text style={styles.recentName} numberOfLines={2}>
              {row.name}
            </Text>
          </Pressable>
        ))}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.screen },
  bar: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    paddingRight: space.lg,
    paddingBottom: space.md,
  },
  back: { minWidth: 44, minHeight: 44, alignItems: "center", justifyContent: "center" },
  section: { marginTop: space.lg },
  sectionTitle: {
    fontSize: 22,
    fontWeight: "700",
    color: colors.textPrimary,
    paddingHorizontal: space.lg,
    marginBottom: space.sm,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
  },
  pressed: { backgroundColor: colors.surfaceElevated },
  rowBody: { flex: 1, gap: 2 },
  rowTitle: { ...type.rowTitle, color: colors.textPrimary },
  rowSub: { ...type.footnote, color: colors.textSecondary },
  hitTop: { flexDirection: "row", alignItems: "center", gap: space.sm },
  time: { ...type.footnote, color: colors.textSecondary },
  snippet: { ...type.subhead, color: colors.textSecondary },
  author: { color: colors.textSecondary },
  match: { color: colors.primaryStrong, fontWeight: "700" },
  spinner: { marginVertical: space.lg },
  error: { ...type.footnote, color: colors.danger, paddingHorizontal: space.lg, paddingBottom: space.sm },
  more: { minHeight: 44, alignItems: "center", justifyContent: "center" },
  moreLabel: { ...type.subhead, color: colors.primaryStrong },
  empty: { ...type.body, color: colors.textSecondary, paddingHorizontal: space.lg, paddingTop: space.xl },
  hint: { ...type.body, color: colors.textSecondary, paddingHorizontal: space.lg, paddingTop: space.xl },
  recentHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingRight: space.lg },
  clear: { ...type.subhead, color: colors.primary },
  recentRow: { paddingHorizontal: space.lg, gap: space.lg, paddingTop: space.sm },
  recentItem: { width: 76, alignItems: "center", gap: space.sm },
  recentName: { ...type.footnote, color: colors.textPrimary, textAlign: "center" },
});
