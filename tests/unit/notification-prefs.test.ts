// Preference / per-thread level filtering — decides who gets a notification
// row, a push, and therefore a sound. Server-enforced in notify.ts.

import { describe, expect, it } from "vitest";
import {
  DEFAULT_PREFERENCES,
  defaultThreadLevel,
  effectiveThreadLevel,
  filterRecipientsByPreferences,
  isThreadNotificationLevel,
  mergeThreadLevels,
  typeAllowedByPreferences,
  type PreferenceFlags,
  type ThreadNotificationLevel,
} from "@/lib/notification-prefs";

const prefs = (overrides: Partial<PreferenceFlags>): PreferenceFlags => ({
  ...DEFAULT_PREFERENCES,
  ...overrides,
});

const levels = (entries: Record<string, ThreadNotificationLevel>) =>
  new Map(Object.entries(entries));

describe("typeAllowedByPreferences", () => {
  it("maps each type to its flag", () => {
    expect(typeAllowedByPreferences("message", prefs({ notifyMessages: false }))).toBe(false);
    expect(typeAllowedByPreferences("mention", prefs({ notifyMentions: false }))).toBe(false);
    expect(typeAllowedByPreferences("rejection", prefs({ notifyRejections: false }))).toBe(false);
    expect(typeAllowedByPreferences("deadline", prefs({ notifyDeadlines: false }))).toBe(false);
  });

  it("never drops unknown types (fail open)", () => {
    expect(
      typeAllowedByPreferences(
        "test",
        prefs({
          notifyMessages: false,
          notifyMentions: false,
          notifyRejections: false,
          notifyDeadlines: false,
        }),
      ),
    ).toBe(true);
  });
});

describe("thread levels", () => {
  it("defaults every thread to every message", () => {
    expect(defaultThreadLevel("conv-1")).toBe("all");
    expect(defaultThreadLevel("project-1")).toBe("all");
    expect(defaultThreadLevel("task-1")).toBe("all");
    expect(defaultThreadLevel(null)).toBe("all");
  });

  it("a stored choice wins over the default", () => {
    expect(effectiveThreadLevel("project-1", "all")).toBe("all");
    expect(effectiveThreadLevel("conv-1", "none")).toBe("none");
    expect(effectiveThreadLevel("conv-1", null)).toBe("all");
  });

  it("validates level strings", () => {
    expect(isThreadNotificationLevel("all")).toBe(true);
    expect(isThreadNotificationLevel("mentions")).toBe(true);
    expect(isThreadNotificationLevel("none")).toBe(true);
    expect(isThreadNotificationLevel("muted")).toBe(false);
    expect(isThreadNotificationLevel(null)).toBe(false);
  });
});

describe("filterRecipientsByPreferences", () => {
  it("keeps everyone in a conversation with no stored rows", () => {
    const out = filterRecipientsByPreferences({
      recipientIds: ["a", "b", "c"],
      type: "message",
      threadKey: "conv-1",
      prefsByUser: new Map(),
    });
    expect(out).toEqual(["a", "b", "c"]);
  });

  it("drops users who turned the type off", () => {
    const out = filterRecipientsByPreferences({
      recipientIds: ["a", "b"],
      type: "mention",
      prefsByUser: new Map([["a", prefs({ notifyMentions: false })]]),
    });
    expect(out).toEqual(["b"]);
  });

  it("level none silences the person (levels are loaded per thread by the caller)", () => {
    const out = filterRecipientsByPreferences({
      recipientIds: ["a", "b"],
      type: "message",
      threadKey: "conv-1",
      prefsByUser: new Map(),
      levelsByUser: levels({ a: "none" }),
    });
    expect(out).toEqual(["b"]);
    // No stored level for this thread → the default applies again.
    const other = filterRecipientsByPreferences({
      recipientIds: ["a"],
      type: "message",
      threadKey: "conv-2",
      prefsByUser: new Map(),
      levelsByUser: new Map(),
    });
    expect(other).toEqual(["a"]);
  });

  it("a project thread with no stored choice notifies everyone", () => {
    const out = filterRecipientsByPreferences({
      recipientIds: ["mentioned", "quiet"],
      type: "message",
      threadKey: "project-1",
      prefsByUser: new Map(),
      mentionedIds: ["mentioned"],
    });
    expect(out).toEqual(["mentioned", "quiet"]);
  });

  it("mentions only keeps the named person, on a project thread and for a rejection", () => {
    const project = filterRecipientsByPreferences({
      recipientIds: ["mentioned", "quiet"],
      type: "mention",
      threadKey: "project-1",
      prefsByUser: new Map(),
      levelsByUser: levels({ mentioned: "mentions", quiet: "mentions" }),
      mentionedIds: ["mentioned"],
    });
    expect(project).toEqual(["mentioned"]);
    const rejection = filterRecipientsByPreferences({
      recipientIds: ["named", "other"],
      type: "rejection",
      threadKey: "task-3",
      prefsByUser: new Map(),
      levelsByUser: levels({ named: "mentions", other: "mentions" }),
      mentionedIds: ["named"],
    });
    expect(rejection).toEqual(["named"]);
  });

  it("a member who chose every message gets unmentioned project messages", () => {
    const out = filterRecipientsByPreferences({
      recipientIds: ["eager", "quiet"],
      type: "message",
      threadKey: "project-1",
      prefsByUser: new Map(),
      levelsByUser: levels({ eager: "all", quiet: "mentions" }),
      mentionedIds: [],
    });
    expect(out).toEqual(["eager"]);
  });

  it("a member who chose mentions only in a group skips plain messages", () => {
    const plain = filterRecipientsByPreferences({
      recipientIds: ["picky", "normal"],
      type: "message",
      threadKey: "conv-9",
      prefsByUser: new Map(),
      levelsByUser: levels({ picky: "mentions" }),
      mentionedIds: [],
    });
    expect(plain).toEqual(["normal"]);
    const named = filterRecipientsByPreferences({
      recipientIds: ["picky", "normal"],
      type: "message",
      threadKey: "conv-9",
      prefsByUser: new Map(),
      levelsByUser: levels({ picky: "mentions" }),
      mentionedIds: ["picky"],
    });
    expect(named).toEqual(["picky", "normal"]);
  });

  it("none beats a mention", () => {
    const out = filterRecipientsByPreferences({
      recipientIds: ["a"],
      type: "mention",
      threadKey: "task-3",
      prefsByUser: new Map(),
      levelsByUser: levels({ a: "none" }),
      mentionedIds: ["a"],
    });
    expect(out).toEqual([]);
  });

  it("ignores levels when the event has no thread (deadlines)", () => {
    const out = filterRecipientsByPreferences({
      recipientIds: ["a"],
      type: "deadline",
      threadKey: null,
      prefsByUser: new Map(),
      levelsByUser: levels({ a: "none" }),
    });
    expect(out).toEqual(["a"]);
  });

  it("combines type toggles and levels", () => {
    const out = filterRecipientsByPreferences({
      recipientIds: ["off-type", "silenced", "both", "clean"],
      type: "message",
      threadKey: "conv-9",
      prefsByUser: new Map([
        ["off-type", prefs({ notifyMessages: false })],
        ["both", prefs({ notifyMessages: false })],
      ]),
      levelsByUser: levels({ silenced: "none", both: "none" }),
    });
    expect(out).toEqual(["clean"]);
  });

  it("inherits parent project level for task sub-threads when no task level is set", () => {
    const merged = mergeThreadLevels(
      levels({ overrideAll: "all" }),
      levels({ mentionsOnly: "mentions", muted: "none", overrideAll: "mentions" }),
    );
    const powMessage = filterRecipientsByPreferences({
      recipientIds: ["mentionsOnly", "muted", "overrideAll", "defaultAll"],
      type: "message",
      threadKey: "task-42",
      prefsByUser: new Map(),
      levelsByUser: merged,
      mentionedIds: [],
    });
    expect(powMessage).toEqual(["overrideAll", "defaultAll"]);

    const mentionedInTask = filterRecipientsByPreferences({
      recipientIds: ["mentionsOnly", "muted"],
      type: "message",
      threadKey: "task-42",
      prefsByUser: new Map(),
      levelsByUser: merged,
      mentionedIds: ["mentionsOnly", "muted"],
    });
    expect(mentionedInTask).toEqual(["mentionsOnly"]);
  });
});
