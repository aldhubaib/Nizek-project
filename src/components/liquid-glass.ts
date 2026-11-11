import { isLiquidGlassAvailable } from "expo-glass-effect";

let glassAvailable: boolean | null = null;

/** True when this binary has the iOS 26 glass view. Solid fills are the fallback. */
export function liquidGlass(): boolean {
  if (glassAvailable === null) {
    try {
      glassAvailable = isLiquidGlassAvailable();
    } catch {
      glassAvailable = false;
    }
  }
  return glassAvailable;
}
