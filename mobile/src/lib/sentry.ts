import * as Sentry from "@sentry/react-native";
import Constants from "expo-constants";
import { APP_VARIANT, APP_VERSION } from "./config";

let started = false;

/** Start crash reporting once. No-op when no DSN is configured (local/dev). */
export function initSentry(): void {
  if (started) return;
  started = true;

  const fromExtra = (Constants.expoConfig?.extra as { sentryDsn?: string | null } | undefined)?.sentryDsn;
  const dsn =
    (typeof fromExtra === "string" && fromExtra.trim()) ||
    process.env.EXPO_PUBLIC_SENTRY_DSN?.trim() ||
    "";
  if (!dsn) return;

  Sentry.init({
    dsn,
    enableAutoSessionTracking: true,
    tracesSampleRate: APP_VARIANT === "production" ? 0.2 : 1,
    environment: APP_VARIANT,
    release: `nizek-mobile@${APP_VERSION}`,
    dist: Constants.nativeBuildVersion ?? undefined,
  });
}

export { Sentry };
