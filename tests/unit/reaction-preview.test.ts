import { describe, expect, it } from "vitest";
import { reactionExcerpt, reactionPreviewLine } from "@/lib/reaction-preview";

describe("reaction inbox line", () => {
  const excerpt = reactionExcerpt("بلغت بو عمر، ان شاء الله يتوكل");

  it("quotes and trims a long message", () => {
    expect(reactionExcerpt("  hello   world  ")).toBe('"hello world"');
    expect(reactionExcerpt("x".repeat(50)).endsWith('..."')).toBe(true);
    expect(reactionExcerpt("   ")).toBe("an attachment");
  });

  it("uses the row title in a 1:1, You for yourself, and the name in a group", () => {
    expect(
      reactionPreviewLine({
        oneToOne: true,
        actorIsViewer: false,
        actorName: "مريم نيزك",
        emoji: "👍",
        excerpt,
      }),
    ).toBe(`Reacted 👍 to ${excerpt}`);
    expect(
      reactionPreviewLine({
        oneToOne: true,
        actorIsViewer: true,
        actorName: "Aziz",
        emoji: "👍",
        excerpt,
      }),
    ).toBe(`You reacted 👍 to ${excerpt}`);
    expect(
      reactionPreviewLine({
        oneToOne: false,
        actorIsViewer: false,
        actorName: "Maryam",
        emoji: "👍",
        excerpt,
      }),
    ).toBe(`Maryam reacted 👍 to ${excerpt}`);
  });
});
