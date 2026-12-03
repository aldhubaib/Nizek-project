/** How much of the message the inbox reaction line keeps. */
export const REACTION_EXCERPT_MAX = 40;

/** Quoted excerpt, or a stand-in when the message has no text. */
export function reactionExcerpt(text: string): string {
  const flat = text.replace(/\s+/g, " ").trim();
  if (!flat) return "an attachment";
  const cut =
    flat.length > REACTION_EXCERPT_MAX
      ? `${flat.slice(0, REACTION_EXCERPT_MAX).trimEnd()}...`
      : flat;
  return `"${cut}"`;
}

/**
 * The inbox subtitle when a reaction is the latest activity.
 * A 1:1 leaves the name off because the row title is already that person.
 */
export function reactionPreviewLine(input: {
  oneToOne: boolean;
  actorIsViewer: boolean;
  actorName: string;
  emoji: string;
  excerpt: string;
}): string {
  const target = `${input.emoji} to ${input.excerpt}`;
  if (input.actorIsViewer) return `You reacted ${target}`;
  if (input.oneToOne) return `Reacted ${target}`;
  const name = input.actorName.trim() || "Someone";
  return `${name} reacted ${target}`;
}
