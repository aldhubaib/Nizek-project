import { StyleSheet, Text, View } from "react-native";
import { colors } from "@/theme";
import { formatUnreadBadge } from "@/lib/format";

/** The green unread pill from WhatsApp's chat list. */
export function UnreadBadge({ count, muted = false }: { count: number; muted?: boolean }) {
  if (count <= 0) return null;
  return (
    <View style={[styles.badge, muted && styles.muted]}>
      <Text style={styles.text}>{formatUnreadBadge(count)}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    minWidth: 20,
    height: 20,
    paddingHorizontal: 6,
    borderRadius: 10,
    backgroundColor: colors.primary,
    alignItems: "center",
    justifyContent: "center",
  },
  muted: { backgroundColor: colors.textSecondary },
  text: { color: colors.primaryText, fontSize: 12, fontWeight: "700" },
});
