import { type ReactNode } from "react";
import { Modal, Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { colors, radius, space, type } from "@/theme";

/**
 * iOS-style bottom sheet used for message actions and the attach menu.
 * Plain Modal so it works everywhere without native dependencies.
 */
export function Sheet({
  visible,
  onClose,
  children,
}: {
  visible: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="Close" />
      <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, space.lg) }]}>
        <View style={styles.grabber} />
        {children}
      </View>
    </Modal>
  );
}

export function SheetItem({
  icon,
  label,
  onPress,
  destructive,
  trailing,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  onPress: () => void;
  destructive?: boolean;
  trailing?: ReactNode;
}) {
  const tint = destructive ? colors.danger : colors.textPrimary;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={({ pressed }) => [styles.item, pressed && styles.itemPressed]}
    >
      <Ionicons name={icon} size={22} color={tint} style={styles.itemIcon} />
      <Text style={[styles.itemLabel, { color: tint }]}>{label}</Text>
      {trailing}
    </Pressable>
  );
}

export function SheetSeparator() {
  return <View style={styles.separator} />;
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: colors.overlay },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    paddingTop: space.sm,
    paddingHorizontal: space.sm,
  },
  grabber: {
    alignSelf: "center",
    width: 36,
    height: 5,
    borderRadius: 3,
    backgroundColor: colors.surfaceElevated,
    marginBottom: space.sm,
  },
  item: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 14,
    paddingHorizontal: space.md,
    borderRadius: radius.md,
  },
  itemPressed: { backgroundColor: colors.surfaceElevated },
  itemIcon: { width: 32 },
  itemLabel: { ...type.body, flex: 1 },
  separator: { height: StyleSheet.hairlineWidth, backgroundColor: colors.separator, marginVertical: space.xs },
});
