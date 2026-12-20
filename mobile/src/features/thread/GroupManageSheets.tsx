import { useCallback, useMemo, useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useQuery } from "@tanstack/react-query";
import { Ionicons } from "@expo/vector-icons";
import { Avatar } from "@/components/Avatar";
import { SearchField } from "@/components/SearchField";
import { Sheet } from "@/components/Sheet";
import { api } from "@/lib/api";
import type { GroupChatPerson } from "@/lib/types";
import { avatarSize, colors, radius, space, type } from "@/theme";

export function RenameGroupSheet({
  visible,
  conversationId,
  initialTitle,
  onClose,
  onSaved,
}: {
  visible: boolean;
  conversationId: string;
  initialTitle: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [title, setTitle] = useState(initialTitle);
  const [prevVisible, setPrevVisible] = useState(visible);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (visible !== prevVisible) {
    setPrevVisible(visible);
    if (visible) {
      setTitle(initialTitle);
      setError(null);
      setSaving(false);
    }
  }

  const canSave = title.trim().length > 0 && title.trim() !== initialTitle.trim() && !saving;

  const save = useCallback(async () => {
    if (!canSave) return;
    setSaving(true);
    setError(null);
    try {
      await api.updateGroup(conversationId, { title: title.trim() });
      onSaved();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't rename group");
    } finally {
      setSaving(false);
    }
  }, [canSave, conversationId, title, onSaved, onClose]);

  return (
    <Sheet visible={visible} onClose={onClose}>
      <View style={styles.head}>
        <Pressable onPress={onClose} style={styles.headBtn} accessibilityRole="button">
          <Text style={styles.cancelText}>Cancel</Text>
        </Pressable>
        <Text style={styles.title}>Rename group</Text>
        <Pressable
          onPress={() => void save()}
          disabled={!canSave}
          style={styles.headBtn}
          accessibilityRole="button"
        >
          {saving ? (
            <ActivityIndicator size="small" color={colors.primary} />
          ) : (
            <Text style={[styles.saveText, !canSave && styles.saveDisabled]}>Save</Text>
          )}
        </Pressable>
      </View>
      <TextInput
        value={title}
        onChangeText={setTitle}
        placeholder="Group name"
        placeholderTextColor={colors.textSecondary}
        maxLength={80}
        autoFocus
        style={styles.input}
        returnKeyType="done"
        onSubmitEditing={() => void save()}
      />
      {error ? <Text style={styles.error}>{error}</Text> : null}
    </Sheet>
  );
}

export function AddGroupMembersSheet({
  visible,
  conversationId,
  onClose,
  onAdded,
}: {
  visible: boolean;
  conversationId: string;
  onClose: () => void;
  onAdded: () => void;
}) {
  const [query, setQuery] = useState("");
  const [prevVisible, setPrevVisible] = useState(visible);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (visible !== prevVisible) {
    setPrevVisible(visible);
    if (visible) {
      setQuery("");
      setSelectedIds([]);
      setError(null);
      setSaving(false);
    }
  }

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["group-details", conversationId],
    queryFn: () => api.groupDetails(conversationId),
    enabled: visible,
  });

  const rows = useMemo(() => {
    const list = data?.addableStaff ?? [];
    const q = query.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (p) => (p.name ?? "").toLowerCase().includes(q) || p.email.toLowerCase().includes(q),
    );
  }, [data?.addableStaff, query]);

  const toggle = useCallback((id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }, []);

  const add = useCallback(async () => {
    if (selectedIds.length === 0 || saving) return;
    setSaving(true);
    setError(null);
    try {
      await api.addGroupMembers(conversationId, selectedIds);
      onAdded();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't add members");
    } finally {
      setSaving(false);
    }
  }, [selectedIds, saving, conversationId, onAdded, onClose]);

  const canAdd = selectedIds.length > 0 && !saving;

  return (
    <Sheet visible={visible} onClose={onClose}>
      <View style={styles.head}>
        <Pressable onPress={onClose} style={styles.headBtn} accessibilityRole="button">
          <Text style={styles.cancelText}>Cancel</Text>
        </Pressable>
        <Text style={styles.title}>Add people</Text>
        <Pressable
          onPress={() => void add()}
          disabled={!canAdd}
          style={styles.headBtn}
          accessibilityRole="button"
        >
          {saving ? (
            <ActivityIndicator size="small" color={colors.primary} />
          ) : (
            <Text style={[styles.saveText, !canAdd && styles.saveDisabled]}>
              {selectedIds.length > 0 ? `Add (${selectedIds.length})` : "Add"}
            </Text>
          )}
        </Pressable>
      </View>

      <SearchField value={query} onChangeText={setQuery} placeholder="Search staff" bare />
      {error ? <Text style={styles.error}>{error}</Text> : null}

      {isLoading ? (
        <View style={styles.center}>
          <ActivityIndicator color={colors.textSecondary} />
        </View>
      ) : isError ? (
        <View style={styles.center}>
          <Text style={styles.hint}>Could not load staff.</Text>
          <Pressable onPress={() => void refetch()} accessibilityRole="button">
            <Text style={styles.retry}>Try again</Text>
          </Pressable>
        </View>
      ) : (
        <FlatList
          data={rows}
          keyExtractor={(p: GroupChatPerson) => p.id}
          keyboardShouldPersistTaps="handled"
          style={styles.list}
          ListEmptyComponent={
            <Text style={styles.hint}>
              {query.trim() ? "No matching staff." : "Everyone is already in this group."}
            </Text>
          }
          renderItem={({ item }) => {
            const checked = selectedIds.includes(item.id);
            const displayName = item.name ?? item.email;
            return (
              <Pressable
                onPress={() => toggle(item.id)}
                disabled={saving}
                style={({ pressed }) => [styles.row, pressed && styles.pressed]}
                accessibilityRole="checkbox"
                accessibilityState={{ checked }}
              >
                <Avatar uri={item.imageUrl} name={displayName} size={avatarSize.row} />
                <View style={styles.body}>
                  <Text style={styles.name} numberOfLines={1}>
                    {displayName}
                  </Text>
                  {item.name ? (
                    <Text style={styles.email} numberOfLines={1}>
                      {item.email}
                    </Text>
                  ) : null}
                </View>
                <View style={[styles.check, checked && styles.checkSelected]}>
                  {checked ? <Ionicons name="checkmark" size={14} color={colors.white} /> : null}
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
  saveText: { ...type.body, color: colors.primary, fontWeight: "600", textAlign: "right" },
  saveDisabled: { color: colors.textTertiary },
  input: {
    height: 46,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    paddingHorizontal: space.md,
    marginHorizontal: space.sm,
    marginBottom: space.sm,
    color: colors.textPrimary,
    ...type.body,
  },
  list: { maxHeight: 360, marginTop: space.sm },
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
  error: { ...type.footnote, color: colors.danger, paddingHorizontal: space.sm, paddingTop: space.xs },
});
