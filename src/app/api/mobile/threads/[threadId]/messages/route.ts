import type { NextRequest } from "next/server";
import { getThreadMessages, sendMessage } from "@/actions/messages";
import { requireUser } from "@/lib/auth";
import { mobileRoute, parseThreadId, readJson, unwrap } from "@/lib/mobile/route";

export const runtime = "nodejs";

type Params = { threadId: string };

/** GET ?cursor=<messageId> → the page of older messages before that id. */
export const GET = mobileRoute<Params>(async (req: NextRequest, { threadId }) => {
  const cursorId = req.nextUrl.searchParams.get("cursor") ?? undefined;
  return getThreadMessages({ ...parseThreadId(threadId), cursorId });
});

type SendBody = {
  body: string;
  clientMessageId?: string | null;
  replyToId?: string | null;
  attachments?: {
    filename: string;
    url: string;
    fileSize?: number | null;
    mimeType?: string | null;
    durationMs?: number | null;
    waveform?: number[] | null;
  }[];
};

/** POST { body, clientMessageId?, replyToId?, attachments? } → the created message. */
export const POST = mobileRoute<Params>(async (req: NextRequest, { threadId }) => {
  const t0 = performance.now();
  await requireUser();
  const tAuth = performance.now();
  const input = await readJson<SendBody>(req);
  const target = parseThreadId(threadId);
  const attachments = Array.isArray(input.attachments)
    ? input.attachments
        .filter((a) => a && typeof a.url === "string" && typeof a.filename === "string")
        .map((a) => ({
          filename: a.filename,
          url: a.url,
          fileSize: typeof a.fileSize === "number" ? a.fileSize : null,
          mimeType: typeof a.mimeType === "string" ? a.mimeType : null,
          // Checked again in sendMessage; passed through as sent.
          durationMs: typeof a.durationMs === "number" ? a.durationMs : null,
          waveform: Array.isArray(a.waveform) ? a.waveform : null,
        }))
    : [];
  const message = unwrap(
    await sendMessage({
      ...target,
      body: typeof input.body === "string" ? input.body : "",
      clientMessageId: typeof input.clientMessageId === "string" ? input.clientMessageId : null,
      replyToId: input.replyToId ?? undefined,
      attachments,
    }),
  );
  const tEnd = performance.now();
  console.info(
    `[mobile-timing] route=POST/messages thread=${threadId} authMs=${Math.round(tAuth - t0)} dbMs=${Math.round(tEnd - tAuth)} totalMs=${Math.round(tEnd - t0)} attachments=${attachments.length}`,
  );
  return { message };
});
