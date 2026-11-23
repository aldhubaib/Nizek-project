import { describe, expect, it } from "vitest";
import { buildItems } from "@/features/thread/buildItems";
import type { Message } from "@/lib/types";

function msg(partial: Partial<Message> & Pick<Message, "id" | "authorId" | "createdAt">): Message {
  return {
    body: partial.body ?? "hi",
    authorName: partial.authorName ?? "Ali",
    authorImageUrl: null,
    updatedAt: partial.createdAt,
    edited: false,
    replyToId: null,
    attachments: [],
    reactions: [],
    kind: "message",
    task: null,
    mentions: [],
    important: false,
    ...partial,
  };
}

describe("buildItems", () => {
  it("inserts day chips and keeps outgoing receipts", () => {
    const items = buildItems({
      messages: [
        msg({ id: "1", authorId: "me", createdAt: "2026-01-01T10:00:00.000Z", body: "a" }),
        msg({ id: "2", authorId: "you", createdAt: "2026-01-01T10:01:00.000Z", body: "b" }),
      ],
      outbox: [],
      memberId: "me",
      isGroup: false,
      peerReads: { you: "2026-01-01T10:02:00.000Z" },
      peerDeliveries: { you: "2026-01-01T10:02:00.000Z" },
      peerCount: 1,
      memberNames: { you: "You" },
      unreadMarker: null,
    });
    expect(items.some((i) => i.type === "day")).toBe(true);
    const mine = items.find((i) => i.type === "message" && i.message.id === "1");
    expect(mine?.type === "message" && mine.receipt).toBe("read");
  });

  it("places the unread marker above the first unread message in the inverted list", () => {
    const items = buildItems({
      messages: [
        msg({ id: "1", authorId: "you", createdAt: "2026-01-01T10:00:00.000Z" }),
        msg({ id: "2", authorId: "you", createdAt: "2026-01-01T10:01:00.000Z" }),
      ],
      outbox: [],
      memberId: "me",
      isGroup: true,
      peerReads: {},
      peerDeliveries: {},
      peerCount: 1,
      memberNames: {},
      unreadMarker: { firstId: "2", count: 1 },
    });
    // buildItems reverses for inverted FlatList, so "above" is a higher index.
    const idx = items.findIndex((i) => i.type === "unread");
    const msgIdx = items.findIndex((i) => i.type === "message" && i.message.id === "2");
    expect(idx).toBeGreaterThanOrEqual(0);
    expect(idx).toBeGreaterThan(msgIdx);
  });
});
