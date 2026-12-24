import { describe, expect, it } from "vitest";
import {
  buildInboxChips,
  countUnreadChats,
  isDirectMessage,
  matchesInboxFilter,
  threadNeedsAttention,
  type InboxFilterableThread,
} from "../../src/lib/inbox-filters";

function makeThread(
  partial: Partial<InboxFilterableThread> = {},
): InboxFilterableThread {
  return {
    kind: "direct",
    unread: 0,
    ...partial,
  };
}

describe("isDirectMessage", () => {
  it("returns true only for one-to-one direct messages", () => {
    expect(isDirectMessage(makeThread({ kind: "direct", oneToOne: true }))).toBe(true);
    expect(isDirectMessage(makeThread({ kind: "direct" }))).toBe(false);
    expect(isDirectMessage(makeThread({ kind: "direct", noteComment: true }))).toBe(false);
    expect(isDirectMessage(makeThread({ kind: "project" }))).toBe(false);
  });
});

describe("threadNeedsAttention", () => {
  it("counts positive unread or manual markedUnread", () => {
    expect(threadNeedsAttention({ unread: 0 })).toBe(false);
    expect(threadNeedsAttention({ unread: 0, markedUnread: false })).toBe(false);
    expect(threadNeedsAttention({ unread: 3 })).toBe(true);
    expect(threadNeedsAttention({ unread: 0, markedUnread: true })).toBe(true);
  });
});

describe("matchesInboxFilter", () => {
  const project = makeThread({ kind: "project" });
  const group = makeThread({ kind: "group" });
  const client = makeThread({ kind: "client" });
  const dm = makeThread({ kind: "direct", oneToOne: true });
  const taskComment = makeThread({ kind: "direct" });
  const noteComment = makeThread({ kind: "direct", noteComment: true });
  const announcements = makeThread({ kind: "announcements" });

  it("excludes note comments from every filter", () => {
    expect(matchesInboxFilter(noteComment, "all")).toBe(false);
    expect(matchesInboxFilter(noteComment, "direct")).toBe(false);
    expect(matchesInboxFilter(noteComment, "project")).toBe(false);
    expect(matchesInboxFilter(noteComment, "client")).toBe(false);
  });

  it("keeps task comments in All but out of DMs", () => {
    expect(matchesInboxFilter(taskComment, "all")).toBe(true);
    expect(matchesInboxFilter(taskComment, "direct")).toBe(false);
  });

  it("matches each category strictly", () => {
    expect(matchesInboxFilter(project, "project")).toBe(true);
    expect(matchesInboxFilter(project, "client")).toBe(false);
    expect(matchesInboxFilter(group, "group")).toBe(true);
    expect(matchesInboxFilter(group, "direct")).toBe(false);
    expect(matchesInboxFilter(client, "client")).toBe(true);
    expect(matchesInboxFilter(dm, "direct")).toBe(true);
    expect(matchesInboxFilter(announcements, "all")).toBe(true);
    expect(matchesInboxFilter(announcements, "project")).toBe(false);
  });
});

describe("countUnreadChats & buildInboxChips", () => {
  it("counts unread chats (not messages), includes markedUnread, and ignores note comments", () => {
    const threads: InboxFilterableThread[] = [
      makeThread({ kind: "project", unread: 5 }),
      makeThread({ kind: "project", unread: 0, markedUnread: true }),
      makeThread({ kind: "project", unread: 0 }),
      makeThread({ kind: "group", unread: 1 }),
      makeThread({ kind: "client", unread: 2 }),
      makeThread({ kind: "direct", oneToOne: true, unread: 4 }),
      makeThread({ kind: "direct", unread: 3 }), // task comment: stays out of DMs
      makeThread({ kind: "direct", noteComment: true, unread: 7 }), // note comment: ignored
    ];

    expect(countUnreadChats(threads, (t) => t.kind === "project")).toBe(2);
    expect(buildInboxChips(threads)).toEqual([
      { id: "all", label: "All" },
      { id: "project", label: "Projects", count: 2 },
      { id: "group", label: "Groups", count: 1 },
      { id: "client", label: "Clients", count: 1 },
      { id: "direct", label: "DMs", count: 1 },
    ]);
  });

  it("omits zero counts on chips", () => {
    const threads: InboxFilterableThread[] = [
      makeThread({ kind: "project", unread: 0 }),
      makeThread({ kind: "group", unread: 0 }),
      makeThread({ kind: "client", unread: 0 }),
      makeThread({ kind: "direct", oneToOne: true, unread: 0 }),
    ];

    expect(buildInboxChips(threads)).toEqual([
      { id: "all", label: "All" },
      { id: "project", label: "Projects", count: undefined },
      { id: "group", label: "Groups", count: undefined },
      { id: "client", label: "Clients", count: undefined },
      { id: "direct", label: "DMs", count: undefined },
    ]);
  });

  it("omits the Groups chip when the user is not in any group chats", () => {
    const threads: InboxFilterableThread[] = [
      makeThread({ kind: "project", unread: 1 }),
      makeThread({ kind: "client", unread: 0 }),
      makeThread({ kind: "direct", oneToOne: true, unread: 2 }),
    ];

    expect(buildInboxChips(threads)).toEqual([
      { id: "all", label: "All" },
      { id: "project", label: "Projects", count: 1 },
      { id: "client", label: "Clients", count: undefined },
      { id: "direct", label: "DMs", count: 1 },
    ]);
  });
});
