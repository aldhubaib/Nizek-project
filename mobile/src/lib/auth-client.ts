import { createAuthClient } from "better-auth/react";
import { expoClient } from "@better-auth/expo/client";
import * as SecureStore from "expo-secure-store";
// The Expo plugin `import()`s the browser only when sign-in is tapped. Pulling
// it in here keeps it in the startup bundle, so a Metro restart in development
// can't leave "Continue with Google" unable to fetch it ("unknown module").
import "expo-web-browser";
import { API_URL, APP_SCHEME } from "./config";

/**
 * Same Better Auth server as the web panel (`/api/auth`). The Expo plugin
 * keeps the session cookie in the device keychain and opens Google in the
 * system browser sheet, then deep-links back into the app.
 */
export const authClient = createAuthClient({
  baseURL: API_URL,
  plugins: [
    expoClient({
      scheme: APP_SCHEME,
      storagePrefix: "nizek",
      storage: SecureStore,
    }),
  ],
});

export type SessionUser = {
  id: string;
  name: string;
  email: string;
  image?: string | null;
};

let cachedCookie: string | null = null;

/** Drop the in-memory cookie copy whenever auth state changes. */
export function invalidateSessionCookieCache(): void {
  cachedCookie = null;
}

/** The `Cookie` header value for our own API calls (empty when signed out). */
export async function sessionCookie(): Promise<string> {
  if (cachedCookie !== null) return cachedCookie;
  const cookie = (await authClient.getCookie()) ?? "";
  if (cookie) cachedCookie = cookie;
  return cookie;
}

/**
 * Google is the only way in — same as the panel. The server refuses accounts
 * that were never added to the panel, in which case the browser comes back
 * without a session and `signInWithGoogle` resolves to `false`.
 */
export async function signInWithGoogle(): Promise<{ ok: boolean; error?: string }> {
  const result = await authClient.signIn.social({
    provider: "google",
    callbackURL: "/",
    errorCallbackURL: "/sign-in",
  });
  if (result.error) {
    return { ok: false, error: result.error.message ?? "Sign-in failed" };
  }
  invalidateSessionCookieCache();
  let session = await authClient.getSession();
  if (!session.data?.user) {
    // Brief retry in case the native secure store / cookie just landed.
    await new Promise((r) => setTimeout(r, 250));
    invalidateSessionCookieCache();
    session = await authClient.getSession();
  }
  if (session.data?.user) return { ok: true };
  if (session.error?.message) return { ok: false, error: session.error.message };
  return {
    ok: false,
    error: "Sign-in didn't finish. Make sure you select your Nizek Google account and try again.",
  };
}

/**
 * Runs before the session is dropped so this phone stops receiving the
 * person's notifications (push token removal needs the cookie to still work).
 */
let beforeSignOut: (() => Promise<void>) | null = null;
export function onBeforeSignOut(fn: (() => Promise<void>) | null): void {
  beforeSignOut = fn;
}

/** Clears React Query after the session is gone (registered by the app shell). */
let clearSessionCache: (() => void) | null = null;
export function onClearSessionCache(fn: (() => void) | null): void {
  clearSessionCache = fn;
}

let signOutInFlight: Promise<void> | null = null;

/**
 * One exit path for Settings, expired sessions, API 401s, and Centrifugo token
 * failures. Single-flight so concurrent 401s do not race the cookie wipe.
 */
export async function signOut(): Promise<void> {
  if (signOutInFlight) return signOutInFlight;
  signOutInFlight = (async () => {
    if (beforeSignOut) {
      try {
        await Promise.race([beforeSignOut(), new Promise((r) => setTimeout(r, 4000))]);
      } catch {
        // Best effort; the server also drops the token on its next failed send.
      }
    }
    try {
      await authClient.signOut();
    } catch {
      // The server session may already be gone; local state is cleared either way.
    }
    invalidateSessionCookieCache();
    try {
      // App shell registers outbox wipe + React Query clear here.
      clearSessionCache?.();
    } catch {
      // Cache clear must not block reaching the sign-in screen.
    }
  })().finally(() => {
    signOutInFlight = null;
  });
  return signOutInFlight;
}

/**
 * Drop the session when the server says it is gone (401) or the account is
 * blocked. A 403 on its own is "you can't do this" and must leave the session.
 */
export function notifyUnauthorized(status: number, message?: string): Promise<void> {
  if (status !== 401 && message !== "ACCOUNT_BLOCKED") return Promise.resolve();
  return signOut();
}
