import { useState } from "react";
import { Linking, Platform, Pressable, StyleSheet, Text, View, type LayoutChangeEvent } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import type { Attachment } from "@/lib/types";
import { colors, radius, space, type } from "@/theme";
import { useVoicePlayback } from "./playback";

export function isVoiceAttachment(a: Attachment): boolean {
  return Boolean(a.contentType?.startsWith("audio/")) || /\.(m4a|mp3|ogg|webm|wav|aac)$/i.test(a.name);
}

/** iOS has no WebM/Opus decoder; notes recorded in a desktop browser use it. */
function unplayableHere(a: Attachment): boolean {
  const webm = a.contentType?.includes("webm") || /\.webm$/i.test(a.name);
  const ogg = a.contentType?.includes("ogg") || /\.ogg$/i.test(a.name);
  return Platform.OS === "ios" && Boolean(webm || ogg);
}

function clock(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/**
 * WhatsApp-style voice pill: play/pause, a progress bar you can tap to seek,
 * and the remaining time. Progress only renders for the note that is loaded.
 */
export function VoiceMessage({ file, outgoing }: { file: Attachment; outgoing: boolean }) {
  const playback = useVoicePlayback();
  const [barWidth, setBarWidth] = useState(0);
  const mine = playback?.currentUri === file.url;
  const playing = Boolean(mine && playback?.playing);
  const duration = mine ? playback?.duration ?? 0 : 0;
  const position = mine ? playback?.position ?? 0 : 0;
  const progress = duration > 0 ? Math.min(1, position / duration) : 0;
  const blocked = unplayableHere(file);
  const failed = Boolean(mine && playback?.error);

  const onPress = () => {
    if (blocked || !playback) {
      if (file.url.startsWith("http")) void Linking.openURL(file.url).catch(() => {});
      return;
    }
    playback.toggle(file.url);
  };

  const onSeek = (x: number) => {
    if (!playback || barWidth <= 0 || blocked) return;
    if (!mine || duration <= 0) {
      playback.toggle(file.url);
      return;
    }
    playback.seek(file.url, (x / barWidth) * duration);
  };

  const label = blocked
    ? "Recorded on the web — tap to open"
    : failed
      ? "Couldn't play this voice message"
      : mine && duration > 0
        ? clock(playing || position > 0 ? Math.max(0, duration - position) : duration)
        : "Voice message";

  return (
    <View
      style={[styles.pill, { backgroundColor: outgoing ? colors.quoteBgOut : colors.quoteBgIn }]}
      accessibilityRole="button"
      accessibilityLabel={playing ? "Pause voice message" : "Play voice message"}
    >
      <Pressable onPress={onPress} hitSlop={8} style={styles.playBtn}>
        <Ionicons
          name={blocked ? "open-outline" : playing ? "pause" : "play"}
          size={22}
          color={colors.textPrimary}
          style={!playing && !blocked ? { marginLeft: 2 } : undefined}
        />
      </Pressable>
      <View style={{ flex: 1 }}>
        <Pressable
          onLayout={(e: LayoutChangeEvent) => setBarWidth(e.nativeEvent.layout.width)}
          onPress={(e) => onSeek(e.nativeEvent.locationX)}
          hitSlop={{ top: 12, bottom: 12 }}
          style={styles.track}
          accessibilityLabel="Seek"
        >
          <View style={styles.trackLine} />
          <View style={[styles.trackFill, { width: `${progress * 100}%` }]} />
          <View style={[styles.knob, { left: `${progress * 100}%` }]} />
        </Pressable>
        <Text style={[styles.meta, failed && { color: colors.danger }]} numberOfLines={1}>
          {label}
        </Text>
      </View>
      <Ionicons name="mic" size={18} color={outgoing ? colors.tickRead : colors.primary} />
    </View>
  );
}

const styles = StyleSheet.create({
  pill: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    paddingVertical: space.sm,
    paddingLeft: 6,
    paddingRight: space.sm,
    borderRadius: radius.md,
    minWidth: 230,
  },
  playBtn: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
  track: { height: 20, justifyContent: "center" },
  trackLine: { height: 3, borderRadius: 2, backgroundColor: "rgba(255,255,255,0.25)" },
  trackFill: { position: "absolute", left: 0, height: 3, borderRadius: 2, backgroundColor: colors.textPrimary },
  knob: {
    position: "absolute",
    width: 12,
    height: 12,
    borderRadius: 6,
    marginLeft: -6,
    backgroundColor: colors.primary,
  },
  meta: { ...type.caption, color: colors.textSecondary, marginTop: 2 },
});
