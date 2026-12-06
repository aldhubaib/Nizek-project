import { useEffect, useRef } from "react";
import { AppState, type AppStateStatus } from "react-native";
import type * as UpdatesModule from "expo-updates";

const CHECK_INTERVAL_MS = 5 * 60 * 1000;
const RELOAD_AFTER_BACKGROUND_MS = 60 * 1000;

function loadUpdates(): typeof UpdatesModule | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require("expo-updates") as typeof UpdatesModule;
  } catch {
    return null;
  }
}

/**
 * Silently checks for and downloads EAS OTA updates on launch and when returning
 * to the foreground. If an update is downloaded and the user later returns after
 * being away for at least a minute, reloads cleanly so they never have to
 * force-quit or manually update from the store.
 */
export function useAutoUpdate(): void {
  const lastCheckRef = useRef(0);
  const checkingRef = useRef(false);
  const updateReadyRef = useRef(false);
  const backgroundedAtRef = useRef<number | null>(null);

  useEffect(() => {
    if (__DEV__) return;
    const Updates = loadUpdates();
    if (!Updates?.isEnabled) return;

    const checkAndFetch = async () => {
      const now = Date.now();
      if (checkingRef.current || now - lastCheckRef.current < CHECK_INTERVAL_MS) return;
      checkingRef.current = true;
      lastCheckRef.current = now;
      try {
        const result = await Updates.checkForUpdateAsync();
        if (!result.isAvailable) return;
        const fetched = await Updates.fetchUpdateAsync();
        if (fetched.isNew) {
          updateReadyRef.current = true;
        }
      } catch {
        // Offline or transient CDN error — try again on next foreground.
      } finally {
        checkingRef.current = false;
      }
    };

    void checkAndFetch();

    const onStateChange = (next: AppStateStatus) => {
      if (next === "background" || next === "inactive") {
        backgroundedAtRef.current ??= Date.now();
        return;
      }
      if (next === "active") {
        const awayMs = backgroundedAtRef.current ? Date.now() - backgroundedAtRef.current : 0;
        backgroundedAtRef.current = null;
        if (updateReadyRef.current && awayMs >= RELOAD_AFTER_BACKGROUND_MS) {
          updateReadyRef.current = false;
          void Updates.reloadAsync().catch(() => {});
          return;
        }
        void checkAndFetch();
      }
    };

    const sub = AppState.addEventListener("change", onStateChange);
    return () => sub.remove();
  }, []);
}
