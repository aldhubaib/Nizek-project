import type { InboxThread } from "@/lib/types";

/** Real unread messages, or 1 for a personal reminder that has none. */
export function inboxAttention(thread: Pick<InboxThread, "unread" | "markedUnread">): number {
  if (thread.unread > 0) return thread.unread;
  return thread.markedUnread ? 1 : 0;
}

/**
 * Chats that count toward outside badges (app icon, Chats tab, Back button).
 * A chat with four new messages counts once. Respects per-thread notification
 * preferences: muted ("none") threads never count, and "mentions" threads only
 * count when you have an unread mention or manually marked the thread unread.
 */
export function unreadChatCount(
  threads: Pick<InboxThread, "unread" | "markedUnread" | "notifications" | "mentionUnread">[],
): number {
  return threads.reduce((sum, thread) => {
    const level = thread.notifications ?? "all";
    if (level === "none") return sum;
    if (thread.markedUnread) return sum + 1;
    if (thread.unread <= 0) return sum;
    if (level === "mentions" && !thread.mentionUnread) return sum;
    return sum + 1;
  }, 0);
}

/**
 * Chats that count toward the out-app OS icon badge. Same notification-level
 * rules as `unreadChatCount`, except manual "mark unread" reminders do NOT
 * increment the out-app red badge.
 */
export function unreadAppBadgeCount(
  threads: Pick<InboxThread, "unread" | "notifications" | "mentionUnread">[],
): number {
  return threads.reduce((sum, thread) => {
    const level = thread.notifications ?? "all";
    if (level === "none") return sum;
    if (thread.unread <= 0) return sum;
    if (level === "mentions" && !thread.mentionUnread) return sum;
    return sum + 1;
  }, 0);
}
