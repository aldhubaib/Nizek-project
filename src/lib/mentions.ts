// Mention markup shared with the panel: the server stores `@[Name](id)` and
// hands back plain "@Name" in message bodies plus the list of mentioned names.

export const ALL_MENTION_ID = "__all__";
export const ALL_MENTION_NAME = "all";

export type Mentionable = { id: string; name: string };

/**
 * The composer keeps plain text ("hi @Ali") and remembers which names were
 * picked. On send, every picked name is turned back into the server token.
 * Longer names first so "Ali Hassan" is not split by "Ali".
 */
export function encodeMentions(text: string, picked: Mentionable[]): string {
  if (picked.length === 0) return text;
  const sorted = [...picked].sort((a, b) => b.name.length - a.name.length);
  let out = text;
  for (const m of sorted) {
    const token = `@[${m.name}](${m.id})`;
    const pattern = new RegExp(`@${escapeRegExp(m.name)}(?![\\w])`, "g");
    out = out.replace(pattern, token);
  }
  return out;
}

/**
 * "…some text @Al|" → "Al" when the caret sits in a mention being typed.
 * Ignores mentions that were already picked (`@Name `) so the menu closes
 * immediately once a suggestion is committed.
 */
export function mentionQueryAt(
  text: string,
  caret: number,
  picked: readonly Mentionable[] = [],
): { start: number; query: string } | null {
  const upto = text.slice(0, caret);
  const at = upto.lastIndexOf("@");
  if (at === -1) return null;
  if (at > 0 && !/\s/.test(upto[at - 1])) return null;
  const query = upto.slice(at + 1);
  if (/[\n]/.test(query)) return null;
  if (query.length > 30) return null;
  if (picked.some((m) => query.startsWith(`${m.name} `))) return null;
  return { start: at, query };
}

export function filterMentionables(list: Mentionable[], query: string, includeAll: boolean): Mentionable[] {
  const q = query.trim().toLowerCase();
  const all: Mentionable = { id: ALL_MENTION_ID, name: ALL_MENTION_NAME };
  const pool = includeAll ? [all, ...list] : list;
  if (!q) return pool.slice(0, 8);
  return pool.filter((m) => m.name.toLowerCase().includes(q)).slice(0, 8);
}

/** Match existing display mention names back to mentionables when editing a message. */
export function resolveExistingMentions(
  names: readonly string[],
  mentionables: readonly Mentionable[],
  includeAll: boolean,
): Mentionable[] {
  if (names.length === 0) return [];
  const byLower = new Map<string, Mentionable>();
  if (includeAll) byLower.set(ALL_MENTION_NAME.toLowerCase(), { id: ALL_MENTION_ID, name: ALL_MENTION_NAME });
  for (const m of mentionables) {
    byLower.set(m.name.toLowerCase(), m);
  }
  const seen = new Set<string>();
  const resolved: Mentionable[] = [];
  for (const name of names) {
    const match = byLower.get(name.toLowerCase());
    if (match && !seen.has(match.id)) {
      seen.add(match.id);
      resolved.push(match);
    }
  }
  return resolved;
}

/**
 * Split a display body into text and "@Name" runs so the bubble can tint the
 * names it knows were mentions (the server lists them in `mentions`).
 */
export function splitMentions(body: string, mentions: string[]): { text: string; mention: boolean }[] {
  if (mentions.length === 0) return [{ text: body, mention: false }];
  const names = [...new Set(mentions)].sort((a, b) => b.length - a.length);
  const re = new RegExp(`@(${names.map(escapeRegExp).join("|")})(?![\\w])`, "g");
  const out: { text: string; mention: boolean }[] = [];
  let last = 0;
  for (const match of body.matchAll(re)) {
    const idx = match.index ?? 0;
    if (idx > last) out.push({ text: body.slice(last, idx), mention: false });
    out.push({ text: match[0], mention: true });
    last = idx + match[0].length;
  }
  if (last < body.length) out.push({ text: body.slice(last), mention: false });
  return out;
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
