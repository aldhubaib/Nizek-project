import { createHash, randomBytes } from "node:crypto";

/** Single-use window. Long enough to open the sheet, short enough to steal. */
export const HANDOFF_TTL_SECONDS = 60;

const KEY_PREFIX = "panel-handoff:";

export type HandoffStore = {
  set(key: string, value: string, ttlSeconds: number): Promise<void>;
  /** Read and delete in one step. Null when missing or already used. */
  take(key: string): Promise<string | null>;
};

export type HandoffGrant = { userId: string; path: string };

/**
 * A path we are willing to redirect the browser to after the session cookie
 * is set. Relative, same-origin, no scheme, no dot segments.
 */
export function safePanelPath(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const path = input.trim();
  if (path.length === 0 || path.length > 2048) return null;
  if (!path.startsWith("/") || path.startsWith("//")) return null;
  if (path.includes("\\") || path.includes("\0") || /[\r\n]/.test(path)) return null;
  let decoded: string;
  try {
    decoded = decodeURIComponent(path);
  } catch {
    return null;
  }
  if (!decoded.startsWith("/") || decoded.startsWith("//")) return null;
  if (decoded.includes("\\") || decoded.includes("://") || /[\r\n\0]/.test(decoded)) return null;
  const pathname = decoded.split(/[?#]/)[0] ?? "";
  if (pathname.split("/").some((segment) => segment === "." || segment === "..")) return null;
  return path;
}

export function handoffKey(token: string): string {
  const hash = createHash("sha256").update(token).digest("hex");
  return `${KEY_PREFIX}${hash}`;
}

/** Returns the raw token. Only its hash is written to the store. */
export async function issueHandoff(
  store: HandoffStore,
  grant: HandoffGrant,
): Promise<string> {
  const token = randomBytes(32).toString("base64url");
  await store.set(handoffKey(token), JSON.stringify(grant), HANDOFF_TTL_SECONDS);
  return token;
}

export async function consumeHandoff(
  store: HandoffStore,
  token: string,
): Promise<HandoffGrant | null> {
  if (!token || token.length > 128) return null;
  const raw = await store.take(handoffKey(token));
  if (!raw) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object") return null;
  const userId = (parsed as { userId?: unknown }).userId;
  const path = safePanelPath((parsed as { path?: unknown }).path);
  if (typeof userId !== "string" || userId.length === 0 || !path) return null;
  return { userId, path };
}
