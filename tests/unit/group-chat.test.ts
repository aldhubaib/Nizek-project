import { describe, expect, it } from "vitest";
import {
  canManageGroupChat,
  formatGroupArchivedActivity,
  formatGroupAvatarActivity,
  formatGroupCreatedActivity,
  formatGroupMemberRemovedActivity,
  formatGroupMembersAddedActivity,
  formatGroupRenamedActivity,
  GROUP_TITLE_MAX_LENGTH,
  normalizeGroupAvatarUrl,
  normalizeGroupTitle,
  normalizeInitialGroupMemberIds,
} from "@/lib/group-chat";

describe("group-chat helpers", () => {
  it("allows only system-wide ADMIN to manage groups", () => {
    expect(canManageGroupChat({ systemRole: "ADMIN" })).toBe(true);
    expect(canManageGroupChat({ systemRole: "PM" })).toBe(false);
    expect(canManageGroupChat({ systemRole: "TECH_LEAD" })).toBe(false);
    expect(canManageGroupChat({ systemRole: "DEVELOPER" })).toBe(false);
    expect(canManageGroupChat({ systemRole: "CLIENT" })).toBe(false);
    expect(canManageGroupChat(null)).toBe(false);
  });

  it("normalizes and validates group titles", () => {
    expect(normalizeGroupTitle("  Leadership   Team  ")).toBe("Leadership Team");
    expect(() => normalizeGroupTitle("   ")).toThrow("Group name is required");
    expect(() => normalizeGroupTitle("a".repeat(GROUP_TITLE_MAX_LENGTH + 1))).toThrow(
      `${GROUP_TITLE_MAX_LENGTH} characters or less`,
    );
  });

  it("validates optional group avatar URLs", () => {
    expect(normalizeGroupAvatarUrl(null)).toBeNull();
    expect(normalizeGroupAvatarUrl("   ")).toBeNull();
    expect(normalizeGroupAvatarUrl("https://cdn.example.com/group.png")).toBe(
      "https://cdn.example.com/group.png",
    );
    expect(() => normalizeGroupAvatarUrl("javascript:alert(1)")).toThrow("Invalid photo URL");
    expect(() => normalizeGroupAvatarUrl("not-a-url")).toThrow("Invalid photo URL");
  });

  it("deduplicates initial member IDs and requires at least one other member", () => {
    expect(normalizeInitialGroupMemberIds("admin-1", ["u2", "admin-1", "u2", "u3"])).toEqual([
      "u2",
      "u3",
    ]);
    expect(() => normalizeInitialGroupMemberIds("admin-1", ["admin-1"])).toThrow(
      "Select at least one other member",
    );
    expect(() => normalizeInitialGroupMemberIds("admin-1", [])).toThrow(
      "Select at least one other member",
    );
  });

  it("formats group activity messages", () => {
    expect(formatGroupCreatedActivity("Aziz", "Leadership")).toBe('Aziz created "Leadership"');
    expect(formatGroupRenamedActivity("Aziz", "Execs")).toBe('Aziz renamed the group to "Execs"');
    expect(formatGroupAvatarActivity("Aziz", false)).toBe("Aziz updated the group photo");
    expect(formatGroupAvatarActivity("Aziz", true)).toBe("Aziz removed the group photo");
    expect(formatGroupMembersAddedActivity("Aziz", ["Lulwah"])).toBe("Aziz added Lulwah");
    expect(formatGroupMembersAddedActivity("Aziz", ["Lulwah", "Omar"])).toBe(
      "Aziz added Lulwah and Omar",
    );
    expect(formatGroupMembersAddedActivity("Aziz", ["Lulwah", "Omar", "Sara"])).toBe(
      "Aziz added Lulwah, Omar, and Sara",
    );
    expect(formatGroupMemberRemovedActivity("Aziz", "Omar", false)).toBe("Aziz removed Omar");
    expect(formatGroupMemberRemovedActivity("Aziz", "Aziz", true)).toBe("Aziz left the group");
    expect(formatGroupArchivedActivity("Aziz", true)).toBe("Aziz archived the group");
    expect(formatGroupArchivedActivity("Aziz", false)).toBe("Aziz unarchived the group");
  });
});
