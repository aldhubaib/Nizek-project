import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from "react";
import { Animated, StyleSheet, View, type GestureResponderEvent } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { colors } from "@/theme";

const NOOP = () => {};
const SwipeBlockContext = createContext<() => void>(NOOP);

/**
 * Call inside a horizontally scrollable descendant (e.g. multi-attachment strip)
 * on touch-start / scroll-begin so its drag does not also swipe the message row.
 */
export function useSwipeBlocker(): () => void {
  return useContext(SwipeBlockContext);
}

/** Drag this far to the right to start a reply. */
const TRIGGER = 56;
/** The row never travels further than this, however far the finger goes. */
const MAX_TRAVEL = 84;
/** Movement before the row claims the touch (keeps taps and scrolls intact). */
const CLAIM_DX = 10;
/** Keep the left screen edge free so iOS native swipe-back pops the chat. */
const LEFT_EDGE_GUARD = 24;

/**
 * WhatsApp's swipe-right-to-reply (and optional swipe-left for Message Info on
 * own messages), built on RN's responder props and `Animated`.
 */
export function SwipeToReply({
  enabled,
  onReply,
  onSwipeLeft,
  children,
}: {
  enabled: boolean;
  onReply: () => void;
  onSwipeLeft?: () => void;
  children: ReactNode;
}) {
  const [x] = useState(() => new Animated.Value(0));
  const touch = useRef({
    startX: 0,
    startY: 0,
    armed: false,
    active: false,
    blocked: false,
    dir: null as "right" | "left" | null,
  });

  const settle = useCallback(
    () => Animated.spring(x, { toValue: 0, useNativeDriver: true, speed: 24, bounciness: 4 }).start(),
    [x],
  );

  const blockSwipe = useCallback(() => {
    touch.current.blocked = true;
    if (touch.current.active) {
      touch.current.active = false;
      touch.current.armed = false;
      touch.current.dir = null;
      settle();
    }
  }, [settle]);

  // Capture phase runs top-down before child `onTouchStart`, so a scrollable
  // child can mark `blocked = true` synchronously for this touch gesture.
  const onTouchStartCapture = (e: GestureResponderEvent) => {
    touch.current = {
      startX: e.nativeEvent.pageX,
      startY: e.nativeEvent.pageY,
      armed: false,
      active: false,
      blocked: false,
      dir: null,
    };
  };

  // Claim only a clearly horizontal drag; everything else stays with the list
  // (scroll) or the bubble (tap / long-press).
  const shouldClaim = (e: GestureResponderEvent) => {
    if (touch.current.blocked) return false;
    const dx = e.nativeEvent.pageX - touch.current.startX;
    const dy = e.nativeEvent.pageY - touch.current.startY;
    if (enabled && touch.current.startX >= LEFT_EDGE_GUARD && dx > CLAIM_DX && dx > Math.abs(dy) * 1.5) {
      touch.current.dir = "right";
      return true;
    }
    if (onSwipeLeft && dx < -CLAIM_DX && -dx > Math.abs(dy) * 1.5) {
      touch.current.dir = "left";
      return true;
    }
    return false;
  };

  const onGrant = () => {
    touch.current.active = true;
  };

  const onMove = (e: GestureResponderEvent) => {
    if (!touch.current.active || !touch.current.dir) return;
    const raw = e.nativeEvent.pageX - touch.current.startX;
    if (touch.current.dir === "right") {
      // Rubber-band past the trigger so the row feels anchored.
      const travel = raw <= TRIGGER ? raw : TRIGGER + (raw - TRIGGER) * 0.35;
      x.setValue(Math.max(0, Math.min(MAX_TRAVEL, travel)));
      if (!touch.current.armed && raw >= TRIGGER) {
        touch.current.armed = true;
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
      } else if (touch.current.armed && raw < TRIGGER * 0.7) {
        touch.current.armed = false;
      }
      return;
    }
    const dist = Math.max(0, -raw);
    const travel = dist <= TRIGGER ? dist : TRIGGER + (dist - TRIGGER) * 0.35;
    x.setValue(-Math.min(MAX_TRAVEL, travel));
    if (!touch.current.armed && dist >= TRIGGER) {
      touch.current.armed = true;
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    } else if (touch.current.armed && dist < TRIGGER * 0.7) {
      touch.current.armed = false;
    }
  };

  const onRelease = () => {
    const fire = touch.current.armed;
    const dir = touch.current.dir;
    touch.current.active = false;
    touch.current.armed = false;
    touch.current.dir = null;
    settle();
    if (!fire) return;
    if (dir === "right") onReply();
    else if (dir === "left") onSwipeLeft?.();
  };

  const onTerminate = () => {
    touch.current.active = false;
    touch.current.armed = false;
    touch.current.dir = null;
    settle();
  };

  const iconOpacity = x.interpolate({ inputRange: [0, TRIGGER * 0.4, TRIGGER], outputRange: [0, 0.3, 1], extrapolate: "clamp" });
  const iconScale = x.interpolate({ inputRange: [0, TRIGGER], outputRange: [0.5, 1], extrapolate: "clamp" });
  const infoOpacity = x.interpolate({ inputRange: [-TRIGGER, -TRIGGER * 0.4, 0], outputRange: [1, 0.3, 0], extrapolate: "clamp" });
  const infoScale = x.interpolate({ inputRange: [-TRIGGER, 0], outputRange: [1, 0.5], extrapolate: "clamp" });

  return (
    <View
      onTouchStartCapture={onTouchStartCapture}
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
      {onSwipeLeft ? (
        <Animated.View
          pointerEvents="none"
          style={[styles.info, { opacity: infoOpacity, transform: [{ scale: infoScale }] }]}
        >
          <Ionicons name="information-circle-outline" size={17} color={colors.textPrimary} />
        </Animated.View>
      ) : null}
      <Animated.View style={{ transform: [{ translateX: x }] }}>
        <SwipeBlockContext.Provider value={blockSwipe}>{children}</SwipeBlockContext.Provider>
      </Animated.View>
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
  info: {
    position: "absolute",
    right: 10,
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
