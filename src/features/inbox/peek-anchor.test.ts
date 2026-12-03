import { describe, expect, it } from "vitest";
import { peekAnchor, peekNeedsOlder, type PeekMessage } from "./peek-anchor";

const me = "me";
const them = "them";

function row(id: string, authorId: string, createdAt: string): PeekMessage {
  return { id, authorId, createdAt };
}

const thread = [
  row("1", them, "2026-01-01T10:00:00.000Z"),
  row("2", me, "2026-01-01T10:01:00.000Z"),
  row("3", them, "2026-01-01T10:02:00.000Z"),
  row("4", them, "2026-01-01T10:03:00.000Z"),
];

describe("peekAnchor", () => {
  it("sits on the newest message when the chat is caught up", () => {
    expect(peekAnchor(thread, me, "2026-01-01T10:03:00.000Z", 0)).toEqual({ kind: "end" });
  });

  it("centers on the first incoming message after the last read", () => {
    expect(peekAnchor(thread, me, "2026-01-01T10:01:00.000Z", 2)).toEqual({
      kind: "unread",
      count: 2,
      messageId: "3",
    });
  });

  it("uses the first incoming message when nothing has been read", () => {
    expect(peekAnchor(thread, me, null, 3)).toEqual({
      kind: "unread",
      count: 3,
      messageId: "1",
    });
  });

  it("points at the first incoming row when the read cursor is older than this page", () => {
    expect(peekAnchor(thread, me, "2026-01-01T09:00:00.000Z", 4)).toEqual({
      kind: "unread",
      count: 4,
      messageId: "1",
    });
  });
});

describe("peekNeedsOlder", () => {
  it("asks for an older page when every loaded message is still unread", () => {
    expect(peekNeedsOlder(thread, "2026-01-01T09:00:00.000Z", 4)).toBe(true);
  });

  it("stops once the boundary is in the window", () => {
    expect(peekNeedsOlder(thread, "2026-01-01T10:01:00.000Z", 2)).toBe(false);
  });

  it("keeps walking when the chat has never been read", () => {
    expect(peekNeedsOlder(thread, null, 3)).toBe(true);
  });

  it("does not walk a caught-up chat", () => {
    expect(peekNeedsOlder(thread, "2026-01-01T10:03:00.000Z", 0)).toBe(false);
  });
});
