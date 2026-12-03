import Constants from "expo-constants";
import { TurboModuleRegistry } from "react-native";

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

/** Port the Nizek panel's Next.js dev server listens on. 3000 is another app. */
const PANEL_DEV_PORT = 3001;

function trimSlash(url: string): string {
  return url.replace(/\/+$/, "");
}

function hostnameOf(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    if (value.includes("://")) return new URL(value).hostname || null;
  } catch {
    // host:port, no scheme
  }
  const host = value.split(":")[0];
  return host || null;
}

/**
 * The computer running Metro, as the phone already reached it.
 * The installed dev build's Expo config has no hostUri, so the bundle URL is
 * the source that is actually set: a LAN address on a phone, localhost on the Simulator.
 */
function devHost(): string | null {
  try {
    const source = TurboModuleRegistry.get<{ getConstants: () => { scriptURL?: string } }>("SourceCode");
    const fromBundle = hostnameOf(source?.getConstants?.().scriptURL);
    if (fromBundle) return fromBundle;
  } catch {
    // SourceCode is absent outside a device bundle.
  }
  const hostUri =
    Constants.expoConfig?.hostUri ??
    (Constants.manifest2?.extra?.expoGo?.debuggerHost as string | undefined);
  return hostnameOf(hostUri);
}

/**
 * `npm run local` sets the API to localhost so the Simulator hits this Mac.
 * On a phone, localhost is the phone. Metro already advertises the Mac's LAN
 * address in hostUri; use that host and keep the port from the env URL.
 */
function rewriteLoopback(url: string): string {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return trimSlash(url);
  }
  const loopback = parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1";
  const host = devHost();
  if (!loopback || !host || host === "localhost" || host === "127.0.0.1") return trimSlash(url);
  parsed.hostname = host;
  return trimSlash(parsed.toString());
}

function resolveApiUrl(): string {
  const fromEnv = process.env.EXPO_PUBLIC_API_URL?.trim();
  if (fromEnv) return rewriteLoopback(fromEnv);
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
