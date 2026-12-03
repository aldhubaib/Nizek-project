import { Pressable, StyleSheet, TextInput, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { GlassView } from "expo-glass-effect";
import { liquidGlass } from "@/components/liquid-glass";
import { colors, radius, space } from "@/theme";

/** Capsule search field. On iOS 26 the capsule is the same system glass as the filter pills. */
export function SearchField({
  value,
  onChangeText,
  placeholder = "Search",
  autoFocus,
  bare,
}: {
  value: string;
  onChangeText: (v: string) => void;
  placeholder?: string;
  autoFocus?: boolean;
  /** Drops the list margins so the field can sit in a navigation row. */
  bare?: boolean;
}) {
  const glass = liquidGlass();
  const field = (
    <>
      <Ionicons name="search" size={17} color={colors.textSecondary} />
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={colors.placeholder}
        style={styles.input}
        autoCorrect={false}
        autoCapitalize="none"
        autoFocus={autoFocus}
        returnKeyType="search"
        clearButtonMode="never"
        keyboardAppearance="dark"
        selectionColor={colors.primary}
        accessibilityLabel={placeholder}
      />
      {value ? (
        <Pressable onPress={() => onChangeText("")} hitSlop={8} accessibilityLabel="Clear search">
          <Ionicons name="close-circle" size={18} color={colors.textSecondary} />
        </Pressable>
      ) : null}
    </>
  );

  if (glass) {
    return (
        <GlassView
          glassEffectStyle="regular"
          colorScheme="dark"
          isInteractive
          style={[styles.wrap, bare && styles.bare]}
        >
        {field}
      </GlassView>
    );
  }

  return <View style={[styles.wrap, styles.solid, bare && styles.bare]}>{field}</View>;
}

const styles = StyleSheet.create({
  wrap: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    height: 44,
    marginHorizontal: space.lg,
    marginBottom: space.md,
    paddingHorizontal: space.md,
    borderRadius: radius.pill,
  },
  solid: { backgroundColor: colors.surface },
  bare: { marginHorizontal: 0, marginBottom: 0, flex: 1 },
  input: { flex: 1, color: colors.textPrimary, fontSize: 17, paddingVertical: 0 },
});
