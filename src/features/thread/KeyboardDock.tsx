import { type ReactNode } from "react";
import { type StyleProp, type ViewStyle } from "react-native";
import Animated, { Extrapolation, interpolate, useAnimatedStyle, useSharedValue } from "react-native-reanimated";
import { KeyboardController, useKeyboardHandler } from "react-native-keyboard-controller";

type Props = {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  /** Extra lift while the keyboard is down (negative moves the view up). */
  closed: number;
  /** Extra lift while the keyboard is fully up. */
  opened: number;
  pointerEvents?: "box-none" | "none" | "auto";
};

/**
 * Sticks a view to the keyboard by following each frame of the keyboard.
 *
 * `KeyboardStickyView` reads a value that, on iOS, jumps to the destination
 * height at the start of the animation. The capsule then sits at the top
 * while the keyboard eases up underneath it. `onMove` is the live frame.
 */
export function KeyboardDock({ children, style, closed, opened, pointerEvents }: Props) {
  // A dock that mounts while the keyboard is already up never gets a move
  // event, so it would sit under the keyboard until the next open.
  const visible = KeyboardController.isVisible();
  const height = useSharedValue(visible ? KeyboardController.state().height : 0);
  const progress = useSharedValue(visible ? 1 : 0);

  useKeyboardHandler(
    {
      onMove: (e) => {
        "worklet";
        height.value = e.height;
        progress.value = e.progress;
      },
      onInteractive: (e) => {
        "worklet";
        height.value = e.height;
        progress.value = e.progress;
      },
      onEnd: (e) => {
        "worklet";
        height.value = e.height;
        progress.value = e.progress;
      },
    },
    [],
  );

  const motion = useAnimatedStyle(() => {
    const extra = interpolate(progress.value, [0, 1], [closed, opened], Extrapolation.CLAMP);
    return { transform: [{ translateY: -height.value + extra }] };
  }, [closed, opened]);

  return (
    <Animated.View style={[style, motion]} pointerEvents={pointerEvents}>
      {children}
    </Animated.View>
  );
}
