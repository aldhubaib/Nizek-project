// Pure helpers for keeping an in-memory message list in step with the server
// after the socket was asleep. Ported from the panel (src/lib/thread-changes.ts,
// merge-thread-messages.ts, chat-unread.ts) so both clients reconcile the same way.

type Row = { id: string; createdAt: string; updatedAt?: string };

/** Overlap so a message that committed "late" is not skipped. Applying twice is free. */
export const SYNC_OVERLAP_MS = 30_000;

/** The `since` for the next catch-up, or null when nothing is loaded yet. */
export function threadSyncCursor(messages: readonly Row[], overlapMs = SYNC_OVERLAP_MS): string | null {
  let max = -Infinity;
  for (const m of messages) {
    const t = new Date(m.updatedAt ?? m.createdAt).getTime();
    if (Number.isFinite(t) && t > max) max = t;
  }
  return max === -Infinity ? null : new Date(max - overlapMs).toISOString();
}

export function nextSyncCursor(serverTimeIso: string, overlapMs = SYNC_OVERLAP_MS): string {
  const t = new Date(serverTimeIso).getTime();
  return new Date((Number.isFinite(t) ? t : Date.now()) - overlapMs).toISOString();
}

function byCreatedAt(a: Row, b: Row): number {
  const diff = new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
  return diff !== 0 ? diff : a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/** Drop deleted ids, replace rows we hold, add rows inside the loaded window. */
export function applyThreadChanges<T extends Row>(
  local: T[],
  changes: { messages: T[]; deletedIds: string[] },
): T[] {
  const deleted = new Set(changes.deletedIds);
  const byId = new Map<string, T>();
  for (const m of local) byId.set(m.id, m);

  let changed = false;
  for (const id of deleted) if (byId.delete(id)) changed = true;

  const oldestLoaded =
    local.length > 0 ? Math.min(...local.map((m) => new Date(m.createdAt).getTime())) : null;
  for (const m of changes.messages) {
    if (deleted.has(m.id)) continue;
    const existing = byId.get(m.id);
    if (existing) {
      if (existing.updatedAt && m.updatedAt && existing.updatedAt >= m.updatedAt) continue;
      byId.set(m.id, { ...existing, ...m });
      changed = true;
      continue;
    }
    if (oldestLoaded !== null && new Date(m.createdAt).getTime() < oldestLoaded) continue;
    byId.set(m.id, m);
    changed = true;
  }
  if (!changed) return local;
  return [...byId.values()].sort(byCreatedAt);
}

/**
 * When `/changes` says the gap is too large, drop the local window and take the
 * server's newest page as the sole source of truth.
 */
export function replaceThreadMessages<T extends Row>(incoming: T[]): T[] {
  return [...incoming].sort(byCreatedAt);
}

/**
 * Re-insert one message after a failed delete without wiping concurrent arrivals.
 * No-op if the id is already present.
 */
export function reinsertMessage<T extends Row>(local: T[], message: T): T[] {
  if (local.some((m) => m.id === message.id)) return local;
  return [...local, message].sort(byCreatedAt);
}

/**
 * Catch-up decision for tests and call sites: apply a delta, or replace when
 * the server says the gap was truncated / nothing was loaded yet.
 */
export function reconcileCatchUp<T extends Row>(
  local: T[],
  changes: { messages: T[]; deletedIds: string[]; truncated: boolean } | null,
): { messages: T[]; replace: boolean } {
  if (!changes || changes.truncated) {
    return { messages: local, replace: true };
  }
  return { messages: applyThreadChanges(local, changes), replace: false };
}

/** Merge a page into the list without dropping what is already loaded. */
export function mergeThreadMessages<T extends Row>(local: T[], incoming: T[]): T[] {
  if (local.length === 0) return incoming;
  if (incoming.length === 0) return local;
  const byId = new Map<string, T>();
  for (const m of local) byId.set(m.id, m);
  for (const m of incoming) {
    const existing = byId.get(m.id);
    byId.set(m.id, existing ? { ...existing, ...m } : m);
  }
  return [...byId.values()].sort(byCreatedAt);
}

/** First message from someone else after the viewer's last read. */
export function firstUnreadMessageId(
  messages: { id: string; authorId: string; createdAt: string }[],
  currentMemberId: string,
  lastReadAt: string | null | undefined,
): string | null {
  if (!lastReadAt) return null;
  const t = new Date(lastReadAt).getTime();
  if (!Number.isFinite(t)) return null;
  const found = messages.find(
    (m) => m.authorId !== currentMemberId && new Date(m.createdAt).getTime() > t,
  );
  return found?.id ?? null;
}
