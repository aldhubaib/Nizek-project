import { useCallback, useEffect, useRef, useState } from "react";
import { runOnJS, useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { motionEnter, motionExit } from "@/theme/motion";

/** How far a sheet travels. Taller than the new-message and photo sheets. */
const TRAVEL = 720;

/**
 * Keeps a modal mounted through the exit timing, then drops it.
 * `onExited` runs once the sheet is offscreen.
 */
export function useSheetMotion(visible: boolean, onExited?: () => void) {
  const [mounted, setMounted] = useState(visible);
  const progress = useSharedValue(0);
  const onExitedRef = useRef(onExited);
  const opened = useRef(false);

  useEffect(() => {
    onExitedRef.current = onExited;
  });

  if (visible && !mounted) setMounted(true);

  const generation = useRef(0);

  const finishIfCurrent = useCallback((token: number) => {
    if (token !== generation.current) return;
    setMounted(false);
    onExitedRef.current?.();
  }, []);

  useEffect(() => {
    const token = ++generation.current;
    if (visible) {
      opened.current = true;
      progress.value = withTiming(1, motionEnter);
      return;
    }
    if (!opened.current) return;
    progress.value = withTiming(0, motionExit, (done) => {
      if (done) runOnJS(finishIfCurrent)(token);
    });
  }, [visible, progress, finishIfCurrent]);

  const backdropStyle = useAnimatedStyle(() => ({ opacity: progress.value }));
  const sheetStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: (1 - progress.value) * TRAVEL }],
  }));

  return { mounted, backdropStyle, sheetStyle };
}
