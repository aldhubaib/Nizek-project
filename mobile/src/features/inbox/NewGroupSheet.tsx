import { useCallback, useMemo, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { Image } from "expo-image";
import * as ImagePicker from "expo-image-picker";
import { useRouter } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Ionicons } from "@expo/vector-icons";
import { Avatar } from "@/components/Avatar";
import { SearchField } from "@/components/SearchField";
import { Sheet } from "@/components/Sheet";
import { api, uploadFile } from "@/lib/api";
import type { Person } from "@/lib/types";
import { INBOX_QUERY_KEY } from "@/features/inbox/useInbox";
import { filterPeople } from "@/features/inbox/filter-people";
import { PEOPLE_QUERY_KEY } from "@/features/inbox/NewDmSheet";
import { avatarSize, colors, radius, space, type } from "@/theme";

type Props = {
  visible: boolean;
  onClose: () => void;
};

/** Admin-only standalone staff group creation sheet. */
export function NewGroupSheet({ visible, onClose }: Props) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [title, setTitle] = useState("");
  const [query, setQuery] = useState("");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: PEOPLE_QUERY_KEY,
    queryFn: () => api.people(),
    enabled: visible,
    staleTime: 60_000,
  });

  const close = useCallback(() => {
    setTitle("");
    setQuery("");
    setSelectedIds([]);
    setAvatarUrl(null);
    setUploadingPhoto(false);
    setCreating(false);
    setError(null);
    onClose();
  }, [onClose]);

  const rows = useMemo(() => filterPeople(data?.people ?? [], query), [data?.people, query]);

  const toggleMember = useCallback((id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  }, []);

  const pickPhoto = useCallback(async () => {
    if (uploadingPhoto || creating) return;
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      Alert.alert("Photos permission needed", "Allow photo library access in Settings to pick a group photo.");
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
    setUploadingPhoto(true);
    setError(null);
    try {
      const uploaded = await uploadFile({
        uri: asset.uri,
        name: asset.fileName ?? `group-${Date.now()}.jpg`,
        mimeType: asset.mimeType ?? "image/jpeg",
        size: asset.fileSize ?? null,
      });
      setAvatarUrl(uploaded.url);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't upload photo");
    } finally {
      setUploadingPhoto(false);
    }
  }, [uploadingPhoto, creating]);

  const canCreate = title.trim().length > 0 && selectedIds.length > 0 && !creating && !uploadingPhoto;

  const create = useCallback(async () => {
    if (!canCreate) return;
    setCreating(true);
    setError(null);
    try {
      const res = await api.createGroup({
        title: title.trim(),
        memberIds: selectedIds,
        avatarUrl,
      });
      void queryClient.invalidateQueries({ queryKey: INBOX_QUERY_KEY });
      close();
      router.push({ pathname: "/chat/[threadId]", params: { threadId: res.threadId } });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't create group");
    } finally {
      setCreating(false);
    }
  }, [canCreate, title, selectedIds, avatarUrl, queryClient, close, router]);

  return (
    <Sheet visible={visible} onClose={close}>
      <View style={styles.head}>
        <Pressable
          onPress={close}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel="Cancel"
          style={styles.headBtn}
        >
          <Text style={styles.cancelText}>Cancel</Text>
        </Pressable>
        <Text style={styles.title}>New group</Text>
        <Pressable
          onPress={() => void create()}
          disabled={!canCreate}
          hitSlop={8}
          accessibilityRole="button"
          accessibilityLabel="Create group"
          style={styles.headBtn}
        >
          {creating ? (
            <ActivityIndicator size="small" color={colors.primary} />
          ) : (
            <Text style={[styles.createText, !canCreate && styles.createDisabled]}>Create</Text>
          )}
        </Pressable>
      </View>

      <View style={styles.identityRow}>
        <Pressable
          onPress={() => void pickPhoto()}
          disabled={uploadingPhoto || creating}
          accessibilityRole="button"
          accessibilityLabel="Choose group photo"
          style={styles.photoBtn}
        >
          {uploadingPhoto ? (
            <ActivityIndicator size="small" color={colors.primary} />
          ) : avatarUrl ? (
            <Image source={{ uri: avatarUrl }} style={styles.photoImg} contentFit="cover" />
          ) : (
            <Ionicons name="camera-outline" size={22} color={colors.textSecondary} />
          )}
        </Pressable>
        <TextInput
          value={title}
          onChangeText={setTitle}
          placeholder="Group name (required)"
          placeholderTextColor={colors.textSecondary}
          maxLength={80}
          style={styles.nameInput}
          returnKeyType="done"
        />
      </View>

      <Text style={styles.counter}>
        {selectedIds.length === 0
          ? "Select at least 1 teammate"
          : `${selectedIds.length + 1} members (including you)`}
      </Text>

      <SearchField value={query} onChangeText={setQuery} placeholder="Search teammates" bare />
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
          keyExtractor={(p: Person) => p.id}
          keyboardShouldPersistTaps="handled"
          style={styles.list}
          ListEmptyComponent={
            <Text style={styles.hint}>
              {query.trim() ? "No teammates match that search." : "No teammates available."}
            </Text>
          }
          renderItem={({ item }) => {
            const selected = selectedIds.includes(item.id);
            return (
              <Pressable
                onPress={() => toggleMember(item.id)}
                disabled={creating}
                style={({ pressed }) => [styles.row, pressed && styles.pressed]}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: selected }}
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
                <View style={[styles.check, selected && styles.checkSelected]}>
                  {selected ? <Ionicons name="checkmark" size={14} color={colors.white} /> : null}
                </View>
              </Pressable>
            );
          }}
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
  headBtn: {
    minWidth: 56,
    minHeight: 44,
    justifyContent: "center",
  },
  cancelText: { ...type.body, color: colors.textSecondary },
  title: { ...type.title, color: colors.textPrimary },
  createText: { ...type.body, color: colors.primary, fontWeight: "600", textAlign: "right" },
  createDisabled: { color: colors.textTertiary },
  identityRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    paddingHorizontal: space.sm,
    paddingBottom: space.sm,
  },
  photoBtn: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.separator,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  photoImg: { width: 52, height: 52 },
  nameInput: {
    flex: 1,
    height: 44,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    paddingHorizontal: space.md,
    color: colors.textPrimary,
    ...type.body,
  },
  counter: {
    ...type.footnote,
    color: colors.textSecondary,
    paddingHorizontal: space.sm,
    paddingBottom: space.sm,
  },
  list: { maxHeight: 340, marginTop: space.sm },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    paddingHorizontal: space.sm,
    paddingVertical: space.sm,
    minHeight: 60,
  },
  pressed: { backgroundColor: colors.surfaceElevated },
  body: { flex: 1, minWidth: 0 },
  name: { ...type.rowTitle, color: colors.textPrimary },
  email: { ...type.footnote, color: colors.textSecondary, marginTop: 2 },
  check: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: colors.textTertiary,
    alignItems: "center",
    justifyContent: "center",
  },
  checkSelected: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  center: { paddingVertical: space.xxl, alignItems: "center", gap: space.sm },
  hint: { ...type.subhead, color: colors.textSecondary, textAlign: "center", padding: space.lg },
  retry: { ...type.subhead, color: colors.primary, fontWeight: "600" },
  error: { ...type.footnote, color: colors.danger, paddingHorizontal: space.sm, paddingTop: space.sm },
});
