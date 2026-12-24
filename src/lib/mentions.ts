/** Token id for @all — expanded server-side to every project member or group participant. */
export const ALL_MENTION_ID = "__all__";

export const ALL_MENTION_NAME = "all";

export const ALL_MENTION_TOKEN = `@[${ALL_MENTION_NAME}](${ALL_MENTION_ID})`;

/** Match a typed @all mention (not part of an email). */
export const ALL_MENTION_TEXT_RE = /@all\b/g;

/**
 * Resolve mention tokens (`@[Name](id)`) against a fixed participant list.
 * When `allowAll` is true, `@[all](__all__)` expands to every participant id.
 */
export function resolveParticipantMentionIds(
  body: string,
  participantIds: readonly string[],
  allowAll = true,
): string[] {
  const allowed = new Set(participantIds);
  const raw = body.match(/@\[([^\]]+)\]\(([^)]+)\)/g) ?? [];
  const ids = new Set<string>();
  for (const token of raw) {
    const m = /@\[([^\]]+)\]\(([^)]+)\)/.exec(token);
    if (!m) continue;
    if (m[2] === ALL_MENTION_ID) {
      if (allowAll) {
        for (const id of allowed) ids.add(id);
      }
    } else if (allowed.has(m[2])) {
      ids.add(m[2]);
    }
  }
  return [...ids];
}
