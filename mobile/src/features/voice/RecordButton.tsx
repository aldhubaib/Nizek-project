import { useEffect, useState, useSyncExternalStore } from "react";
import { Animated, Pressable, StyleSheet, Text, View, type LayoutChangeEvent } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { colors, hitSlop, type } from "@/theme";
import type { LiveFeed, RecorderPhase } from "./useVoiceRecorder";
import { formatVoiceClock } from "./waveform";

const BAR_W = 3;
const BAR_GAP = 2;
const BAR_MAX = 22;

/** The mic in the composer. One tap starts recording; the composer turns into the recording bar. */
export function MicButton({ onPress }: { onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      hitSlop={hitSlop}
      style={({ pressed }) => [styles.mic, pressed && styles.pressed]}
      accessibilityRole="button"
      accessibilityLabel="Record a voice message"
    >
      <Ionicons name="mic-outline" size={26} color={colors.textPrimary} />
    </Pressable>
  );
}

/**
 * Replaces the text box while recording: a blinking dot and the timer, the
 * live level bars scrolling in from the right, and pause / resume.
 */
export function RecordingStrip({
  live,
  phase,
  onPause,
  onResume,
}: {
  live: LiveFeed;
  phase: RecorderPhase;
  onPause: () => void;
  onResume: () => void;
}) {
  const paused = phase === "paused";
  return (
    <View style={styles.strip}>
      <RecDot paused={paused} />
      <LiveTimer live={live} />
      <LiveBars live={live} dim={paused} />
      <Pressable
        onPress={paused ? onResume : onPause}
        disabled={phase === "starting"}
        hitSlop={hitSlop}
        style={({ pressed }) => [styles.pauseBtn, pressed && styles.pressed]}
        accessibilityRole="button"
        accessibilityLabel={paused ? "Resume recording" : "Pause recording"}
      >
        <Ionicons name={paused ? "mic" : "pause"} size={paused ? 20 : 18} color={paused ? colors.danger : colors.textPrimary} />
      </Pressable>
    </View>
  );
}

function RecDot({ paused }: { paused: boolean }) {
  const [blink] = useState(() => new Animated.Value(1));
  useEffect(() => {
    if (paused) {
      blink.setValue(1);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(blink, { toValue: 0.15, duration: 500, useNativeDriver: true }),
        Animated.timing(blink, { toValue: 1, duration: 500, useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [blink, paused]);
  return <Animated.View style={[styles.dot, paused && styles.dotPaused, { opacity: blink }]} />;
}

function useLive(live: LiveFeed) {
  return useSyncExternalStore(live.subscribe, live.get, live.get);
}

function LiveTimer({ live }: { live: LiveFeed }) {
  const { elapsedMs } = useLive(live);
  return <Text style={styles.timer}>{formatVoiceClock(Math.floor(elapsedMs / 1000) * 1000)}</Text>;
}

function LiveBars({ live, dim }: { live: LiveFeed; dim: boolean }) {
  const { levels } = useLive(live);
  const [count, setCount] = useState(0);
  const onLayout = (e: LayoutChangeEvent) => {
    const n = Math.max(0, Math.floor((e.nativeEvent.layout.width + BAR_GAP) / (BAR_W + BAR_GAP)));
    setCount((prev) => (prev === n ? prev : n));
  };
  const shown = levels.slice(-count);
  const pad = Math.max(0, count - shown.length);
  return (
    <View style={[styles.bars, dim && styles.barsDim]} onLayout={onLayout} accessible={false}>
      {Array.from({ length: count }, (_, i) => {
        const level = i < pad ? 0 : shown[i - pad];
        return <View key={i} style={[styles.bar, { height: 3 + Math.round(level * (BAR_MAX - 3)) }]} />;
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  mic: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
  pressed: { opacity: 0.6 },
  strip: {
    flex: 1,
    minHeight: 32,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  dot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.danger },
  dotPaused: { backgroundColor: colors.textSecondary },
  timer: { ...type.subhead, color: colors.textPrimary, fontVariant: ["tabular-nums"], minWidth: 38 },
  bars: { flex: 1, height: BAR_MAX, flexDirection: "row", alignItems: "center", gap: BAR_GAP, overflow: "hidden" },
  barsDim: { opacity: 0.4 },
  bar: { width: BAR_W, borderRadius: BAR_W / 2, backgroundColor: colors.textPrimary },
  pauseBtn: { width: 32, height: 32, alignItems: "center", justifyContent: "center" },
});
