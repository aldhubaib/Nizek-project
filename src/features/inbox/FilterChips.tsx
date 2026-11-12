import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { GlassView } from "expo-glass-effect";
import { liquidGlass } from "@/components/liquid-glass";
import { colors, radius, space, type } from "@/theme";

export type InboxFilter = "all" | "projects" | "direct" | "clients";

export type ChipDef = { id: InboxFilter; label: string; count?: number };

const CHIP_HEIGHT = 32;
/** Selected pill. A light blue wash over the glass, same hue as the active tab. */
const ACTIVE_TINT = "rgba(10, 132, 255, 0.38)";

/** The horizontal chip row under the search bar. A count is unread chats in that list. */
export function FilterChips({
  chips,
  value,
  onChange,
}: {
  chips: ChipDef[];
  value: InboxFilter;
  onChange: (f: InboxFilter) => void;
}) {
  const glass = liquidGlass();

  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      style={styles.scroller}
      contentContainerStyle={styles.row}
      keyboardShouldPersistTaps="handled"
      // The list clears the floating tab bar by adjusting its inset. A nested
      // horizontal scroller inherits that inset and shifts these pills out of
      // the row, so this one keeps its own content where it is laid out.
      contentInsetAdjustmentBehavior="never"
    >
      {chips.map((chip) => {
          const active = chip.id === value;
          const label = (
            <View style={styles.labelRow}>
              <Text style={[styles.label, active && styles.labelActive]}>{chip.label}</Text>
              {chip.count ? (
                <Text style={[styles.count, active && styles.labelActive]}>{chip.count}</Text>
              ) : null}
            </View>
          );
          return (
            <Pressable
              key={chip.id}
              onPress={() => onChange(chip.id)}
              accessibilityRole="button"
              accessibilityLabel={chip.count ? `${chip.label}, ${chip.count} unread` : chip.label}
              accessibilityState={{ selected: active }}
              style={({ pressed }) => [pressed && !glass && styles.pressed]}
            >
              {glass ? (
                <GlassView
                  glassEffectStyle="regular"
                  colorScheme="dark"
                  isInteractive
                  tintColor={active ? ACTIVE_TINT : undefined}
                  style={styles.chip}
                >
                  {label}
                </GlassView>
              ) : (
                <View style={[styles.chip, styles.chipSolid, active && styles.chipActive]}>{label}</View>
              )}
            </Pressable>
          );
        })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroller: { height: CHIP_HEIGHT + space.md },
  row: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: space.sm,
    paddingHorizontal: space.lg,
    paddingTop: space.xs,
    paddingBottom: space.md,
  },
  chip: {
    paddingHorizontal: 14,
    height: CHIP_HEIGHT,
    borderRadius: radius.pill,
    alignItems: "center",
    justifyContent: "center",
  },
  chipSolid: { backgroundColor: colors.surface },
  chipActive: { backgroundColor: "rgba(10, 132, 255, 0.22)" },
  pressed: { opacity: 0.7 },
  labelRow: { flexDirection: "row", alignItems: "center", gap: space.xs },
  label: { ...type.subhead, color: colors.textSecondary, fontWeight: "500" },
  labelActive: { color: colors.primaryStrong },
  count: { ...type.subhead, color: colors.textPrimary, fontWeight: "600" },
});
