import { describe, expect, it } from "vitest";
import {
  applyThreadChanges,
  reconcileCatchUp,
  reinsertMessage,
  replaceThreadMessages,
  threadSyncCursor,
} from "@/lib/thread-sync";

type M = { id: string; createdAt: string; updatedAt?: string; body?: string };

describe("threadSyncCursor", () => {
  it("returns null for an empty list", () => {
    expect(threadSyncCursor([])).toBeNull();
  });

  it("subtracts the overlap from the newest timestamp", () => {
    const cursor = threadSyncCursor(
      [{ id: "a", createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T01:00:00.000Z" }],
      30_000,
    );
    expect(cursor).toBe("2026-01-01T00:59:30.000Z");
  });
});

describe("truncated catch-up", () => {
  it("marks replace when truncated", () => {
    const local: M[] = [{ id: "a", createdAt: "2026-01-01T00:00:00.000Z" }];
    const result = reconcileCatchUp(local, {
      messages: [{ id: "z", createdAt: "2026-01-01T00:02:00.000Z" }],
      deletedIds: [],
      truncated: true,
    });
    expect(result.replace).toBe(true);
    expect(replaceThreadMessages([{ id: "n1", createdAt: "2026-01-01T00:10:00.000Z" }]).map((m) => m.id)).toEqual([
      "n1",
    ]);
  });

  it("applies a non-truncated delta", () => {
    const local: M[] = [
      { id: "a", createdAt: "2026-01-01T00:00:00.000Z", body: "old" },
      { id: "b", createdAt: "2026-01-01T00:01:00.000Z" },
    ];
    const result = reconcileCatchUp(local, {
      messages: [
        {
          id: "a",
          createdAt: "2026-01-01T00:00:00.000Z",
          updatedAt: "2026-01-01T00:02:00.000Z",
          body: "new",
        },
      ],
      deletedIds: ["b"],
      truncated: false,
    });
    expect(result.replace).toBe(false);
    expect(result.messages.map((m) => m.id)).toEqual(["a"]);
    expect((result.messages[0] as M).body).toBe("new");
  });
});

describe("delete rollback", () => {
  it("reinserts only the deleted message", () => {
    const removed: M = { id: "gone", createdAt: "2026-01-01T00:00:00.000Z" };
    const after: M[] = [
      { id: "keep", createdAt: "2026-01-01T00:01:00.000Z" },
      { id: "arrived", createdAt: "2026-01-01T00:02:00.000Z" },
    ];
    expect(reinsertMessage(after, removed).map((m) => m.id)).toEqual(["gone", "keep", "arrived"]);
  });
});

describe("applyThreadChanges", () => {
  it("drops deleted ids", () => {
    expect(
      applyThreadChanges(
        [
          { id: "a", createdAt: "2026-01-01T00:00:00.000Z" },
          { id: "b", createdAt: "2026-01-01T00:01:00.000Z" },
        ],
        { messages: [], deletedIds: ["a"] },
      ).map((m) => m.id),
    ).toEqual(["b"]);
  });
});
