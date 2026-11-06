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

const RUN_GAP_MS = 5 * 60 * 1000;

/**
 * Chronological messages + the outbox → rows for an inverted list (newest
 * first). Day chips, the "N unread messages" marker, author names on the first
 * bubble of a run, and receipts are all decided here so bubbles stay dumb.
 */
export function buildItems(input: {
  messages: Message[];
  outbox: OutboxItem[];
  memberId: string;
  isGroup: boolean;
  peerReads: PeerReads;
  peerCount: number;
  memberNames: Record<string, string>;
  unreadMarker: { firstId: string; count: number } | null;
}): ListItem[] {
  const { messages, outbox, memberId, isGroup, peerReads, peerCount, memberNames, unreadMarker } = input;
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
      new Date(m.createdAt).getTime() - new Date(prev.createdAt).getTime() > RUN_GAP_MS ||
      (unreadMarker ? m.id === unreadMarker.firstId : false);

    let receipt: ReceiptState | null = null;
    let seenBy: string | null = null;
    if (outgoing) {
      receipt = receiptFor(peerReads, m.createdAt, peerCount);
      if (seenById === m.id) seenBy = seenByLabel(readersOf(peerReads, m.createdAt), memberNames);
    }

    rows.push({
      type: "message",
      key: m.id,
      message: m,
      outgoing,
      showAuthor: isGroup && !outgoing && newRun,
      tail: newRun,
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
    outbox.forEach((o, i) => {
      const tail = i === 0 ? !last || last.authorId !== memberId || isCardMessage(last) : false;
      rows.push({ type: "pending", key: o.localId, item: o, tail });
    });
  }

  rows.reverse();
  return rows;
}
