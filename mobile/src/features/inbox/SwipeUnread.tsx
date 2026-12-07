import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Animated, Pressable, StyleSheet, Text, View, type GestureResponderEvent } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import * as Haptics from "expo-haptics";
import { colors, space, type } from "@/theme";

const ACTION = 88;
const CLAIM_DX = 10;

/**
 * Swipe a chat row to the right to reveal Unread or Read. Letting go past
 * halfway leaves it open; the button itself performs the action.
 */
export function SwipeUnread({
  open,
  label,
  onOpenChange,
  onAction,
  children,
}: {
  open: boolean;
  label: string;
  onOpenChange: (open: boolean) => void;
  onAction: () => void;
  children: ReactNode;
}) {
  const [x] = useState(() => new Animated.Value(0));
  const touch = useRef({ startX: 0, startY: 0, base: 0, active: false });
  const armed = useRef(false);

  const settle = useCallback(
    (next: boolean) => {
      Animated.spring(x, {
        toValue: next ? ACTION : 0,
        useNativeDriver: true,
        speed: 24,
        bounciness: 4,
      }).start();
    },
    [x],
  );

  useEffect(() => {
    if (touch.current.active) return;
    settle(open);
  }, [open, settle]);

  const onTouchStart = (e: GestureResponderEvent) => {
    touch.current = {
      startX: e.nativeEvent.pageX,
      startY: e.nativeEvent.pageY,
      base: open ? ACTION : 0,
      active: false,
    };
  };

  const shouldClaim = (e: GestureResponderEvent) => {
    const dx = e.nativeEvent.pageX - touch.current.startX;
    const dy = e.nativeEvent.pageY - touch.current.startY;
    return Math.abs(dx) > CLAIM_DX && Math.abs(dx) > Math.abs(dy) * 1.5;
  };

  const onGrant = () => {
    touch.current.active = true;
    armed.current = open;
  };

  const onMove = (e: GestureResponderEvent) => {
    if (!touch.current.active) return;
    const dx = e.nativeEvent.pageX - touch.current.startX;
    const next = Math.max(0, Math.min(ACTION, touch.current.base + dx));
    x.setValue(next);
    const nowOpen = next > ACTION * 0.55;
    if (nowOpen !== armed.current) {
      armed.current = nowOpen;
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    }
  };

  const onRelease = () => {
    touch.current.active = false;
    const next = armed.current;
    settle(next);
    onOpenChange(next);
  };

  const onTerminate = () => {
    touch.current.active = false;
    settle(open);
  };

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
      <Pressable
        onPress={() => {
          settle(false);
          onOpenChange(false);
          onAction();
        }}
        accessibilityRole="button"
        accessibilityLabel={label}
        style={styles.action}
      >
        <Ionicons name="chatbubble" size={20} color={colors.textOnPrimary} />
        <Text style={styles.actionText}>{label}</Text>
      </Pressable>
      <Animated.View style={{ transform: [{ translateX: x }] }}>{children}</Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  action: {
    position: "absolute",
    left: 0,
    top: 0,
    bottom: 0,
    width: ACTION,
    backgroundColor: colors.primary,
    alignItems: "center",
    justifyContent: "center",
    gap: space.xxs,
  },
  actionText: { ...type.caption, color: colors.textOnPrimary, fontWeight: "600" },
});
