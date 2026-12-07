import { describe, expect, it } from "vitest";
import { shouldShowForegroundPush, threadIdForPush } from "./push-policy";

describe("threadIdForPush", () => {
  it("routes PoW and task URLs to the project chat instead of an isolated task thread", () => {
    expect(
      threadIdForPush({
        url: "/dashboard/projects/proj_abc/tasks/task_123",
      }),
    ).toBe("project-proj_abc");

    expect(
      threadIdForPush({
        threadId: "task-task_123",
        url: "/dashboard/projects/proj_abc/tasks/task_123",
      }),
    ).toBe("project-proj_abc");
  });

  it("keeps direct project and conversation threadIds intact", () => {
    expect(threadIdForPush({ threadId: "project-proj_abc" })).toBe("project-proj_abc");
    expect(threadIdForPush({ threadId: "conv-conv_99" })).toBe("conv-conv_99");
    expect(threadIdForPush({ url: "/dashboard/messages/conv-conv_99" })).toBe("conv-conv_99");
  });
});

describe("shouldShowForegroundPush", () => {
  it("suppresses banners for muted threads", () => {
    expect(
      shouldShowForegroundPush({
        data: { threadId: "project-p1", type: "mention" },
        activeThreadId: null,
        threadLevel: "none",
      }),
    ).toEqual({ banner: false, badge: false });
  });

  it("suppresses non-mention banners in mentions-only threads, but allows mentions", () => {
    expect(
      shouldShowForegroundPush({
        data: { threadId: "project-p1", type: "message" },
        activeThreadId: null,
        threadLevel: "mentions",
      }),
    ).toEqual({ banner: false, badge: false });

    expect(
      shouldShowForegroundPush({
        data: { threadId: "project-p1", type: "mention" },
        activeThreadId: null,
        threadLevel: "mentions",
      }),
    ).toEqual({ banner: true, badge: true });
  });

  it("suppresses banners for the thread currently open on screen", () => {
    expect(
      shouldShowForegroundPush({
        data: { threadId: "conv-1", type: "message" },
        activeThreadId: "conv-1",
        threadLevel: "all",
      }),
    ).toEqual({ banner: false, badge: false });
  });
});
