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
};

export function Avatar({ uri, name, color = "#6366f1", size = 52, glyph = null }: Props) {
  const style = { width: size, height: size, borderRadius: size / 2 };
  if (uri) {
    return (
      <Image
        source={{ uri }}
        style={[style, styles.image]}
        contentFit="cover"
        transition={120}
        recyclingKey={uri}
        accessibilityLabel={name}
      />
    );
  }
  return (
    <View style={[style, styles.fallback, { backgroundColor: color }]} accessibilityLabel={name}>
      {glyph ? (
        <Ionicons name={glyphIcon(glyph)} size={size * 0.48} color={colors.white} />
      ) : (
        <Text style={[styles.initials, { fontSize: size * 0.4 }]}>{initialsOf(name)}</Text>
      )}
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
});
