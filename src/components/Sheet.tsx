import { type ReactNode } from "react";
import { Modal, Pressable, StyleSheet, Text, View } from "react-native";
import Animated from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { useSheetMotion } from "@/components/sheet-motion";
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
  const { mounted, backdropStyle, sheetStyle } = useSheetMotion(visible);
  return (
    <Modal visible={mounted} transparent animationType="none" onRequestClose={onClose} statusBarTranslucent>
      <View style={styles.fill}>
        <Animated.View style={[StyleSheet.absoluteFill, styles.backdrop, backdropStyle]}>
          <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close" />
        </Animated.View>
        <Animated.View style={[styles.sheet, sheetStyle, { paddingBottom: Math.max(insets.bottom, space.lg) }]}>
          <View style={styles.grabber} />
          {children}
        </Animated.View>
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
  fill: { flex: 1, justifyContent: "flex-end" },
  backdrop: { backgroundColor: colors.overlay },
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
