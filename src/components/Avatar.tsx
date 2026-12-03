import { StyleSheet, Text, View } from "react-native";
import { Image } from "expo-image";
import { Ionicons } from "@expo/vector-icons";
import { colors } from "@/theme";
import { initialsOf } from "@/lib/format";

type Props = {
  uri?: string | null;
  name: string;
  /** Background for the initials fallback (the server picks one per thread). */
  color?: string;
  size?: number;
  /** Announcements / group rooms get a glyph instead of initials. */
  glyph?: "megaphone" | "people" | "briefcase" | null;
  /** Small mark on a photo, for a room that shares its logo with another. */
  mark?: "people" | null;
};

export function Avatar({ uri, name, color = "#6366f1", size = 52, glyph = null, mark = null }: Props) {
  const style = { width: size, height: size, borderRadius: size / 2 };
  const face = uri ? (
    <Image
      source={{ uri }}
      style={[style, styles.image]}
      contentFit="cover"
      transition={120}
      recyclingKey={uri}
      accessibilityLabel={name}
    />
  ) : (
    <View style={[style, styles.fallback, { backgroundColor: color }]} accessibilityLabel={name}>
      {glyph ? (
        <Ionicons name={glyphIcon(glyph)} size={size * 0.48} color={colors.white} />
      ) : (
        <Text style={[styles.initials, { fontSize: size * 0.4 }]}>{initialsOf(name)}</Text>
      )}
    </View>
  );
  if (!mark) return face;
  const badge = Math.max(16, Math.round(size * 0.38));
  return (
    <View style={{ width: size, height: size }}>
      {face}
      <View
        style={[
          styles.mark,
          { width: badge, height: badge, borderRadius: badge / 2 },
        ]}
      >
        <Ionicons name="people" size={Math.round(badge * 0.55)} color={colors.white} />
      </View>
    </View>
  );
}

function glyphIcon(glyph: NonNullable<Props["glyph"]>): keyof typeof Ionicons.glyphMap {
  switch (glyph) {
    case "megaphone":
      return "megaphone";
    case "people":
      return "people";
    case "briefcase":
      return "briefcase";
  }
}

const styles = StyleSheet.create({
  image: { backgroundColor: colors.surfaceElevated },
  fallback: { alignItems: "center", justifyContent: "center" },
  initials: { color: colors.white, fontWeight: "600" },
  mark: {
    position: "absolute",
    right: -2,
    bottom: -2,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.primary,
    borderWidth: 2,
    borderColor: colors.screen,
  },
});
