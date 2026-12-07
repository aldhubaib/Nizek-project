import { describe, expect, it } from "vitest";
import { inboxAttention, unreadChatCount } from "./unread-count";

describe("unreadChatCount", () => {
  it("counts all-level unread and marked-unread chats once each", () => {
    expect(
      unreadChatCount([
        { unread: 4, markedUnread: false, notifications: "all", mentionUnread: false },
        { unread: 0, markedUnread: true, notifications: "all", mentionUnread: false },
        { unread: 0, markedUnread: false, notifications: "all", mentionUnread: false },
      ]),
    ).toBe(2);
  });

  it("excludes muted threads even if unread, mentioned, or marked unread", () => {
    expect(
      unreadChatCount([
        { unread: 5, markedUnread: true, notifications: "none", mentionUnread: true },
        { unread: 1, markedUnread: false, notifications: "all", mentionUnread: false },
      ]),
    ).toBe(1);
  });

  it("counts mentions-only threads only when mentioned or manually marked unread", () => {
    expect(
      unreadChatCount([
        { unread: 3, markedUnread: false, notifications: "mentions", mentionUnread: false },
        { unread: 2, markedUnread: false, notifications: "mentions", mentionUnread: true },
        { unread: 0, markedUnread: true, notifications: "mentions", mentionUnread: false },
      ]),
    ).toBe(2);
  });
});

describe("inboxAttention", () => {
  it("always reports unread count or reminder dot for inside chat list rows", () => {
    expect(inboxAttention({ unread: 3, markedUnread: false })).toBe(3);
    expect(inboxAttention({ unread: 0, markedUnread: true })).toBe(1);
    expect(inboxAttention({ unread: 0, markedUnread: false })).toBe(0);
  });
});
