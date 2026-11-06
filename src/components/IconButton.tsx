import { Pressable, StyleSheet, type StyleProp, type ViewStyle } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { colors, hitSlop } from "@/theme";

type Props = {
  name: keyof typeof Ionicons.glyphMap;
  onPress?: () => void;
  onLongPress?: () => void;
  size?: number;
  color?: string;
  disabled?: boolean;
  label: string;
  style?: StyleProp<ViewStyle>;
  /** Filled round button (the green send button). */
  filled?: boolean;
};

export function IconButton({
  name,
  onPress,
  onLongPress,
  size = 24,
  color = colors.primary,
  disabled,
  label,
  style,
  filled,
}: Props) {
  return (
    <Pressable
      onPress={onPress}
      onLongPress={onLongPress}
      disabled={disabled}
      hitSlop={hitSlop}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [
        styles.base,
        filled && [styles.filled, { width: size + 14, height: size + 14, borderRadius: (size + 14) / 2 }],
        pressed && styles.pressed,
        disabled && styles.disabled,
        style,
      ]}
    >
      <Ionicons name={name} size={size} color={filled ? colors.white : color} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: { alignItems: "center", justifyContent: "center" },
  filled: { backgroundColor: colors.primary },
  pressed: { opacity: 0.6 },
  disabled: { opacity: 0.35 },
});
