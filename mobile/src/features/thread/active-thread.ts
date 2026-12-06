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
