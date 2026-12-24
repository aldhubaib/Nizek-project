import { describe, expect, it } from "vitest";
import { nextSprintName } from "../../src/lib/sprint-status";
import {
  ALL_MENTION_TOKEN,
  resolveParticipantMentionIds,
} from "../../src/lib/mentions";

describe("nextSprintName", () => {
  it("starts at Sprint 1 when no sprints exist", () => {
    expect(nextSprintName([])).toBe("Sprint 1");
  });

  it("increments past the highest existing sprint number regardless of order", () => {
    expect(nextSprintName(["Sprint 1", "Sprint 4", "Sprint 2"])).toBe("Sprint 5");
  });

  it("handles suffixes, hash prefixes, and case differences", () => {
    expect(nextSprintName(["sprint 3", "Sprint #7 - Payments", "Kickoff"])).toBe(
      "Sprint 8",
    );
  });
});

describe("resolveParticipantMentionIds", () => {
  const participants = ["u1", "u2", "u3"];

  it("expands @all to every group participant when allowAll is true", () => {
    expect(
      resolveParticipantMentionIds(`Heads up ${ALL_MENTION_TOKEN}`, participants, true),
    ).toEqual(["u1", "u2", "u3"]);
  });

  it("ignores @all when allowAll is false while keeping valid individual mentions", () => {
    expect(
      resolveParticipantMentionIds(
        `Ping ${ALL_MENTION_TOKEN} and @[Sara](u2)`,
        participants,
        false,
      ),
    ).toEqual(["u2"]);
  });

  it("drops mention ids that are not participants in the conversation", () => {
    expect(
      resolveParticipantMentionIds(
        "Hey @[Sara](u2) and @[Outsider](u99)",
        participants,
        true,
      ),
    ).toEqual(["u2"]);
  });
});
