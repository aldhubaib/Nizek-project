export const GROUP_CONVERSATION_KIND = "group" as const;
export const GROUP_ACTIVITY_KIND = "group_activity" as const;
export const GROUP_TITLE_MAX_LENGTH = 80;

type MaybeUser = { systemRole: string } | null | undefined;

/** Only system-wide Admins can create and manage standalone group chats. */
export function canManageGroupChat(user: MaybeUser): boolean {
  return user?.systemRole === "ADMIN";
}

export function normalizeGroupTitle(raw: string): string {
  const title = raw.trim().replace(/\s+/g, " ");
  if (!title) {
    throw new Error("Group name is required");
  }
  if (title.length > GROUP_TITLE_MAX_LENGTH) {
    throw new Error(`Group name must be ${GROUP_TITLE_MAX_LENGTH} characters or less`);
  }
  return title;
}

export function normalizeGroupAvatarUrl(raw: string | null | undefined): string | null {
  if (raw == null) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
      throw new Error("Invalid photo URL");
    }
    return parsed.toString();
  } catch {
    throw new Error("Invalid photo URL");
  }
}

/**
 * Deduplicates requested member IDs, excludes the creator (who is auto-added),
 * and requires at least 1 other member (2+ total participants).
 */
export function normalizeInitialGroupMemberIds(
  creatorId: string,
  memberIds: readonly string[],
): string[] {
  const uniqueOthers: string[] = [];
  const seen = new Set<string>([creatorId]);
  for (const raw of memberIds) {
    const id = typeof raw === "string" ? raw.trim() : "";
    if (!id || seen.has(id)) continue;
    seen.add(id);
    uniqueOthers.push(id);
  }
  if (uniqueOthers.length < 1) {
    throw new Error("Select at least one other member");
  }
  return uniqueOthers;
}

function actorLabel(name: string): string {
  return name.trim() || "Someone";
}

function joinNames(names: readonly string[]): string {
  const clean = names.map((n) => n.trim()).filter(Boolean);
  if (clean.length === 0) return "a member";
  if (clean.length === 1) return clean[0]!;
  if (clean.length === 2) return `${clean[0]} and ${clean[1]}`;
  return `${clean.slice(0, -1).join(", ")}, and ${clean[clean.length - 1]}`;
}

export function formatGroupCreatedActivity(actorName: string, title: string): string {
  return `${actorLabel(actorName)} created "${title.trim()}"`;
}

export function formatGroupRenamedActivity(actorName: string, title: string): string {
  return `${actorLabel(actorName)} renamed the group to "${title.trim()}"`;
}

export function formatGroupAvatarActivity(actorName: string, removed: boolean): string {
  return removed
    ? `${actorLabel(actorName)} removed the group photo`
    : `${actorLabel(actorName)} updated the group photo`;
}

export function formatGroupMembersAddedActivity(
  actorName: string,
  names: readonly string[],
): string {
  return `${actorLabel(actorName)} added ${joinNames(names)}`;
}

export function formatGroupMemberRemovedActivity(
  actorName: string,
  targetName: string,
  isSelf: boolean,
): string {
  if (isSelf) return `${actorLabel(actorName)} left the group`;
  return `${actorLabel(actorName)} removed ${actorLabel(targetName)}`;
}

export function formatGroupArchivedActivity(
  actorName: string,
  archived: boolean,
): string {
  return archived
    ? `${actorLabel(actorName)} archived the group`
    : `${actorLabel(actorName)} unarchived the group`;
}
