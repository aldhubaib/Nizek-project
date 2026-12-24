// In-app chime policy — the client-side half of "WhatsApp behavior".

import { describe, expect, it } from "vitest";
import {
  decideNotificationSound,
  isViewingLink,
  shouldPlayNotificationSound,
} from "@/lib/notification-sound-policy";
import { NOTIFICATION_NEW, NOTIFICATION_READ } from "@/lib/channels";

const focusedCtx = {
  currentUserId: "me",
  appFocused: true,
  pathname: "/dashboard",
};

describe("shouldPlayNotificationSound", () => {
  it("chimes for notification.new while the app is focused", () => {
    expect(
      shouldPlayNotificationSound(
        { type: NOTIFICATION_NEW, notification: { linkUrl: "/dashboard/messages/conv-1" } },
        focusedCtx,
      ),
    ).toBe(true);
  });

  it("stays silent for inbox deltas (was the phantom-chime source)", () => {
    expect(
      shouldPlayNotificationSound({ type: "inbox", authorId: "someone" }, focusedCtx),
    ).toBe(false);
  });

  it("stays silent for read-sync events from other devices", () => {
    expect(
      shouldPlayNotificationSound({ type: NOTIFICATION_READ }, focusedCtx),
    ).toBe(false);
  });

  it("stays silent when the app is not focused — OS push owns that case", () => {
    expect(
      shouldPlayNotificationSound(
        { type: NOTIFICATION_NEW, notification: { linkUrl: "/x" } },
        { ...focusedCtx, appFocused: false },
      ),
    ).toBe(false);
  });

  it("stays silent when already viewing the linked thread", () => {
    expect(
      shouldPlayNotificationSound(
        {
          type: NOTIFICATION_NEW,
          notification: { linkUrl: "/dashboard/messages/conv-1" },
        },
        { ...focusedCtx, pathname: "/dashboard/messages/conv-1" },
      ),
    ).toBe(false);
  });

  it("chimes when viewing a DIFFERENT thread", () => {
    expect(
      shouldPlayNotificationSound(
        {
          type: NOTIFICATION_NEW,
          notification: { linkUrl: "/dashboard/messages/conv-1" },
        },
        { ...focusedCtx, pathname: "/dashboard/messages/conv-2" },
      ),
    ).toBe(true);
  });

  it("handles null/garbage payloads", () => {
    expect(shouldPlayNotificationSound(null, focusedCtx)).toBe(false);
    expect(shouldPlayNotificationSound(undefined, focusedCtx)).toBe(false);
    expect(shouldPlayNotificationSound({}, focusedCtx)).toBe(false);
  });

  it("stays silent for self-authored notification.new", () => {
    expect(
      shouldPlayNotificationSound(
        {
          type: NOTIFICATION_NEW,
          authorId: "me",
          notification: { linkUrl: "/dashboard/messages/conv-1" },
        },
        focusedCtx,
      ),
    ).toBe(false);
    expect(
      decideNotificationSound(
        {
          type: NOTIFICATION_NEW,
          authorId: "me",
          notification: { linkUrl: "/dashboard/messages/conv-1" },
        },
        focusedCtx,
      ).reason,
    ).toBe("self-authored");
  });

  it("stays silent when the user disabled in-app sound", () => {
    expect(
      decideNotificationSound(
        { type: NOTIFICATION_NEW, notification: { linkUrl: "/x" } },
        { ...focusedCtx, soundEnabled: false },
      ),
    ).toEqual({ play: false, reason: "sound-disabled" });
  });

  it("records played when every gate passes", () => {
    expect(
      decideNotificationSound(
        { type: NOTIFICATION_NEW, notification: { linkUrl: "/dashboard/messages/conv-1" } },
        focusedCtx,
      ),
    ).toEqual({ play: true, reason: "played" });
  });

  it("stays silent when the thread is muted ('none')", () => {
    expect(
      decideNotificationSound(
        {
          type: NOTIFICATION_NEW,
          threadKey: "conv-1",
          notification: { type: "message", linkUrl: "/dashboard/messages/conv-1" },
        },
        { ...focusedCtx, threadLevels: { "conv-1": "none" } },
      ),
    ).toEqual({ play: false, reason: "thread-muted" });

    // Also suppresses mentions when muted
    expect(
      decideNotificationSound(
        {
          type: NOTIFICATION_NEW,
          notification: { type: "mention", linkUrl: "/dashboard/messages/project-p1" },
        },
        { ...focusedCtx, threadLevels: { "project-p1": "none" } },
      ),
    ).toEqual({ play: false, reason: "thread-muted" });
  });

  it("stays silent for non-mentions when thread is 'mentions' only, chimes for mentions", () => {
    expect(
      decideNotificationSound(
        {
          type: NOTIFICATION_NEW,
          threadKey: "project-p1",
          notification: { type: "message", linkUrl: "/dashboard/messages/project-p1" },
        },
        { ...focusedCtx, threadLevels: { "project-p1": "mentions" } },
      ),
    ).toEqual({ play: false, reason: "mentions-only" });

    expect(
      decideNotificationSound(
        {
          type: NOTIFICATION_NEW,
          threadKey: "project-p1",
          notification: { type: "mention", linkUrl: "/dashboard/messages/project-p1" },
        },
        { ...focusedCtx, threadLevels: { "project-p1": "mentions" } },
      ),
    ).toEqual({ play: true, reason: "played" });
  });

  it("inherits project-level notification preference for task and board sub-threads", () => {
    expect(
      decideNotificationSound(
        {
          type: NOTIFICATION_NEW,
          threadKey: "task-99",
          notification: {
            type: "message",
            tag: "thread-task-99",
            linkUrl: "/dashboard/projects/p1/tasks/99",
          },
        },
        { ...focusedCtx, threadLevels: { "project-p1": "mentions" } },
      ),
    ).toEqual({ play: false, reason: "mentions-only" });

    expect(
      decideNotificationSound(
        {
          type: NOTIFICATION_NEW,
          threadKey: "board-12",
          notification: {
            type: "mention",
            tag: "thread-board-12",
            linkUrl: "/dashboard/projects/p1/board/12",
          },
        },
        { ...focusedCtx, threadLevels: { "project-p1": "none" } },
      ),
    ).toEqual({ play: false, reason: "thread-muted" });
  });
});

describe("isViewingLink", () => {
  it("matches identical paths and ignores trailing slashes / query strings", () => {
    expect(isViewingLink("/a/b", "/a/b")).toBe(true);
    expect(isViewingLink("/a/b/", "/a/b")).toBe(true);
    expect(isViewingLink("/a/b", "/a/b?x=1")).toBe(true);
  });

  it("handles absolute URLs", () => {
    expect(isViewingLink("/a/b", "https://app.example.com/a/b")).toBe(true);
  });

  it("does not match different paths or parents", () => {
    expect(isViewingLink("/a/b", "/a/c")).toBe(false);
    expect(isViewingLink("/a", "/a/b")).toBe(false);
  });
});
