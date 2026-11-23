import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useRouter } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { GlassView } from "expo-glass-effect";
import { Ionicons } from "@expo/vector-icons";
import { Avatar } from "@/components/Avatar";
import { ClientChip } from "@/components/ClientChip";
import { liquidGlass } from "@/components/liquid-glass";
import { SearchField } from "@/components/SearchField";
import { api } from "@/lib/api";
import { formatInboxTime } from "@/lib/format";
import type { FileSearchHit, FileSearchKind, InboxThread, MessageSearchHit, Person } from "@/lib/types";
import { filterPeople } from "@/features/inbox/filter-people";
import { PEOPLE_QUERY_KEY } from "@/features/inbox/NewDmSheet";
import { INBOX_QUERY_KEY, useInbox } from "@/features/inbox/useInbox";
import { useIsClient } from "@/features/session/me";
import { clearRecents, loadRecents, rememberRecent, type SearchRecent } from "@/features/search/recents";
import { avatarSize, colors, radius, space, type } from "@/theme";
import { useVoiceBarInset } from "@/features/voice/VoiceMiniPlayer";

const SHOWN = 8;
const NO_HITS: MessageSearchHit[] = [];
const NO_FILES: FileSearchHit[] = [];

const FILE_ICON: Record<FileSearchKind, "image-outline" | "videocam-outline" | "mic-outline" | "document-text-outline"> = {
  image: "image-outline",
  video: "videocam-outline",
  audio: "mic-outline",
  file: "document-text-outline",
};

export default function SearchScreen() {
  const insets = useSafeAreaInsets();
  const voiceBarInset = useVoiceBarInset();
  const router = useRouter();
  const queryClient = useQueryClient();
  const isClient = useIsClient();
  const { threads } = useInbox();
  const [query, setQuery] = useState("");
  const [recents, setRecents] = useState<SearchRecent[]>([]);
  const [openingPersonId, setOpeningPersonId] = useState<string | null>(null);
  const [result, setResult] = useState<{
    q: string;
    hits: MessageSearchHit[];
    hasMore: boolean;
    files: FileSearchHit[];
    filesHasMore: boolean;
  }>({
    q: "",
    hits: [],
    hasMore: false,
    files: [],
    filesHasMore: false,
  });
  const [searchError, setSearchError] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState<"messages" | "files" | null>(null);
  const seq = useRef(0);

  const peopleQuery = useQuery({
    queryKey: PEOPLE_QUERY_KEY,
    queryFn: () => api.people(),
    enabled: !isClient,
    staleTime: 60_000,
  });
  const people = useMemo(() => peopleQuery.data?.people ?? [], [peopleQuery.data?.people]);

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
          setResult({
            q,
            hits: res.messages,
            hasMore: res.hasMore,
            files: res.files ?? [],
            filesHasMore: res.filesHasMore ?? false,
          });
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

  const chats = useMemo(() => {
    if (!needle) return [];
    return threads.filter((thread) => thread.name.toLowerCase().includes(needle)).slice(0, SHOWN);
  }, [threads, needle]);

  const matchedPeople = useMemo(() => {
    if (isClient || !needle) return [];
    return filterPeople(people, q).slice(0, SHOWN);
  }, [isClient, needle, people, q]);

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
      if (openingPersonId) return;
      setOpeningPersonId(person.id);
      try {
        const { threadId } = await api.openDm(person.id);
        await remember({ kind: "person", id: person.id });
        void queryClient.invalidateQueries({ queryKey: INBOX_QUERY_KEY });
        router.push({ pathname: "/chat/[threadId]", params: { threadId } });
      } catch (err) {
        setSearchError(err instanceof Error ? err.message : "Couldn't open chat");
      } finally {
        setOpeningPersonId(null);
      }
    },
    [openingPersonId, remember, queryClient, router],
  );

  const hits = result.q === q ? result.hits : NO_HITS;
  const files = result.q === q ? result.files : NO_FILES;
  const hasMore = result.q === q && result.hasMore;
  const filesHasMore = result.q === q && result.filesHasMore;
  const showResults = q.length > 0;
  const pending = q.length >= 2 && result.q !== q && !searchError;

  const loadMore = useCallback(async () => {
    const last = hits[hits.length - 1];
    if (!last || !hasMore || loadingMore || q.length < 2) return;
    setLoadingMore("messages");
    try {
      const res = await api.searchMessages(q, { before: last.createdAt, beforeId: last.id });
      setResult((prev) =>
        prev.q === q ? { ...prev, hits: [...prev.hits, ...res.messages], hasMore: res.hasMore } : prev,
      );
    } catch (err) {
      setSearchError(err instanceof Error ? err.message : "Couldn't search");
    } finally {
      setLoadingMore(null);
    }
  }, [hits, hasMore, loadingMore, q]);

  const loadMoreFiles = useCallback(async () => {
    const last = files[files.length - 1];
    if (!last || !filesHasMore || loadingMore || q.length < 2) return;
    setLoadingMore("files");
    try {
      const res = await api.searchMessages(q, { fileBefore: last.createdAt, fileBeforeId: last.id });
      setResult((prev) =>
        prev.q === q
          ? { ...prev, files: [...prev.files, ...(res.files ?? [])], filesHasMore: res.filesHasMore ?? false }
          : prev,
      );
    } catch (err) {
      setSearchError(err instanceof Error ? err.message : "Couldn't search");
    } finally {
      setLoadingMore(null);
    }
  }, [files, filesHasMore, loadingMore, q]);

  const nothing =
    showResults &&
    !searchError &&
    chats.length === 0 &&
    matchedPeople.length === 0 &&
    files.length === 0 &&
    hits.length === 0 &&
    !pending;

  return (
    <View style={[styles.screen, { paddingTop: insets.top + voiceBarInset }]}>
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

      <KeyboardAvoidingView style={styles.body} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      {showResults ? (
      <ScrollView
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentContainerStyle={{ paddingBottom: insets.bottom + space.xxl }}
      >
          <>
            {matchedPeople.length > 0 ? (
              <Section title="People">
                {matchedPeople.map((person) => (
                  <Pressable
                    key={person.id}
                    onPress={() => void openPerson(person)}
                    disabled={openingPersonId != null}
                    style={({ pressed }) => [styles.row, pressed && styles.pressed]}
                    accessibilityRole="button"
                    accessibilityLabel={`Message ${person.name}`}
                  >
                    <Avatar uri={person.imageUrl} name={person.name} size={44} />
                    <View style={styles.rowBody}>
                      <Text style={styles.rowTitle} numberOfLines={1}>
                        {person.name}
                      </Text>
                      <Text style={styles.rowSub} numberOfLines={1}>
                        {person.email}
                      </Text>
                    </View>
                    {openingPersonId === person.id ? (
                      <ActivityIndicator color={colors.primary} />
                    ) : null}
                  </Pressable>
                ))}
              </Section>
            ) : null}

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
                      mark={thread.kind === "client" ? "people" : null}
                    />
                    <View style={styles.rowBody}>
                      <View style={styles.identity}>
                        <Text style={[styles.rowTitle, styles.identityName]} numberOfLines={1}>
                          {thread.name}
                        </Text>
                        {thread.kind === "client" ? <ClientChip /> : null}
                      </View>
                      <Text style={styles.rowSub} numberOfLines={1}>
                        {thread.subtitle}
                      </Text>
                    </View>
                  </Pressable>
                ))}
              </Section>
            ) : null}

            {pending ? <ActivityIndicator color={colors.textSecondary} style={styles.spinner} /> : null}

            {files.length > 0 ? (
              <Section title="Files">
                {files.map((file) => (
                  <Pressable
                    key={file.id}
                    onPress={() => openChat(file.threadId, file.messageId)}
                    style={({ pressed }) => [styles.row, pressed && styles.pressed]}
                    accessibilityRole="button"
                    accessibilityLabel={`${file.name}, in ${file.threadName}`}
                  >
                    <View style={styles.fileGlyph}>
                      <Ionicons name={FILE_ICON[file.kind]} size={22} color={colors.primaryStrong} />
                    </View>
                    <View style={styles.rowBody}>
                      <View style={styles.hitTop}>
                        <Text style={[styles.rowTitle, styles.fileName]} numberOfLines={1}>
                          <Highlighted text={file.name} start={file.matchStart} end={file.matchEnd} />
                        </Text>
                        <Text style={styles.time}>{formatInboxTime(file.createdAt)}</Text>
                      </View>
                      <Text style={styles.rowSub} numberOfLines={1}>
                        {file.threadName}
                      </Text>
                    </View>
                  </Pressable>
                ))}
                {filesHasMore ? (
                  <Pressable onPress={() => void loadMoreFiles()} style={styles.more} accessibilityRole="button">
                    {loadingMore === "files" ? (
                      <ActivityIndicator color={colors.textSecondary} />
                    ) : (
                      <Text style={styles.moreLabel}>More files</Text>
                    )}
                  </Pressable>
                ) : null}
              </Section>
            ) : null}

            {searchError || hits.length > 0 ? (
              <Section title="Messages">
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
                    {loadingMore === "messages" ? (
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
      </ScrollView>
      ) : (
        <Recents
          recents={recents}
          threads={threads}
          people={people}
          onChat={(threadId) => openChat(threadId)}
          onPerson={(person) => void openPerson(person)}
          openingPersonId={openingPersonId}
          onClear={() => {
            void clearRecents().then(() => setRecents([]));
          }}
        />
      )}
      </KeyboardAvoidingView>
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
  threads,
  people,
  onChat,
  onPerson,
  openingPersonId,
  onClear,
}: {
  recents: SearchRecent[];
  threads: InboxThread[];
  people: Person[];
  onChat: (threadId: string) => void;
  onPerson: (person: Person) => void;
  openingPersonId: string | null;
  onClear: () => void;
}) {
  const insets = useSafeAreaInsets();
  type RecentRow =
    | { kind: "chat"; thread: InboxThread }
    | { kind: "person"; person: Person };
  const rows = recents.flatMap((recent): RecentRow[] => {
    if (recent.kind === "chat") {
      const thread = threads.find((item) => item.id === recent.id);
      return thread ? [{ kind: "chat", thread }] : [];
    }
    const person = people.find((item) => item.id === recent.id);
    return person ? [{ kind: "person", person }] : [];
  });

  if (rows.length === 0) {
    return (
      <View style={styles.emptyState}>
        <Ionicons name="search-outline" size={40} color={colors.textTertiary} />
        <Text style={styles.hint}>Search for a chat, a teammate, a file, or something that was said.</Text>
      </View>
    );
  }

  return (
    <ScrollView
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      contentContainerStyle={{ paddingBottom: insets.bottom + space.xxl }}
    >
    <View style={styles.section}>
      <View style={styles.recentHead}>
        <Text style={styles.recentTitle}>Recent</Text>
        <ClearAll onPress={onClear} />
      </View>
      {rows.map((row) =>
        row.kind === "chat" ? (
          <Pressable
            key={`chat:${row.thread.id}`}
            onPress={() => onChat(row.thread.id)}
            style={({ pressed }) => [styles.row, pressed && styles.pressed]}
            accessibilityRole="button"
            accessibilityLabel={row.thread.name}
          >
            <Avatar
              uri={row.thread.logoUrl ?? row.thread.peerImageUrl}
              name={row.thread.name}
              color={row.thread.avatar}
              size={avatarSize.row}
              mark={row.thread.kind === "client" ? "people" : null}
            />
            <View style={styles.rowBody}>
              <View style={styles.identity}>
                <Text style={[styles.rowTitle, styles.identityName]} numberOfLines={1}>
                  {row.thread.name}
                </Text>
                {row.thread.kind === "client" ? <ClientChip /> : null}
              </View>
              {row.thread.subtitle ? (
                <Text style={styles.rowSub} numberOfLines={1}>
                  {row.thread.subtitle}
                </Text>
              ) : null}
            </View>
          </Pressable>
        ) : (
          <Pressable
            key={`person:${row.person.id}`}
            onPress={() => onPerson(row.person)}
            disabled={openingPersonId != null}
            style={({ pressed }) => [styles.row, pressed && styles.pressed]}
            accessibilityRole="button"
            accessibilityLabel={`Message ${row.person.name}`}
          >
            <Avatar uri={row.person.imageUrl} name={row.person.name} size={avatarSize.row} />
            <View style={styles.rowBody}>
              <Text style={styles.rowTitle} numberOfLines={1}>
                {row.person.name}
              </Text>
              <Text style={styles.rowSub} numberOfLines={1}>
                {row.person.email}
              </Text>
            </View>
            {openingPersonId === row.person.id ? <ActivityIndicator color={colors.primary} /> : null}
          </Pressable>
        ),
      )}
    </View>
    </ScrollView>
  );
}

/** Padded pill, centered on the Recent title. Glass on iOS 26, a solid fill elsewhere. */
function ClearAll({ onPress }: { onPress: () => void }) {
  const glass = liquidGlass();
  const label = <Text style={styles.clearLabel}>Clear all</Text>;
  return (
    <Pressable
      onPress={onPress}
      hitSlop={8}
      accessibilityRole="button"
      accessibilityLabel="Clear all"
      style={({ pressed }) => [pressed && !glass && styles.pressed]}
    >
      {glass ? (
        <GlassView glassEffectStyle="regular" colorScheme="dark" isInteractive style={styles.clearButton}>
          {label}
        </GlassView>
      ) : (
        <View style={[styles.clearButton, styles.clearSolid]}>{label}</View>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.screen },
  body: { flex: 1 },
  emptyState: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: space.xl,
    gap: space.md,
  },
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
  identity: { flexDirection: "row", alignItems: "center", gap: space.xs },
  identityName: { flexShrink: 1 },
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
  hint: { ...type.body, color: colors.textSecondary, textAlign: "center" },
  fileGlyph: {
    width: 44,
    height: 44,
    borderRadius: radius.md,
    backgroundColor: colors.surfaceElevated,
    alignItems: "center",
    justifyContent: "center",
  },
  fileName: { flex: 1 },
  recentHead: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: space.lg,
    marginBottom: space.sm,
  },
  recentTitle: { fontSize: 22, fontWeight: "700", color: colors.textPrimary },
  clearButton: {
    paddingHorizontal: space.lg,
    paddingVertical: space.sm,
    minHeight: 36,
    borderRadius: radius.pill,
    alignItems: "center",
    justifyContent: "center",
  },
  clearSolid: { backgroundColor: colors.surfaceElevated },
  clearLabel: { ...type.subhead, color: colors.textPrimary, fontWeight: "600" },
});
