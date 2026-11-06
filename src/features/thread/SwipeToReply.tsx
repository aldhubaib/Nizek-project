import { useRef, useState, type ReactNode } from "react";
import { Animated, StyleSheet, View, type GestureResponderEvent } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { colors } from "@/theme";

/** Drag this far to the right to start a reply. */
const TRIGGER = 56;
/** The row never travels further than this, however far the finger goes. */
const MAX_TRAVEL = 84;
/** Movement before the row claims the touch (keeps taps and scrolls intact). */
const CLAIM_DX = 10;

/**
 * WhatsApp's swipe-right-to-reply on a message row, built on RN's responder
 * props and `Animated` (no gesture library). A reply arrow grows in behind
 * the row and a haptic marks the point of no return; letting go there calls
 * `onReply`, letting go earlier just springs back.
 */
export function SwipeToReply({
  enabled,
  onReply,
  children,
}: {
  enabled: boolean;
  onReply: () => void;
  children: ReactNode;
}) {
  const [x] = useState(() => new Animated.Value(0));
  const touch = useRef({ startX: 0, startY: 0, armed: false, active: false });

  const settle = () =>
    Animated.spring(x, { toValue: 0, useNativeDriver: true, speed: 24, bounciness: 4 }).start();

  const onTouchStart = (e: GestureResponderEvent) => {
    touch.current = {
      startX: e.nativeEvent.pageX,
      startY: e.nativeEvent.pageY,
      armed: false,
      active: false,
    };
  };

  // Claim only a clearly horizontal, rightward drag; everything else stays
  // with the list (scroll) or the bubble (tap / long-press).
  const shouldClaim = (e: GestureResponderEvent) => {
    if (!enabled) return false;
    const dx = e.nativeEvent.pageX - touch.current.startX;
    const dy = e.nativeEvent.pageY - touch.current.startY;
    return dx > CLAIM_DX && dx > Math.abs(dy) * 1.5;
  };

  const onGrant = () => {
    touch.current.active = true;
  };

  const onMove = (e: GestureResponderEvent) => {
    if (!touch.current.active) return;
    const raw = e.nativeEvent.pageX - touch.current.startX;
    // Rubber-band past the trigger so the row feels anchored.
    const travel = raw <= TRIGGER ? raw : TRIGGER + (raw - TRIGGER) * 0.35;
    x.setValue(Math.max(0, Math.min(MAX_TRAVEL, travel)));
    if (!touch.current.armed && raw >= TRIGGER) {
      touch.current.armed = true;
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    } else if (touch.current.armed && raw < TRIGGER * 0.7) {
      touch.current.armed = false;
    }
  };

  const onRelease = () => {
    const fire = touch.current.armed;
    touch.current.active = false;
    touch.current.armed = false;
    settle();
    if (fire) onReply();
  };

  const onTerminate = () => {
    touch.current.active = false;
    touch.current.armed = false;
    settle();
  };

  const iconOpacity = x.interpolate({ inputRange: [0, TRIGGER * 0.4, TRIGGER], outputRange: [0, 0.3, 1], extrapolate: "clamp" });
  const iconScale = x.interpolate({ inputRange: [0, TRIGGER], outputRange: [0.5, 1], extrapolate: "clamp" });

  return (
    <View
      onTouchStart={onTouchStart}
      onMoveShouldSetResponder={shouldClaim}
      onResponderTerminationRequest={() => false}
      onResponderGrant={onGrant}
      onResponderMove={onMove}
      onResponderRelease={onRelease}
      onResponderTerminate={onTerminate}
    >
      <Animated.View
        pointerEvents="none"
        style={[styles.arrow, { opacity: iconOpacity, transform: [{ scale: iconScale }] }]}
      >
        <Ionicons name="arrow-undo" size={16} color={colors.textPrimary} />
      </Animated.View>
      <Animated.View style={{ transform: [{ translateX: x }] }}>{children}</Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  arrow: {
    position: "absolute",
    left: 10,
    top: "50%",
    marginTop: -14,
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: "rgba(255,255,255,0.14)",
    alignItems: "center",
    justifyContent: "center",
  },
});
