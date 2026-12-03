export type DmPerson = { id: string; systemRole: string };

/**
 * Who may open a 1:1.
 * Clients are never in a DM, on either side.
 * Admins may message any other staff member.
 * Everyone else may message only staff they share a project with.
 * Returns the refusal, or null when the pair is allowed.
 */
export function directMessageBlock(
  actor: DmPerson,
  other: DmPerson,
  sharesProject: boolean,
): string | null {
  if (actor.systemRole === "CLIENT" || other.systemRole === "CLIENT") {
    return "Clients can't be in a direct message";
  }
  if (actor.id === other.id) return "You can't message yourself";
  if (actor.systemRole === "ADMIN" || sharesProject) return null;
  return "You can only message teammates from your projects";
}
