import Constants from "expo-constants";

/**
 * "production" for the real app, "staging" for the build made with
 * APP_VARIANT=staging (see app.config.ts).
 */
export const APP_VARIANT: "production" | "staging" =
  Constants.expoConfig?.extra?.variant === "staging" ? "staging" : "production";

/**
 * Scheme from app.json / app.config.ts (`nizek`, or `nizek-staging` for the
 * staging variant). The server trusts it for the sign-in deep link.
 */
export const APP_SCHEME: string = (() => {
  const scheme = Constants.expoConfig?.scheme;
  if (Array.isArray(scheme)) return scheme[0] ?? "nizek";
  return scheme ?? "nizek";
})();

/** Port the Nizek panel's Next.js dev server listens on. */
const PANEL_DEV_PORT = 3000;

function trimSlash(url: string): string {
  return url.replace(/\/+$/, "");
}

/**
 * The computer running `expo start`, as seen from the device — e.g.
 * "192.168.1.20" on a phone, "localhost" on the iOS Simulator. Lets a developer
 * run the panel and the app on one machine with no configuration at all.
 */
function devHost(): string | null {
  const hostUri =
    Constants.expoConfig?.hostUri ??
    (Constants.manifest2?.extra?.expoGo?.debuggerHost as string | undefined);
  if (!hostUri) return null;
  const host = hostUri.split(":")[0];
  return host || null;
}

function resolveApiUrl(): string {
  const fromEnv = process.env.EXPO_PUBLIC_API_URL?.trim();
  if (fromEnv) return trimSlash(fromEnv);
  // The variant's own server (the staging panel for APP_VARIANT=staging).
  const fromVariant = Constants.expoConfig?.extra?.apiUrl;
  if (typeof fromVariant === "string" && fromVariant.trim()) return trimSlash(fromVariant.trim());
  const host = devHost();
  if (host) return `http://${host}:${PANEL_DEV_PORT}`;
  return `http://localhost:${PANEL_DEV_PORT}`;
}

/** Base URL of the Nizek panel. Auth, chat API and uploads all live there. */
export const API_URL = resolveApiUrl();

/** Optional override for the Centrifugo WebSocket URL (see .env.example). */
export const CENTRIFUGO_WS_OVERRIDE =
  process.env.EXPO_PUBLIC_CENTRIFUGO_WS?.trim() || null;

/**
 * The server reports its own WS URL. When that points at localhost but the API
 * is reached through a LAN address, swap the host so a phone can connect too.
 */
export function resolveCentrifugoWs(serverValue: string | null): string | null {
  if (CENTRIFUGO_WS_OVERRIDE) return CENTRIFUGO_WS_OVERRIDE;
  if (!serverValue) return null;
  try {
    const ws = new URL(serverValue);
    const api = new URL(API_URL);
    const isLocal = ws.hostname === "localhost" || ws.hostname === "127.0.0.1";
    if (isLocal && api.hostname !== "localhost" && api.hostname !== "127.0.0.1") {
      ws.hostname = api.hostname;
      return ws.toString();
    }
    return serverValue;
  } catch {
    return serverValue;
  }
}

export const APP_VERSION = Constants.expoConfig?.version ?? "0.0.0";
