import { useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Linking,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  type GestureResponderEvent,
  type LayoutChangeEvent,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import type { Attachment } from "@/lib/types";
import { colors, type } from "@/theme";
import { useSwipeBlocker } from "@/features/thread/SwipeToReply";
import { useVoiceActions, useVoiceTrack } from "./playback";
import { VOICE_RATES, useKnownDuration, usePlayed, useVoiceRate } from "./voice-memory";
import { probeDuration } from "./duration-probe";
import { formatVoiceClock, placeholderWaveform, resampleWaveform } from "./waveform";

export function isVoiceAttachment(a: Attachment): boolean {
  return Boolean(a.contentType?.startsWith("audio/")) || /\.(m4a|mp3|ogg|webm|wav|aac)$/i.test(a.name);
}

/** iOS has no WebM/Opus decoder; notes recorded in a desktop browser use it. */
export function unplayableHere(a: Attachment): boolean {
  const webm = a.contentType?.includes("webm") || /\.webm$/i.test(a.name);
  const ogg = a.contentType?.includes("ogg") || /\.ogg$/i.test(a.name);
  return Platform.OS === "ios" && Boolean(webm || ogg);
}

/** Widest a voice note gets inside a bubble. */
export const VOICE_WIDTH = 264;
const PLAY = 40;
const RIGHT_SLOT = 44;
const BAR_W = 3;
const BAR_GAP = 2;
const WAVE_H = 26;
const KNOB = 11;

/**
 * WhatsApp/Telegram voice note: a round play button, the note's waveform (tap
 * or drag to scrub), its length, an unplayed dot, and the speed pill while it
 * is the loaded note. Only the loaded note re-renders as it plays.
 */
export function VoiceMessage({
  file,
  outgoing,
  sentAt,
  width = VOICE_WIDTH,
  onLongPress,
}: {
  file: Attachment;
  outgoing: boolean;
  /** Message time, for the unplayed dot (notes older than this install count as heard). */
  sentAt?: string | null;
  width?: number;
  onLongPress?: () => void;
}) {
  const actions = useVoiceActions();
  const track = useVoiceTrack(file.url);
  const known = useKnownDuration(file.url);
  const played = usePlayed(file.url, sentAt);
  const rate = useVoiceRate();
  const blockSwipe = useSwipeBlocker();
  const blocked = unplayableHere(file);
  const remote = /^https?:/i.test(file.url);
  const durationMs = file.durationMs ?? known ?? (track.duration > 0 ? track.duration * 1000 : null);

  useEffect(() => {
    if (!blocked && remote && file.durationMs == null) probeDuration(file.url);
  }, [blocked, remote, file.durationMs, file.url]);

  const [waveW, setWaveW] = useState(0);
  const count = Math.max(0, Math.floor((waveW + BAR_GAP) / (BAR_W + BAR_GAP)));
  const realWave = file.waveform && file.waveform.length > 0 ? file.waveform : null;
  const bars = useMemo(
    () => resampleWaveform(realWave ?? placeholderWaveform(file.id || file.url), count),
    [realWave, file.id, file.url, count],
  );

  // Scrubbing is local until the finger lifts, then it becomes one seek. A drag
  // that turns vertical first is a scroll, so it lets go without seeking.
  const [scrub, setScrub] = useState<number | null>(null);
  const originRef = useRef(0);
  const dragRef = useRef({ x: 0, y: 0, committed: false, dropped: false });
  const fractionAt = (pageX: number) => (waveW > 0 ? Math.min(1, Math.max(0, (pageX - originRef.current) / waveW)) : 0);

  const durationS = track.duration > 0 ? track.duration : durationMs ? durationMs / 1000 : 0;
  const progress = scrub ?? (track.current && durationS > 0 ? Math.min(1, track.position / durationS) : 0);
  const failed = Boolean(track.error);

  const onPlay = () => {
    if (blocked || !actions) {
      if (remote) void Linking.openURL(file.url).catch(() => {});
      return;
    }
    actions.toggle(file.url, durationMs);
  };

  const cycleRate = () => {
    if (!actions) return;
    const at = VOICE_RATES.indexOf(rate as (typeof VOICE_RATES)[number]);
    actions.setRate(VOICE_RATES[(at + 1) % VOICE_RATES.length]);
    void Haptics.selectionAsync().catch(() => {});
  };

  const scrubProps = blocked
    ? {}
    : {
        onTouchStart: blockSwipe,
        onStartShouldSetResponder: () => true,
        onMoveShouldSetResponder: () => true,
        onResponderTerminationRequest: () => !dragRef.current.committed,
        onResponderGrant: (e: GestureResponderEvent) => {
          const { pageX, pageY, locationX } = e.nativeEvent;
          originRef.current = pageX - locationX;
          dragRef.current = { x: pageX, y: pageY, committed: false, dropped: false };
        },
        onResponderMove: (e: GestureResponderEvent) => {
          const drag = dragRef.current;
          if (drag.dropped) return;
          const dx = Math.abs(e.nativeEvent.pageX - drag.x);
          const dy = Math.abs(e.nativeEvent.pageY - drag.y);
          if (!drag.committed) {
            if (dy > 10 && dy > dx) {
              drag.dropped = true;
              setScrub(null);
              return;
            }
            if (dx < 6) return;
            drag.committed = true;
            void Haptics.selectionAsync().catch(() => {});
          }
          setScrub(fractionAt(e.nativeEvent.pageX));
        },
        onResponderRelease: (e: GestureResponderEvent) => {
          const drag = dragRef.current;
          setScrub(null);
          if (drag.dropped) return;
          actions?.seek(file.url, fractionAt(e.nativeEvent.pageX), durationMs);
        },
        onResponderTerminate: () => setScrub(null),
      };

  const showPosition = track.current && (track.playing || track.position > 0 || scrub != null);
  const clockMs = scrub != null && durationS > 0 ? scrub * durationS * 1000 : showPosition ? track.position * 1000 : durationMs;
  const label = blocked
    ? "Recorded on the web · tap to open"
    : failed
      ? "Couldn't play · tap to retry"
      : clockMs != null
        ? formatVoiceClock(clockMs)
        : "";

  const tint = outgoing ? OUT : IN;
  const icon = blocked ? "open-outline" : failed ? "refresh" : track.playing ? "pause" : "play";

  return (
    <View style={[styles.root, { width: Math.min(width, VOICE_WIDTH) }]}>
      <View style={styles.row}>
        <Pressable
          onPress={onPlay}
          onLongPress={onLongPress}
          delayLongPress={250}
          hitSlop={6}
          style={({ pressed }) => [styles.play, { backgroundColor: tint.playBg }, pressed && styles.pressed]}
          accessibilityRole="button"
          accessibilityLabel={track.playing ? "Pause voice message" : "Play voice message"}
        >
          {track.loading ? (
            <ActivityIndicator size="small" color={tint.playIcon} />
          ) : (
            <Ionicons
              name={icon}
              size={icon === "play" || icon === "pause" ? 20 : 18}
              color={tint.playIcon}
              style={icon === "play" ? styles.playNudge : undefined}
            />
          )}
        </Pressable>

        <View
          style={styles.wave}
          onLayout={(e: LayoutChangeEvent) => {
            const w = Math.round(e.nativeEvent.layout.width);
            setWaveW((prev) => (prev === w ? prev : w));
          }}
          accessibilityRole="adjustable"
          accessibilityLabel="Voice message position"
          {...scrubProps}
        >
          <Bars bars={bars} color={tint.waveRest} />
          <View pointerEvents="none" style={[styles.waveFill, { width: progress * waveW }]}>
            <View style={{ width: waveW }}>
              <Bars bars={bars} color={tint.wavePlayed} />
            </View>
          </View>
          {track.current || scrub != null ? (
            <View
              pointerEvents="none"
              style={[styles.knob, { backgroundColor: tint.wavePlayed, left: progress * waveW - KNOB / 2 }]}
            />
          ) : null}
        </View>

        <View style={styles.right}>
          {track.current && !blocked ? (
            <Pressable
              onPress={cycleRate}
              hitSlop={8}
              style={({ pressed }) => [styles.rate, pressed && styles.pressed]}
              accessibilityRole="button"
              accessibilityLabel={`Playback speed ${rate}×`}
            >
              <Text style={styles.rateText} numberOfLines={1} allowFontScaling={false}>
                {`${rate}×`}
              </Text>
            </Pressable>
          ) : (
            <Ionicons
              name="mic"
              size={18}
              color={outgoing ? colors.bubbleMeta : played ? colors.textSecondary : colors.primaryStrong}
            />
          )}
        </View>
      </View>

      <View style={styles.metaRow}>
        <Text style={[styles.meta, failed && styles.metaError]} numberOfLines={1}>
          {label}
        </Text>
        {!outgoing && !played && !blocked ? <View style={styles.unplayed} /> : null}
      </View>
    </View>
  );
}

function Bars({ bars, color }: { bars: number[]; color: string }) {
  return (
    <View style={styles.bars} pointerEvents="none">
      {bars.map((v, i) => (
        <View key={i} style={[styles.bar, { height: 4 + Math.round(v * (WAVE_H - 6)), backgroundColor: color }]} />
      ))}
    </View>
  );
}

const IN = {
  playBg: colors.primary,
  playIcon: colors.white,
  wavePlayed: colors.primaryStrong,
  waveRest: "rgba(233, 237, 239, 0.3)",
};
const OUT = {
  playBg: colors.textPrimary,
  playIcon: colors.bubbleOut,
  wavePlayed: colors.white,
  waveRest: "rgba(233, 237, 239, 0.35)",
};

const styles = StyleSheet.create({
  root: { paddingTop: 4, paddingBottom: 2 },
  row: { flexDirection: "row", alignItems: "center", gap: 10 },
  play: { width: PLAY, height: PLAY, borderRadius: PLAY / 2, alignItems: "center", justifyContent: "center" },
  playNudge: { marginLeft: 3 },
  pressed: { opacity: 0.7 },
  wave: { flex: 1, height: WAVE_H + 12, justifyContent: "center" },
  waveFill: { position: "absolute", left: 0, top: 0, bottom: 0, overflow: "hidden", justifyContent: "center" },
  bars: { height: WAVE_H, flexDirection: "row", alignItems: "center", gap: BAR_GAP },
  bar: { width: BAR_W, borderRadius: BAR_W / 2 },
  knob: { position: "absolute", width: KNOB, height: KNOB, borderRadius: KNOB / 2, top: (WAVE_H + 12 - KNOB) / 2 },
  right: { width: RIGHT_SLOT, alignItems: "center", justifyContent: "center" },
  rate: {
    width: RIGHT_SLOT,
    height: 24,
    paddingHorizontal: 4,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255, 255, 255, 0.18)",
  },
  rateText: {
    ...type.caption,
    fontSize: 12,
    lineHeight: 14,
    fontWeight: "700",
    color: colors.textPrimary,
    fontVariant: ["tabular-nums"],
  },
  metaRow: { flexDirection: "row", alignItems: "center", gap: 5, marginLeft: PLAY + 10, minHeight: 15 },
  meta: { ...type.caption, fontSize: 12, color: colors.bubbleMeta, fontVariant: ["tabular-nums"] },
  metaError: { color: colors.danger },
  unplayed: { width: 6, height: 6, borderRadius: 3, backgroundColor: colors.primaryStrong },
});
