import { StyleSheet, Text, View } from "react-native";
import { colors, radius, type } from "@/theme";

/** Sits beside a project name when that row is the client room, not the team chat. */
export function ClientChip() {
  return (
    <View style={styles.chip} accessible={false}>
      <Text style={styles.label}>Client</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  chip: {
    height: 18,
    paddingHorizontal: 6,
    borderRadius: radius.pill,
    backgroundColor: "rgba(10, 132, 255, 0.18)",
    alignItems: "center",
    justifyContent: "center",
  },
  label: { ...type.caption, color: colors.primaryStrong, fontWeight: "600" },
});
