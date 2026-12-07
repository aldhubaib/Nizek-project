/**
 * Pure: how many chats need attention on outside badges (app icon / Chats tab).
 * A chat with four unread messages counts once. Note-comment threads are
 * excluded (phone inbox hides them). Muted threads ("none") never count;
 * mentions-only threads ("mentions") only count when mentioned or explicitly
 * marked unread.
 */
export function unreadChatCountFromMaps(input: {
  messageUnreads: Map<string, number>;
  noteCommentThreadIds: Iterable<string>;
  markedUnreadThreadIds?: Iterable<string>;
  mentionUnreadThreadIds?: Iterable<string>;
  threadLevels?: Map<string, string>;
}): number {
  const notes = new Set(
    [...input.noteCommentThreadIds].map((id) => (id.startsWith("conv-") ? id : `conv-${id}`)),
  );
  const mentions = new Set(input.mentionUnreadThreadIds ?? []);
  const levels = input.threadLevels;
  const counted = new Set<string>();
  for (const [threadId, n] of input.messageUnreads) {
    if (n <= 0) continue;
    if (notes.has(threadId)) continue;
    const level = levels?.get(threadId) ?? "all";
    if (level === "none") continue;
    if (level === "mentions" && !mentions.has(threadId)) continue;
    counted.add(threadId);
  }
  for (const threadId of input.markedUnreadThreadIds ?? []) {
    if (!threadId || notes.has(threadId)) continue;
    const level = levels?.get(threadId) ?? "all";
    if (level === "none") continue;
    counted.add(threadId);
  }
  return counted.size;
}
