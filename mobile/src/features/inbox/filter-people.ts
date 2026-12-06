import type { Person } from "@/lib/types";

/** Case-insensitive name/email filter for the New DM picker and Search. */
export function filterPeople(people: Person[], query: string): Person[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return people;
  return people.filter(
    (person) =>
      person.name.toLowerCase().includes(needle) || person.email.toLowerCase().includes(needle),
  );
}
