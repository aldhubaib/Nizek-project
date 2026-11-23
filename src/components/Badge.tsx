import { StyleSheet, Text, View } from "react-native";
import { colors } from "@/theme";
import { formatUnreadBadge } from "@/lib/format";

/** The unread pill on a chat row. `dot` is the reminder with no new messages. */
export function UnreadBadge({
  count,
  dot = false,
}: {
  count: number;
  dot?: boolean;
}) {
  if (count <= 0 && !dot) return null;
  return (
    <View style={styles.badge}>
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
  text: { color: colors.primaryText, fontSize: 12, fontWeight: "700" },
});
