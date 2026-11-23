import type { Message } from "@/lib/types";
import type { PeerReads, ReceiptState } from "@/lib/read-receipts";
import { receiptFor, readersOf, seenByLabel, seenByMessageId } from "@/lib/read-receipts";
import { formatDayChip, sameDay } from "@/lib/format";
import { isCardMessage } from "./cards";
import type { OutboxItem } from "./useThread";

export type ListItem =
  | {
      type: "message";
      key: string;
      /** Stable FlatList key (stays on the outbox localId when a send settles). */
      rowKey: string;
      message: Message;
      outgoing: boolean;
      showAuthor: boolean;
      tail: boolean;
      receipt: ReceiptState | null;
      seenBy: string | null;
    }
  | { type: "card"; key: string; message: Message }
  | { type: "pending"; key: string; item: OutboxItem; tail: boolean }
  | { type: "day"; key: string; label: string }
  | { type: "unread"; key: string; count: number };

/**
 * Chronological messages + the outbox → rows for an inverted list (newest
 * first). Day chips, the "N unread messages" marker, the sender name on the
 * first bubble of a run, and the tail on the last bubble of that run are all
 * decided here so bubbles stay dumb.
 *
 * A run is consecutive messages from the same person on the same day. WhatsApp
 * does not split a run because a few minutes passed.
 */
export function buildItems(input: {
  messages: Message[];
  outbox: OutboxItem[];
  rowKeys?: Record<string, string>;
  memberId: string;
  isGroup: boolean;
  peerReads: PeerReads;
  peerDeliveries: PeerReads;
  peerCount: number;
  memberNames: Record<string, string>;
  unreadMarker: { firstId: string; count: number } | null;
}): ListItem[] {
  const { messages, outbox, rowKeys, memberId, isGroup, peerReads, peerDeliveries, peerCount, memberNames, unreadMarker } = input;
  const rows: ListItem[] = [];
  const seenById = isGroup ? seenByMessageId(messages, peerReads, memberId) : null;

  let prev: Message | null = null;
  for (const m of messages) {
    if (!prev || !sameDay(prev.createdAt, m.createdAt)) {
      rows.push({ type: "day", key: `day-${m.createdAt.slice(0, 10)}-${m.id}`, label: formatDayChip(m.createdAt) });
    }
    if (unreadMarker && m.id === unreadMarker.firstId) {
      rows.push({ type: "unread", key: "unread-marker", count: unreadMarker.count });
    }

    // Same test as the panel's `isCardMessage`: bot/system kinds, plus a plain
    // message that posts proof-of-work videos on a task.
    if (isCardMessage(m)) {
      rows.push({ type: "card", key: m.id, message: m });
      prev = m;
      continue;
    }

    const outgoing = m.authorId === memberId;
    const newRun =
      !prev ||
      isCardMessage(prev) ||
      prev.authorId !== m.authorId ||
      !sameDay(prev.createdAt, m.createdAt) ||
      (unreadMarker ? m.id === unreadMarker.firstId : false);
    // This bubble is the end of the run until the next one continues it.
    if (!newRun) clearTail(rows);

    let receipt: ReceiptState | null = null;
    let seenBy: string | null = null;
    if (outgoing) {
      receipt = receiptFor(peerReads, peerDeliveries, m.createdAt, peerCount);
      if (seenById === m.id) seenBy = seenByLabel(readersOf(peerReads, m.createdAt), memberNames);
    }

    rows.push({
      type: "message",
      key: m.id,
      rowKey: rowKeys?.[m.id] ?? m.id,
      message: m,
      outgoing,
      showAuthor: isGroup && !outgoing && newRun,
      tail: true,
      receipt,
      seenBy,
    });
    prev = m;
  }

  if (outbox.length > 0) {
    const last = messages[messages.length - 1];
    const first = outbox[0];
    if (!last || !sameDay(last.createdAt, first.createdAt)) {
      rows.push({ type: "day", key: `day-outbox`, label: formatDayChip(first.createdAt) });
    }
    const continues =
      !!last &&
      !isCardMessage(last) &&
      last.authorId === memberId &&
      sameDay(last.createdAt, first.createdAt);
    if (continues) clearTail(rows);
    outbox.forEach((o, i) => {
      rows.push({ type: "pending", key: o.localId, item: o, tail: i === outbox.length - 1 });
    });
  }

  rows.reverse();
  return rows;
}

/** The previous bubble is no longer the end of its run. */
function clearTail(rows: ListItem[]) {
  for (let i = rows.length - 1; i >= 0; i--) {
    const row = rows[i];
    if (row.type === "message" || row.type === "pending") {
      row.tail = false;
      return;
    }
  }
}
