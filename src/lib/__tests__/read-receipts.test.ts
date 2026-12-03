import { describe, expect, it } from "vitest";
import {
  applyPeerRead,
  deliveredToOf,
  messageReceiptBreakdown,
  readersOf,
  receiptFor,
} from "@/lib/read-receipts";

const t0 = "2026-01-01T12:00:00.000Z";
const t1 = "2026-01-01T12:01:00.000Z";
const t2 = "2026-01-01T12:02:00.000Z";

describe("receiptFor", () => {
  it("stays sent until someone has a delivery cursor past createdAt", () => {
    expect(receiptFor({}, {}, t0, 1)).toBe("sent");
    expect(receiptFor({}, { u1: t1 }, t0, 1)).toBe("delivered");
  });

  it("is read only when every peer has read", () => {
    expect(receiptFor({ u1: t1 }, { u1: t1, u2: t1 }, t0, 2)).toBe("delivered");
    expect(receiptFor({ u1: t1, u2: t2 }, { u1: t1, u2: t1 }, t0, 2)).toBe("read");
  });
});

describe("applyPeerRead", () => {
  it("is monotonic", () => {
    const once = applyPeerRead({}, "u1", t1);
    expect(applyPeerRead(once, "u1", t0)).toBe(once);
    expect(applyPeerRead(once, "u1", t2).u1).toBe(t2);
  });
});

describe("readersOf / deliveredToOf", () => {
  it("counts peers whose cursor is at or after the message", () => {
    expect(readersOf({ u1: t1, u2: t0 }, t1)).toEqual(["u1"]);
    expect(deliveredToOf({ u1: t1 }, { u2: t1 }, t0).sort()).toEqual(["u1", "u2"]);
  });
});

describe("messageReceiptBreakdown", () => {
  it("splits read, delivered, and pending", () => {
    const breakdown = messageReceiptBreakdown({
      createdAt: t0,
      peerMemberIds: ["u1", "u2", "u3"],
      peerReads: { u1: t1 },
      peerDeliveries: { u2: t1 },
    });
    expect(breakdown.readBy.map((r) => r.memberId)).toEqual(["u1"]);
    expect(breakdown.deliveredTo.map((r) => r.memberId)).toEqual(["u2"]);
    expect(breakdown.pendingCount).toBe(1);
  });
});
