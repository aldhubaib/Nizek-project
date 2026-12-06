import { describe, expect, it } from "vitest";
import { filterPeople } from "@/features/inbox/filter-people";
import type { Person } from "@/lib/types";

const people: Person[] = [
  { id: "1", name: "Ada Lovelace", email: "ada@nizek.com", imageUrl: null },
  { id: "2", name: "Grace Hopper", email: "grace@example.com", imageUrl: null },
];

describe("filterPeople", () => {
  it("returns everyone when the query is blank", () => {
    expect(filterPeople(people, "  ")).toEqual(people);
  });

  it("matches name or email case-insensitively", () => {
    expect(filterPeople(people, "ada")).toEqual([people[0]]);
    expect(filterPeople(people, "EXAMPLE")).toEqual([people[1]]);
  });
});
