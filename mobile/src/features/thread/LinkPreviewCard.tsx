import { memo } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Image } from "expo-image";
import { Ionicons } from "@expo/vector-icons";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { openUrl } from "@/lib/panel-links";
import { colors, radius, type } from "@/theme";

/**
 * The panel shows a title / description / picture for the first link in a
 * message (`LinkPreviewCard`). The phone asks the same panel route, which
 * caches the result, so both see the same summary.
 */
export const LinkPreviewCard = memo(function LinkPreviewCard({
  url,
  outgoing,
  width,
  onLongPress,
}: {
  url: string;
  outgoing: boolean;
  width: number;
  onLongPress?: () => void;
}) {
  const q = useQuery({
    queryKey: ["link-preview", url],
    queryFn: ({ signal }) => api.linkPreview(url, signal),
    staleTime: 60 * 60 * 1000,
    gcTime: 24 * 60 * 60 * 1000,
    retry: false,
  });
  const p = q.data;
  if (q.isPending || !p) return null;

  let host = "";
  try {
    host = new URL(url).hostname.replace(/^www\./, "");
  } catch {
    host = url;
  }
  const title = (p.title ?? "").trim();
  const description = (p.description ?? "").trim();
  if (p.unavailable || (!title && !description && !p.image)) {
    // Bare chip, like the panel when metadata couldn't be fetched.
    return (
      <Pressable
        onPress={() => void openUrl(url)}
        onLongPress={onLongPress}
        style={[styles.bare, { backgroundColor: outgoing ? colors.quoteBgOut : colors.quoteBgIn }]}
      >
        <Ionicons name="link-outline" size={14} color={colors.textSecondary} />
        <Text style={styles.host} numberOfLines={1}>
          {host}
        </Text>
      </Pressable>
    );
  }

  return (
    <Pressable
      onPress={() => void openUrl(url)}
      onLongPress={onLongPress}
      accessibilityRole="link"
      accessibilityLabel={title || host}
      style={({ pressed }) => [styles.card, { width, backgroundColor: outgoing ? colors.quoteBgOut : colors.quoteBgIn }, pressed && { opacity: 0.8 }]}
    >
      {p.image ? <Image source={{ uri: p.image }} style={[styles.image, { width }]} contentFit="cover" transition={150} /> : null}
      <View style={styles.text}>
        <Text style={styles.site} numberOfLines={1}>
          {(p.siteName ?? "").trim() || host}
        </Text>
        {title ? (
          <Text style={styles.title} numberOfLines={2}>
            {title}
          </Text>
        ) : null}
        {description ? (
          <Text style={styles.description} numberOfLines={3}>
            {description}
          </Text>
        ) : null}
      </View>
    </Pressable>
  );
});

const styles = StyleSheet.create({
  card: { borderRadius: radius.sm, overflow: "hidden" },
  image: { height: 140, backgroundColor: colors.surfaceElevated },
  text: { paddingHorizontal: 8, paddingVertical: 6, gap: 1 },
  site: { ...type.caption, color: colors.textSecondary, textTransform: "uppercase", letterSpacing: 0.4 },
  title: { ...type.footnote, fontWeight: "600", color: colors.textPrimary },
  description: { ...type.footnote, color: colors.textSecondary },
  bare: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    alignSelf: "flex-start",
    borderRadius: radius.sm,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  host: { ...type.footnote, color: colors.textSecondary },
});
