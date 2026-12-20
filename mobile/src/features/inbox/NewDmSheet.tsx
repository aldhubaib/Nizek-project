import { useCallback, useMemo, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useRouter } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Ionicons } from "@expo/vector-icons";
import { Avatar } from "@/components/Avatar";
import { SearchField } from "@/components/SearchField";
import { Sheet } from "@/components/Sheet";
import { api } from "@/lib/api";
import type { Person } from "@/lib/types";
import { rememberRecent } from "@/features/search/recents";
import { INBOX_QUERY_KEY } from "@/features/inbox/useInbox";
import { filterPeople } from "@/features/inbox/filter-people";
import { avatarSize, colors, space, type } from "@/theme";

export const PEOPLE_QUERY_KEY = ["mobile", "people"] as const;

type Props = {
  visible: boolean;
  onClose: () => void;
  /** Shown for system-wide Admins — switches to the New Group sheet. */
  onCreateGroup?: () => void;
};

/** Staff-only teammate picker. Opens or creates a DM, then pushes the thread. */
export function NewDmSheet({ visible, onClose, onCreateGroup }: Props) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [query, setQuery] = useState("");
  const [openingId, setOpeningId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: PEOPLE_QUERY_KEY,
    queryFn: () => api.people(),
    enabled: visible,
    staleTime: 60_000,
  });

  const close = useCallback(() => {
    setQuery("");
    setOpeningId(null);
    setError(null);
    onClose();
  }, [onClose]);

  const rows = useMemo(() => filterPeople(data?.people ?? [], query), [data?.people, query]);

  const openPerson = useCallback(
    async (person: Person) => {
      if (openingId) return;
      setOpeningId(person.id);
      setError(null);
      try {
        const { threadId } = await api.openDm(person.id);
        await rememberRecent({ kind: "person", id: person.id });
        void queryClient.invalidateQueries({ queryKey: INBOX_QUERY_KEY });
        close();
        router.push({ pathname: "/chat/[threadId]", params: { threadId } });
      } catch (err) {
        setError(err instanceof Error ? err.message : "Couldn't open chat");
      } finally {
        setOpeningId(null);
      }
    },
    [openingId, close, queryClient, router],
  );

  return (
    <Sheet visible={visible} onClose={close}>
      <View style={styles.head}>
        <Text style={styles.title}>New message</Text>
        <Pressable
          onPress={close}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel="Close"
          style={styles.close}
        >
          <Ionicons name="close" size={22} color={colors.textSecondary} />
        </Pressable>
      </View>
      <SearchField value={query} onChangeText={setQuery} placeholder="Search teammates" bare />
      {onCreateGroup && !query.trim() ? (
        <Pressable
          onPress={() => {
            close();
            onCreateGroup();
          }}
          style={({ pressed }) => [styles.groupBtn, pressed && styles.pressed]}
          accessibilityRole="button"
          accessibilityLabel="New group chat"
        >
          <View style={styles.groupIcon}>
            <Ionicons name="people-outline" size={20} color={colors.primary} />
          </View>
          <Text style={styles.groupLabel}>New group</Text>
          <Ionicons name="chevron-forward" size={18} color={colors.textTertiary} />
        </Pressable>
      ) : null}
      {error ? <Text style={styles.error}>{error}</Text> : null}
      {isLoading ? (
        <View style={styles.center}>
          <ActivityIndicator color={colors.textSecondary} />
        </View>
      ) : isError ? (
        <View style={styles.center}>
          <Text style={styles.hint}>Could not load teammates.</Text>
          <Pressable onPress={() => void refetch()} accessibilityRole="button">
            <Text style={styles.retry}>Try again</Text>
          </Pressable>
        </View>
      ) : (
        <FlatList
          data={rows}
          keyExtractor={(p) => p.id}
          keyboardShouldPersistTaps="handled"
          style={styles.list}
          ListEmptyComponent={
            <Text style={styles.hint}>
              {query.trim() ? "No teammates match that search." : "No teammates to message."}
            </Text>
          }
          renderItem={({ item }) => (
            <Pressable
              onPress={() => void openPerson(item)}
              disabled={openingId != null}
              style={({ pressed }) => [styles.row, pressed && styles.pressed]}
              accessibilityRole="button"
              accessibilityLabel={`Message ${item.name}`}
            >
              <Avatar uri={item.imageUrl} name={item.name} size={avatarSize.row} />
              <View style={styles.body}>
                <Text style={styles.name} numberOfLines={1}>
                  {item.name}
                </Text>
                <Text style={styles.email} numberOfLines={1}>
                  {item.email}
                </Text>
              </View>
              {openingId === item.id ? <ActivityIndicator color={colors.primary} /> : null}
            </Pressable>
          )}
        />
      )}
    </Sheet>
  );
}

const styles = StyleSheet.create({
  head: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: space.sm,
    paddingBottom: space.sm,
  },
  title: { ...type.title, color: colors.textPrimary },
  close: {
    minWidth: 44,
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  list: { maxHeight: 420, marginTop: space.sm },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    paddingHorizontal: space.sm,
    paddingVertical: space.sm,
    minHeight: 64,
  },
  pressed: { backgroundColor: colors.surfaceElevated },
  body: { flex: 1, minWidth: 0 },
  name: { ...type.rowTitle, color: colors.textPrimary },
  email: { ...type.footnote, color: colors.textSecondary, marginTop: 2 },
  center: { paddingVertical: space.xxl, alignItems: "center", gap: space.sm },
  hint: { ...type.subhead, color: colors.textSecondary, textAlign: "center", padding: space.lg },
  retry: { ...type.subhead, color: colors.primary, fontWeight: "600" },
  error: { ...type.footnote, color: colors.danger, paddingHorizontal: space.sm, paddingTop: space.sm },
  groupBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    paddingHorizontal: space.sm,
    paddingVertical: space.sm,
    marginTop: space.sm,
    minHeight: 56,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.separator,
  },
  groupIcon: {
    width: avatarSize.row,
    height: avatarSize.row,
    borderRadius: avatarSize.row / 2,
    backgroundColor: "rgba(10, 132, 255, 0.16)",
    alignItems: "center",
    justifyContent: "center",
  },
  groupLabel: { flex: 1, ...type.rowTitle, color: colors.primary },
});
