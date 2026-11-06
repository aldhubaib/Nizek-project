import { StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { colors } from "@/theme";
import type { ReceiptState } from "@/lib/read-receipts";

/**
 * WhatsApp-style delivery marks on own bubbles:
 * clock = still sending · one grey tick = sent · two grey = seen by some ·
 * two blue = seen by everyone.
 */
export function Ticks({ state, size = 15 }: { state: ReceiptState | "pending" | "failed"; size?: number }) {
  if (state === "pending") {
    return <Ionicons name="time-outline" size={size - 2} color={colors.bubbleMeta} />;
  }
  if (state === "failed") {
    return <Ionicons name="alert-circle" size={size} color={colors.danger} />;
  }
  if (state === "sent") {
    return <Ionicons name="checkmark" size={size} color={colors.bubbleMeta} />;
  }
  const tint = state === "all" ? colors.tickRead : colors.bubbleMeta;
  return (
    <View style={[styles.double, { width: size + 5, height: size }]}>
      <Ionicons name="checkmark" size={size} color={tint} style={styles.first} />
      <Ionicons name="checkmark" size={size} color={tint} style={[styles.second, { left: 5 }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  double: { position: "relative" },
  first: { position: "absolute", left: 0, top: 0 },
  second: { position: "absolute", top: 0 },
});
