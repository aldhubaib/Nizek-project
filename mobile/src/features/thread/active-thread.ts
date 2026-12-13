/**
 * Which thread is on screen right now. The inbox uses it to avoid counting a
 * message as unread while the user is already looking at that chat.
 */
let active: string | null = null;

export function setActiveThread(id: string | null) {
  active = id;
}

export function getActiveThread(): string | null {
  return active;
}

const refreshListeners = new Map<string, Set<() => void>>();

/** Ask a mounted thread screen (e.g. already open when a push is tapped) to catch up now. */
export function requestThreadRefresh(threadId: string) {
  const listeners = refreshListeners.get(threadId);
  if (!listeners) return;
  for (const cb of listeners) cb();
}

export function subscribeThreadRefresh(threadId: string, cb: () => void): () => void {
  let set = refreshListeners.get(threadId);
  if (!set) {
    set = new Set();
    refreshListeners.set(threadId, set);
  }
  set.add(cb);
  return () => {
    const current = refreshListeners.get(threadId);
    if (!current) return;
    current.delete(cb);
    if (current.size === 0) refreshListeners.delete(threadId);
  };
}
