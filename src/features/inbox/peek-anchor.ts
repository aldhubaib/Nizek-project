import { firstUnreadMessageId } from "@/lib/thread-sync";

export type PeekMessage = { id: string; authorId: string; createdAt: string };

/** Where a press-and-hold preview should sit. */
export type PeekAnchor =
  | { kind: "end" }
  | { kind: "unread"; count: number; messageId: string };

/**
 * `end` puts the newest message at the bottom of the card.
 * `unread` puts the unread pill on `messageId`, which the card then centers.
 */
export function peekAnchor(
  messages: PeekMessage[],
  memberId: string,
  lastReadAt: string | null,
  unreadCount: number,
): PeekAnchor {
  if (unreadCount <= 0 || messages.length === 0) return { kind: "end" };
  const fromRead = firstUnreadMessageId(messages, memberId, lastReadAt);
  const id = fromRead ?? (lastReadAt ? null : firstIncoming(messages, memberId));
  if (!id) return { kind: "end" };
  return { kind: "unread", count: unreadCount, messageId: id };
}

/**
 * The loaded window starts after the last read, so the real boundary may be
 * on an older page. A null last read means the same thing.
 */
export function peekNeedsOlder(
  messages: PeekMessage[],
  lastReadAt: string | null,
  unreadCount: number,
): boolean {
  if (unreadCount <= 0 || messages.length === 0) return false;
  if (!lastReadAt) return true;
  const oldest = new Date(messages[0].createdAt).getTime();
  const read = new Date(lastReadAt).getTime();
  return Number.isFinite(oldest) && Number.isFinite(read) && oldest > read;
}

function firstIncoming(messages: PeekMessage[], memberId: string): string | null {
  return messages.find((m) => m.authorId !== memberId)?.id ?? null;
}
