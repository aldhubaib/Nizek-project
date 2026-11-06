// Per-member read receipts — a straight port of the panel's
// src/lib/read-receipts.ts so both apps agree on what "Seen" means.

/** memberId -> ISO timestamp of that member's last read. Never includes self. */
export type PeerReads = Record<string, string>;

/** sent = nobody read it yet · some = part of a group · all = everyone. */
export type ReceiptState = "sent" | "some" | "all";

const ms = (iso: string) => new Date(iso).getTime();

export function applyPeerRead(reads: PeerReads, memberId: string, lastReadAt: string): PeerReads {
  const prev = reads[memberId];
  if (prev && ms(prev) >= ms(lastReadAt)) return reads;
  return { ...reads, [memberId]: lastReadAt };
}

export function readersOf(reads: PeerReads, createdAt: string): string[] {
  const at = ms(createdAt);
  return Object.keys(reads).filter((id) => ms(reads[id]) >= at);
}

export function receiptFor(reads: PeerReads, createdAt: string, peerCount: number): ReceiptState {
  const readers = readersOf(reads, createdAt).length;
  if (readers === 0) return "sent";
  const total = peerCount > 0 ? peerCount : Object.keys(reads).length;
  return readers >= total ? "all" : "some";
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
