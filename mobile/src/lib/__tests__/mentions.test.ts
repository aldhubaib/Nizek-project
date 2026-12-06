import { describe, expect, it } from "vitest";
import {
  encodeMentions,
  filterMentionables,
  mentionQueryAt,
  splitMentions,
} from "@/lib/mentions";

describe("encodeMentions", () => {
  it("turns picked plain @Names into server tokens, longest first", () => {
    expect(
      encodeMentions("hi @Ali Hassan and @Ali", [
        { id: "1", name: "Ali" },
        { id: "2", name: "Ali Hassan" },
      ]),
    ).toBe("hi @[Ali Hassan](2) and @[Ali](1)");
  });
});

describe("mentionQueryAt", () => {
  it("returns the query while typing a mention", () => {
    expect(mentionQueryAt("hello @Al", 9)).toEqual({ start: 6, query: "Al" });
  });

  it("returns null after a committed mention with a space", () => {
    expect(mentionQueryAt("hello @Ali ", 11, [{ id: "1", name: "Ali" }])).toBeNull();
  });
});

describe("filterMentionables", () => {
  it("filters by name and caps the list", () => {
    const list = [
      { id: "1", name: "Ali" },
      { id: "2", name: "Sara" },
      { id: "3", name: "Alice" },
    ];
    expect(filterMentionables(list, "al", false).map((m) => m.name)).toEqual(["Ali", "Alice"]);
  });
});

describe("splitMentions", () => {
  it("tints known @Name runs", () => {
    expect(splitMentions("hey @Ali ok", ["Ali"])).toEqual([
      { text: "hey ", mention: false },
      { text: "@Ali", mention: true },
      { text: " ok", mention: false },
    ]);
  });
});
