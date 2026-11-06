import { Pressable, ScrollView, StyleSheet, Text } from "react-native";
import { colors, radius, space, type } from "@/theme";

export type InboxFilter = "all" | "unread" | "projects" | "direct" | "clients";

export type ChipDef = { id: InboxFilter; label: string; count?: number };

/** The horizontal "All · Unread · Groups" row under WhatsApp's search bar. */
export function FilterChips({
  chips,
  value,
  onChange,
}: {
  chips: ChipDef[];
  value: InboxFilter;
  onChange: (f: InboxFilter) => void;
}) {
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.row}
      keyboardShouldPersistTaps="handled"
    >
      {chips.map((chip) => {
        const active = chip.id === value;
        return (
          <Pressable
            key={chip.id}
            onPress={() => onChange(chip.id)}
            accessibilityRole="button"
            accessibilityState={{ selected: active }}
            style={({ pressed }) => [styles.chip, active && styles.chipActive, pressed && { opacity: 0.7 }]}
          >
            <Text style={[styles.label, active && styles.labelActive]}>
              {chip.label}
              {chip.count ? ` ${chip.count}` : ""}
            </Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  row: { paddingHorizontal: space.lg, gap: space.sm, paddingVertical: space.sm },
  chip: {
    paddingHorizontal: 14,
    height: 32,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  chipActive: { backgroundColor: "rgba(0, 168, 132, 0.22)" },
  label: { ...type.subhead, color: colors.textSecondary, fontWeight: "500" },
  labelActive: { color: colors.primaryStrong },
});
