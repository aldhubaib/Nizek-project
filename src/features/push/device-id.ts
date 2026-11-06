import * as SecureStore from "expo-secure-store";
import * as Crypto from "expo-crypto";

/**
 * One stable id per install, kept in the keychain. The server keys the push
 * token and the "which chat is open" heartbeat on it, so the phone that is
 * reading a chat is the one (and only one) that does not buzz for it.
 */
const KEY = "nizek.deviceId";
let cached: string | null = null;
let pending: Promise<string> | null = null;

export function getDeviceId(): Promise<string> {
  if (cached) return Promise.resolve(cached);
  if (pending) return pending;
  pending = (async () => {
    try {
      const existing = await SecureStore.getItemAsync(KEY);
      if (existing && /^[A-Za-z0-9_-]{8,128}$/.test(existing)) {
        cached = existing;
        return existing;
      }
    } catch {
      // Keychain unavailable — fall through to a fresh id.
    }
    const fresh = Crypto.randomUUID();
    try {
      await SecureStore.setItemAsync(KEY, fresh);
    } catch {
      // Best effort; a new id next launch only costs one extra token row.
    }
    cached = fresh;
    return fresh;
  })().finally(() => {
    pending = null;
  });
  return pending;
}
