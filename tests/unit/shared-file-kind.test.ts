import { describe, expect, it } from "vitest";
import { isSharedVideo, linksFromMessages, sharedFileKind } from "@/lib/mobile/shared-file-kind";

describe("sharedFileKind", () => {
  it("puts photos and videos in media, including extension-only names", () => {
    expect(sharedFileKind({ mimeType: "image/jpeg", filename: "a.jpg" })).toBe("media");
    expect(sharedFileKind({ mimeType: null, filename: "scan.HEIC" })).toBe("media");
    expect(sharedFileKind({ mimeType: "video/mp4", filename: "clip.mp4" })).toBe("media");
    expect(sharedFileKind({ mimeType: "application/octet-stream", filename: "clip.mov" })).toBe("media");
    expect(isSharedVideo({ mimeType: "video/mp4", filename: "clip.mp4" })).toBe(true);
    expect(isSharedVideo({ mimeType: "image/jpeg", filename: "a.jpg" })).toBe(false);
  });

  it("keeps voice notes and other audio out of media and docs", () => {
    expect(sharedFileKind({ mimeType: "audio/mp4", filename: "Voice message.m4a" })).toBe("audio");
    expect(sharedFileKind({ mimeType: null, filename: "note.mp3" })).toBe("audio");
  });

  it("treats everything else as a document", () => {
    expect(sharedFileKind({ mimeType: "application/pdf", filename: "brief.pdf" })).toBe("docs");
    expect(sharedFileKind({ mimeType: null, filename: "notes.txt" })).toBe("docs");
  });
});

describe("linksFromMessages", () => {
  it("pulls http(s) urls in message order and drops trailing punctuation", () => {
    const links = linksFromMessages([
      {
        id: "m1",
        body: "See https://example.com/a, and http://files.example.com/b.",
        createdAt: "2026-01-02T00:00:00.000Z",
      },
      { id: "m2", body: "no link here", createdAt: "2026-01-01T00:00:00.000Z" },
    ]);
    expect(links.map((link) => link.url)).toEqual([
      "https://example.com/a",
      "http://files.example.com/b",
    ]);
    expect(links[0]).toMatchObject({
      messageId: "m1",
      host: "example.com",
      createdAt: "2026-01-02T00:00:00.000Z",
    });
    expect(links[1].host).toBe("files.example.com");
  });
});
