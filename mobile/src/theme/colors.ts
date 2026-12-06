/**
 * Dark-only. The layout follows WhatsApp for iOS, and the brand ramp is blue:
 * deep bubbles, iOS blue for controls, a lighter blue for unread and emphasis.
 * Names describe where a colour is used, not what it looks like.
 */
export const colors = {
  // Screens and surfaces
  screen: "#000000", // chat list, settings, modals (iOS system black)
  surface: "#1C1C1E", // grouped cells, search field, sheets
  surfaceElevated: "#2C2C2E", // pressed rows, chips, secondary buttons
  separator: "rgba(84, 84, 88, 0.6)", // iOS dark hairline
  headerBg: "#000000", // nav bar on the chat screen — same black as the chat list
  tabBarBg: "#161616",

  // Conversation. Same iOS system greys as the chat list. Outgoing bubbles are
  // the deep end of the blue ramp, dark enough for light text.
  chatWallpaper: "#000000",
  bubbleIn: "#2C2C2E",
  bubbleOut: "#0C3D73",
  bubbleInPressed: "#3A3A3C",
  bubbleOutPressed: "#14508F",
  bubbleMeta: "rgba(233, 237, 239, 0.62)", // time + ticks inside bubbles
  dateChipBg: "#1C1C1E",
  dateChipText: "#8696A0",
  unreadChipBg: "#1C1C1E",
  quoteBgIn: "rgba(0, 0, 0, 0.22)",
  quoteBgOut: "rgba(0, 0, 0, 0.2)",
  composerBg: "#161616", // same bar colour as the tab bar on the chat list
  inputBg: "#2C2C2E",
  reactionChipBg: "#2C2C2E",
  reactionChipBorder: "#3A3A3C",
  systemCardBg: "#1C1C1E",

  // Brand / interaction. primary is the control blue. primaryStrong is the
  // lighter step for small text on black and for the loudest fills.
  primary: "#0A84FF",
  primaryStrong: "#64B4FF",
  primaryText: "#061018", // text on primary fills
  link: "#53BDEB",
  tickRead: "#53BDEB",
  mention: "#53BDEB",
  danger: "#FF453A",
  warning: "#FFD60A",

  // System-card accents. Positive states use the blue ramp, not green.
  success: "#4DA3FF",
  orange: "#FF9F0A",
  sky: "#64D2FF",
  violet: "#BF8CFF",
  cyan: "#40CBE0",

  // Text
  textPrimary: "#E9EDEF",
  textSecondary: "#8696A0",
  textTertiary: "rgba(233, 237, 239, 0.45)",
  textOnPrimary: "#FFFFFF",
  placeholder: "#8696A0",

  // Misc
  overlay: "rgba(0, 0, 0, 0.6)",
  white: "#FFFFFF",
} as const;

export type ColorToken = keyof typeof colors;

/**
 * Per-person accent (sender name in groups, quote bar). Stable for an id, so
 * the same person keeps the same colour across the app — same idea as
 * WhatsApp's group member colours.
 */
const MEMBER_PALETTE = [
  "#53BDEB",
  "#F5A623",
  "#E542A3",
  "#6B93FF",
  "#F3B33D",
  "#B388FF",
  "#FF8A65",
  "#4DD0E1",
];

export function memberColor(id: string): string {
  let hash = 0;
  for (let i = 0; i < id.length; i++) hash = id.charCodeAt(i) + ((hash << 5) - hash);
  return MEMBER_PALETTE[Math.abs(hash) % MEMBER_PALETTE.length];
}
