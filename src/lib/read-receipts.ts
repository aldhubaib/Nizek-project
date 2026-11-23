// Per-member delivery & read receipts for outgoing messages and Message Info.

/** memberId -> ISO timestamp of that member's cursor. Never includes self. */
export type PeerReads = Record<string, string>;

/** sent = server saved · delivered = reached recipient(s) · read = seen by all. */
export type ReceiptState = "sent" | "delivered" | "read";

export type ReceiptEntry = { memberId: string; at: string };

export type MessageReceiptBreakdown = {
  readBy: ReceiptEntry[];
  deliveredTo: ReceiptEntry[];
  pendingCount: number;
};

const ms = (iso: string) => new Date(iso).getTime();

export function applyPeerRead(reads: PeerReads, memberId: string, lastReadAt: string): PeerReads {
  const prev = reads[memberId];
  if (prev && ms(prev) >= ms(lastReadAt)) return reads;
  return { ...reads, [memberId]: lastReadAt };
}

export const applyPeerDelivery = applyPeerRead;

export function readersOf(reads: PeerReads, createdAt: string): string[] {
  const at = ms(createdAt);
  return Object.keys(reads).filter((id) => ms(reads[id]) >= at);
}

export function deliveredToOf(reads: PeerReads, deliveries: PeerReads, createdAt: string): string[] {
  const at = ms(createdAt);
  const ids = new Set([...Object.keys(reads), ...Object.keys(deliveries)]);
  const out: string[] = [];
  for (const id of ids) {
    const r = reads[id];
    const d = deliveries[id];
    if ((r && ms(r) >= at) || (d && ms(d) >= at)) out.push(id);
  }
  return out;
}

export function receiptFor(
  reads: PeerReads,
  deliveries: PeerReads,
  createdAt: string,
  peerCount: number,
): ReceiptState {
  const total =
    peerCount > 0 ? peerCount : new Set([...Object.keys(reads), ...Object.keys(deliveries)]).size;
  if (total <= 0) return "sent";

  const readers = readersOf(reads, createdAt).length;
  if (readers >= total) return "read";

  const delivered = deliveredToOf(reads, deliveries, createdAt).length;
  if (delivered >= total) return "delivered";

  return "sent";
}

/** Per-member breakdown for the Message Info screen, newest timestamp first. */
export function messageReceiptBreakdown(input: {
  createdAt: string;
  peerMemberIds: string[];
  peerReads: PeerReads;
  peerDeliveries: PeerReads;
}): MessageReceiptBreakdown {
  const at = ms(input.createdAt);
  const pool = new Set([
    ...input.peerMemberIds,
    ...Object.keys(input.peerReads),
    ...Object.keys(input.peerDeliveries),
  ]);

  const readBy: ReceiptEntry[] = [];
  const deliveredTo: ReceiptEntry[] = [];
  let pendingCount = 0;

  for (const memberId of pool) {
    const readAt = input.peerReads[memberId];
    if (readAt && ms(readAt) >= at) {
      readBy.push({ memberId, at: readAt });
      continue;
    }
    const deliveredAt = input.peerDeliveries[memberId];
    if (deliveredAt && ms(deliveredAt) >= at) {
      deliveredTo.push({ memberId, at: deliveredAt });
      continue;
    }
    pendingCount += 1;
  }

  readBy.sort((a, b) => ms(b.at) - ms(a.at));
  deliveredTo.sort((a, b) => ms(b.at) - ms(a.at));

  return { readBy, deliveredTo, pendingCount };
}

/** "Seen by Ali, Sara and 2 others" — null when nobody has read it yet. */
export function seenByLabel(
  readerIds: string[],
  memberNames: Record<string, string>,
  max = 3,
): string | null {
  if (readerIds.length === 0) return null;
  const names = readerIds.map((id) => memberNames[id]?.trim() || "Someone");
  const shown = names.slice(0, max);
  const rest = names.length - shown.length;
  const list =
    shown.length === 1
      ? shown[0]
      : rest > 0
        ? shown.join(", ")
        : `${shown.slice(0, -1).join(", ")} and ${shown[shown.length - 1]}`;
  const tail = rest > 0 ? ` and ${rest} other${rest === 1 ? "" : "s"}` : "";
  return `Seen by ${list}${tail}`;
}

/** Newest own message at least one peer has read — the one that gets "Seen by". */
export function seenByMessageId(
  messages: { id: string; authorId: string; createdAt: string }[],
  reads: PeerReads,
  currentMemberId: string,
): string | null {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m.authorId !== currentMemberId) continue;
    if (readersOf(reads, m.createdAt).length > 0) return m.id;
  }
  return null;
}
