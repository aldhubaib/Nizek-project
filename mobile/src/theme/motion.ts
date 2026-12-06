import { Easing } from "react-native-reanimated";

/**
 * One curve for sheets and the chat preview.
 * Enter starts fast and settles. Exit is a shorter ease-in.
 * Modal `animationType` is linear, so these screens drive the motion themselves.
 */
export const motionEnter = {
  duration: 280,
  easing: Easing.bezier(0.16, 1, 0.3, 1),
};

export const motionExit = {
  duration: 200,
  easing: Easing.bezier(0.4, 0, 1, 1),
};
