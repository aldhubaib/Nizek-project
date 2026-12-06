import { describe, expect, it } from "vitest";
import { nextRecentList, type SearchRecent } from "@/features/search/recents";

describe("nextRecentList", () => {
  it("puts a person at the front and dedupes by kind+id", () => {
    const prev: SearchRecent[] = [
      { kind: "chat", id: "c1" },
      { kind: "person", id: "p1" },
    ];
    expect(nextRecentList(prev, { kind: "person", id: "p1" })).toEqual([
      { kind: "person", id: "p1" },
      { kind: "chat", id: "c1" },
    ]);
  });

  it("keeps person and chat ids distinct when they collide as strings", () => {
    const prev: SearchRecent[] = [{ kind: "chat", id: "same" }];
    expect(nextRecentList(prev, { kind: "person", id: "same" })).toEqual([
      { kind: "person", id: "same" },
      { kind: "chat", id: "same" },
    ]);
  });
});
