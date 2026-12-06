/** Keep in step with Nizek-project/src/lib/reaction-preview.ts. */
const REACTION_EXCERPT_MAX = 40;

export function reactionExcerpt(text: string): string {
  const flat = text.replace(/\s+/g, " ").trim();
  if (!flat) return "an attachment";
  const cut =
    flat.length > REACTION_EXCERPT_MAX
      ? `${flat.slice(0, REACTION_EXCERPT_MAX).trimEnd()}...`
      : flat;
  return `"${cut}"`;
}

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
