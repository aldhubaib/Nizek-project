import { Platform, type TextStyle } from "react-native";

export { colors, memberColor } from "./colors";

/** 4-pt grid, same steps WhatsApp's iOS layouts fall on. */
export const space = {
  xxs: 2,
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  xxxl: 32,
} as const;

export const radius = {
  sm: 6,
  md: 10,
  lg: 14,
  bubble: 12,
  pill: 999,
} as const;

export const avatarSize = {
  row: 52, // chat list
  header: 36,
  small: 28,
  large: 96, // settings profile
} as const;

const systemFont = Platform.select({ ios: undefined, android: "sans-serif" });

/** iOS text styles (San Francisco on iOS). Sizes match WhatsApp's screens. */
export const type = {
  largeTitle: { fontSize: 34, fontWeight: "700", letterSpacing: 0.37, fontFamily: systemFont } as TextStyle,
  title: { fontSize: 17, fontWeight: "600", fontFamily: systemFont } as TextStyle,
  rowTitle: { fontSize: 17, fontWeight: "600", fontFamily: systemFont } as TextStyle,
  body: { fontSize: 17, fontWeight: "400", lineHeight: 22, fontFamily: systemFont } as TextStyle,
  bubble: { fontSize: 17, fontWeight: "400", lineHeight: 22, fontFamily: systemFont } as TextStyle,
  subhead: { fontSize: 15, fontWeight: "400", fontFamily: systemFont } as TextStyle,
  footnote: { fontSize: 13, fontWeight: "400", fontFamily: systemFont } as TextStyle,
  caption: { fontSize: 11, fontWeight: "400", fontFamily: systemFont } as TextStyle,
  button: { fontSize: 17, fontWeight: "600", fontFamily: systemFont } as TextStyle,
} as const;

export const hitSlop = { top: 8, bottom: 8, left: 8, right: 8 } as const;
