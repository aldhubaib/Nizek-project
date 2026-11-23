import { describe, expect, it } from "vitest";
import { forwardPayloadOf } from "@/features/thread/forward-payload";
import type { Message } from "@/lib/types";

function msg(partial: Partial<Message>): Message {
  return {
    id: "m1",
    authorId: "u1",
    authorName: "Ada",
    authorImageUrl: null,
    body: "hello",
    createdAt: "2026-01-01T00:00:00.000Z",
    replyToId: "old-reply",
    attachments: [],
    reactions: [{ emoji: "👍", memberIds: ["u1"] }],
    kind: "message",
    task: { id: "t1", projectId: "p1", number: 1, title: "Task" },
    mentions: ["u2"],
    important: true,
    ...partial,
  };
}

describe("forwardPayloadOf", () => {
  it("keeps text and attachment refs and strips reply/task/mention metadata", () => {
    const payload = forwardPayloadOf(
      msg({
        body: "  see this  ",
        attachments: [
          {
            id: "a1",
            name: "photo.jpg",
            url: "https://cdn.example/photo.jpg",
            contentType: "image/jpeg",
            sizeBytes: 12,
            isImage: true,
          },
        ],
      }),
    );
    expect(payload).toEqual({
      body: "see this",
      attachments: [
        {
          filename: "photo.jpg",
          url: "https://cdn.example/photo.jpg",
          mimeType: "image/jpeg",
          fileSize: 12,
          durationMs: null,
          waveform: null,
        },
      ],
    });
  });

  it("rejects system cards and empty payloads", () => {
    expect(forwardPayloadOf(msg({ kind: "card", body: "" }))).toBeNull();
    expect(forwardPayloadOf(msg({ body: "   ", attachments: [] }))).toBeNull();
  });
});
