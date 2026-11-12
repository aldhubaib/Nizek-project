import { StyleSheet, Text, View } from "react-native";
import { colors } from "@/theme";
import { formatUnreadBadge } from "@/lib/format";

/** The unread pill on a chat row. `dot` is the reminder with no new messages. */
export function UnreadBadge({
  count,
  dot = false,
  muted = false,
}: {
  count: number;
  dot?: boolean;
  muted?: boolean;
}) {
  if (count <= 0 && !dot) return null;
  return (
    <View style={[styles.badge, muted && styles.muted]}>
      {count > 0 ? <Text style={styles.text}>{formatUnreadBadge(count)}</Text> : null}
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
