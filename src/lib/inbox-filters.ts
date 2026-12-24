import type { InboxThread } from "@/actions/messages";

export type InboxFilterId = "all" | "project" | "group" | "client" | "direct";

export type InboxFilterChip = {
  id: InboxFilterId;
  label: string;
  count?: number;
};

export type InboxFilterableThread = Pick<
  InboxThread,
  "kind" | "oneToOne" | "noteComment" | "unread" | "markedUnread"
>;

/** A person-to-person chat. Comment threads share the direct kind and stay out of DMs. */
export function isDirectMessage(
  thread: Pick<InboxThread, "oneToOne">,
): boolean {
  return thread.oneToOne === true;
}

/** True when a thread has unread messages or was manually marked unread. */
export function threadNeedsAttention(
  thread: Pick<InboxThread, "unread" | "markedUnread">,
): boolean {
  return thread.unread > 0 || thread.markedUnread === true;
}

/** Number of chats matching `match` that still need attention. Omitted when zero. */
export function countUnreadChats(
  threads: readonly InboxFilterableThread[],
  match: (thread: InboxFilterableThread) => boolean,
): number | undefined {
  let count = 0;
  for (const thread of threads) {
    if (thread.noteComment) continue;
    if (match(thread) && threadNeedsAttention(thread)) {
      count += 1;
    }
  }
  return count > 0 ? count : undefined;
}

/** Filter chips mirroring the mobile inbox: All, Projects, Groups (when present), Clients, DMs. */
export function buildInboxChips(
  threads: readonly InboxFilterableThread[],
): InboxFilterChip[] {
  const hasGroups = threads.some((t) => !t.noteComment && t.kind === "group");
  const chips: InboxFilterChip[] = [
    { id: "all", label: "All" },
    {
      id: "project",
      label: "Projects",
      count: countUnreadChats(threads, (t) => t.kind === "project"),
    },
  ];
  if (hasGroups) {
    chips.push({
      id: "group",
      label: "Groups",
      count: countUnreadChats(threads, (t) => t.kind === "group"),
    });
  }
  chips.push(
    {
      id: "client",
      label: "Clients",
      count: countUnreadChats(threads, (t) => t.kind === "client"),
    },
    {
      id: "direct",
      label: "DMs",
      count: countUnreadChats(threads, isDirectMessage),
    },
  );
  return chips;
}

/** Whether a thread belongs in the active inbox filter. Note comment threads never appear. */
export function matchesInboxFilter(
  thread: Pick<InboxThread, "kind" | "oneToOne" | "noteComment">,
  filter: InboxFilterId,
): boolean {
  if (thread.noteComment) return false;
  if (filter === "project") return thread.kind === "project";
  if (filter === "group") return thread.kind === "group";
  if (filter === "client") return thread.kind === "client";
  if (filter === "direct") return isDirectMessage(thread);
  return true;
}
