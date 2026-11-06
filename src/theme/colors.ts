/**
 * WhatsApp for iOS — dark appearance. The app is dark-only, so there is a
 * single palette and no theme switching anywhere.
 *
 * Names describe where a colour is used, not what it looks like, so a screen
 * never has to know the hex values.
 */
export const colors = {
  // Screens and surfaces
  screen: "#000000", // chat list, settings, modals (iOS system black)
  surface: "#1C1C1E", // grouped cells, search field, sheets
  surfaceElevated: "#2C2C2E", // pressed rows, chips, secondary buttons
  separator: "rgba(84, 84, 88, 0.6)", // iOS dark hairline
  headerBg: "#000000", // nav bar on the chat screen — same black as the chat list
  tabBarBg: "#161616",

  // Conversation. Same iOS system greys as the chat list, so opening a chat
  // never shifts the tone of the app (no blue-tinted Android palette here).
  chatWallpaper: "#000000",
  bubbleIn: "#2C2C2E",
  bubbleOut: "#005C4B",
  bubbleInPressed: "#3A3A3C",
  bubbleOutPressed: "#0A6B58",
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

  // Brand / interaction
  primary: "#00A884", // ticks on badges, active tab, buttons
  primaryStrong: "#25D366", // compose button, unread time
  primaryText: "#111B21", // text on primary
  link: "#53BDEB",
  tickRead: "#53BDEB",
  mention: "#53BDEB",
  danger: "#FF453A",
  warning: "#FFD60A",

  // System-card accents. The same hues the panel's activity themes use
  // (`--orange`, `--sky`, `--violet`, `--success`, cyan), as iOS dark colours.
  success: "#30D158",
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
  "#7BC862",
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
