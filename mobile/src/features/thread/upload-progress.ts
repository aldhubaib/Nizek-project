import { useSyncExternalStore } from "react";

type Listener = () => void;

const progressById = new Map<string, number>();
const listenersById = new Map<string, Set<Listener>>();

/** Update upload progress (0..1) for one pending bubble, or pass null to clear. */
export function setUploadProgress(localId: string, ratio: number | null): void {
  if (ratio === null) {
    if (!progressById.has(localId)) return;
    progressById.delete(localId);
  } else {
    const clamped = Math.max(0, Math.min(1, ratio));
    const rounded = Math.round(clamped * 100) / 100;
    if (progressById.get(localId) === rounded) return;
    progressById.set(localId, rounded);
  }
  const set = listenersById.get(localId);
  if (!set) return;
  set.forEach((fn) => {
    try {
      fn();
    } catch {}
  });
}

function subscribe(localId: string, listener: Listener): () => void {
  let set = listenersById.get(localId);
  if (!set) {
    set = new Set();
    listenersById.set(localId, set);
  }
  set.add(listener);
  return () => {
    set?.delete(listener);
    if (set && set.size === 0) listenersById.delete(localId);
  };
}

/** Subscribes only to one bubble's upload progress so the FlatList never re-renders. */
export function useUploadProgress(localId: string | null): number | null {
  return useSyncExternalStore(
    (onStoreChange) => (localId ? subscribe(localId, onStoreChange) : () => {}),
    () => (localId ? (progressById.get(localId) ?? null) : null),
    () => null,
  );
}
