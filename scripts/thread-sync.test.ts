import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  applyThreadChanges,
  reconcileCatchUp,
  reinsertMessage,
  replaceThreadMessages,
} from "../src/lib/thread-sync.ts";

type M = { id: string; createdAt: string; updatedAt?: string; body?: string };

describe("truncated catch-up", () => {
  it("marks replace when truncated so the caller drops the local window", () => {
    const local: M[] = [
      { id: "a", createdAt: "2026-01-01T00:00:00.000Z" },
      { id: "b", createdAt: "2026-01-01T00:01:00.000Z" },
    ];
    const result = reconcileCatchUp(local, {
      messages: [{ id: "z", createdAt: "2026-01-01T00:02:00.000Z" }],
      deletedIds: [],
      truncated: true,
    });
    assert.equal(result.replace, true);
    const replaced = replaceThreadMessages([
      { id: "n1", createdAt: "2026-01-01T00:10:00.000Z" },
      { id: "n0", createdAt: "2026-01-01T00:09:00.000Z" },
    ]);
    assert.deepEqual(
      replaced.map((m) => m.id),
      ["n0", "n1"],
    );
  });

  it("applies a non-truncated delta in place", () => {
    const local: M[] = [
      { id: "a", createdAt: "2026-01-01T00:00:00.000Z", body: "old" },
      { id: "b", createdAt: "2026-01-01T00:01:00.000Z" },
    ];
    const result = reconcileCatchUp(local, {
      messages: [{ id: "a", createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:02:00.000Z", body: "new" }],
      deletedIds: ["b"],
      truncated: false,
    });
    assert.equal(result.replace, false);
    assert.deepEqual(
      result.messages.map((m) => m.id),
      ["a"],
    );
    assert.equal((result.messages[0] as M).body, "new");
  });
});

describe("delete rollback with concurrent arrivals", () => {
  it("reinserts only the deleted message and keeps arrivals that landed during the request", () => {
    const removed: M = { id: "gone", createdAt: "2026-01-01T00:00:00.000Z", body: "x" };
    const afterOptimistic: M[] = [
      { id: "keep", createdAt: "2026-01-01T00:01:00.000Z" },
      { id: "arrived", createdAt: "2026-01-01T00:02:00.000Z" },
    ];
    const restored = reinsertMessage(afterOptimistic, removed);
    assert.deepEqual(
      restored.map((m) => m.id),
      ["gone", "keep", "arrived"],
    );
  });

  it("does not duplicate when the message was already re-added by realtime", () => {
    const removed: M = { id: "gone", createdAt: "2026-01-01T00:00:00.000Z" };
    const local: M[] = [removed, { id: "keep", createdAt: "2026-01-01T00:01:00.000Z" }];
    assert.equal(reinsertMessage(local, removed), local);
  });
});

describe("applyThreadChanges", () => {
  it("drops deleted ids", () => {
    const next = applyThreadChanges(
      [
        { id: "a", createdAt: "2026-01-01T00:00:00.000Z" },
        { id: "b", createdAt: "2026-01-01T00:01:00.000Z" },
      ],
      { messages: [], deletedIds: ["a"] },
    );
    assert.deepEqual(
      next.map((m) => m.id),
      ["b"],
    );
  });
});
