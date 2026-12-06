import type { Attachment, AttachmentInput, Message } from "@/lib/types";

export type ForwardPayload = {
  body: string;
  attachments: AttachmentInput[];
};

/**
 * Build an idempotent send payload for forwarding. Strips replyTo, mentions,
 * reactions, task refs, and card kind — only plain text + attachment refs.
 */
export function forwardPayloadOf(message: Message): ForwardPayload | null {
  if (message.kind !== "message") return null;
  const body = message.body.trim();
  const attachments = message.attachments.map(toAttachmentInput);
  if (!body && attachments.length === 0) return null;
  return { body, attachments };
}

export function toAttachmentInput(attachment: Attachment): AttachmentInput {
  return {
    filename: attachment.name,
    url: attachment.url,
    mimeType: attachment.contentType,
    fileSize: attachment.sizeBytes,
    durationMs: attachment.durationMs ?? null,
    waveform: attachment.waveform ?? null,
  };
}
