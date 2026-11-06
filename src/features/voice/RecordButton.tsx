import { useEffect, useRef, useState } from "react";
import { Animated, StyleSheet, Text, View, type GestureResponderEvent } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { colors, radius, space, type } from "@/theme";

/** Slide this far left (points) to throw the recording away. */
const CANCEL_DISTANCE = 110;

function clock(ms: number): string {
  const s = Math.floor(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/**
 * The WhatsApp mic: hold to record, release to send, slide left to cancel.
 * Touch handling is RN core (Animated + the responder props); no gesture library.
 */
export function RecordButton({
  recording,
  onStart,
  onFinish,
  onCancel,
}: {
  recording: boolean;
  onStart: () => Promise<boolean>;
  onFinish: () => void;
  onCancel: () => void;
}) {
  const [scale] = useState(() => new Animated.Value(1));
  // Per-hold bookkeeping, only touched inside the gesture handlers below.
  const holdRef = useRef({ cancelled: false, startX: 0 });

  const rest = () => Animated.spring(scale, { toValue: 1, useNativeDriver: true }).start();

  // Raw responder props (what PanResponder wraps): the bar is the only thing
  // competing for this touch, so the view simply claims it.
  const onGrant = (e: GestureResponderEvent) => {
    holdRef.current = { cancelled: false, startX: e.nativeEvent.pageX };
    Animated.spring(scale, { toValue: 1.9, useNativeDriver: true, speed: 30, bounciness: 6 }).start();
    void onStart().then((ok) => {
      if (!ok) rest();
    });
  };
  const onMove = (e: GestureResponderEvent) => {
    const hold = holdRef.current;
    if (hold.cancelled) return;
    if (e.nativeEvent.pageX - hold.startX < -CANCEL_DISTANCE) {
      hold.cancelled = true;
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
      rest();
      onCancel();
    }
  };
  const onRelease = () => {
    rest();
    if (holdRef.current.cancelled) return;
    // The hold may end before the recorder finished starting; the Composer's
    // `finish` treats "nothing recorded" as a no-op.
    onFinish();
  };

  return (
    <View
      onStartShouldSetResponder={() => true}
      onMoveShouldSetResponder={() => true}
      onResponderTerminationRequest={() => false}
      onResponderGrant={onGrant}
      onResponderMove={onMove}
      onResponderRelease={onRelease}
      onResponderTerminate={onRelease}
      style={styles.hit}
      accessibilityRole="button"
      accessibilityLabel="Hold to record a voice message"
    >
      <Animated.View style={[styles.button, recording && styles.buttonActive, { transform: [{ scale }] }]}>
        <Ionicons name="mic" size={20} color={colors.white} />
      </Animated.View>
    </View>
  );
}

/** Replaces the text box while recording: red dot, timer, "slide to cancel". */
export function RecordingStrip({ elapsedMs }: { elapsedMs: number }) {
  const [blink] = useState(() => new Animated.Value(1));
  const [nudge] = useState(() => new Animated.Value(0));

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(blink, { toValue: 0.15, duration: 500, useNativeDriver: true }),
        Animated.timing(blink, { toValue: 1, duration: 500, useNativeDriver: true }),
      ]),
    );
    const slide = Animated.loop(
      Animated.sequence([
        Animated.timing(nudge, { toValue: -8, duration: 650, useNativeDriver: true }),
        Animated.timing(nudge, { toValue: 0, duration: 650, useNativeDriver: true }),
      ]),
    );
    loop.start();
    slide.start();
    return () => {
      loop.stop();
      slide.stop();
    };
  }, [blink, nudge]);

  return (
    <View style={styles.strip}>
      <Animated.View style={[styles.dot, { opacity: blink }]} />
      <Text style={styles.timer}>{clock(elapsedMs)}</Text>
      <Animated.View style={[styles.cancelHint, { transform: [{ translateX: nudge }] }]}>
        <Ionicons name="chevron-back" size={16} color={colors.textSecondary} />
        <Text style={styles.cancelText}>Slide to cancel</Text>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  hit: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
  button: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.primary,
    alignItems: "center",
    justifyContent: "center",
  },
  buttonActive: { backgroundColor: colors.primaryStrong },
  strip: {
    flex: 1,
    minHeight: 36,
    borderRadius: 18,
    backgroundColor: colors.inputBg,
    paddingHorizontal: 14,
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
  },
  dot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.danger },
  timer: { ...type.body, color: colors.textPrimary, fontVariant: ["tabular-nums"], minWidth: 44 },
  cancelHint: { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 2, borderRadius: radius.pill },
  cancelText: { ...type.subhead, color: colors.textSecondary },
});
