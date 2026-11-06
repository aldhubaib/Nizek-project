/**
 * Which thread is on screen right now. The inbox uses it to avoid counting a
 * message as unread while the user is already looking at that chat.
 */
let active: string | null = null;
const listeners = new Set<(id: string | null) => void>();

export function setActiveThread(id: string | null) {
  active = id;
  listeners.forEach((l) => l(id));
}

export function getActiveThread(): string | null {
  return active;
}

export function onActiveThreadChange(l: (id: string | null) => void): () => void {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}
