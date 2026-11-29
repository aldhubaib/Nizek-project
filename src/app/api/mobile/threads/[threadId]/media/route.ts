import { listThreadMedia, type ThreadMediaKind } from "@/lib/mobile/thread-files";
import { mobileRoute } from "@/lib/mobile/route";

export const runtime = "nodejs";

/** Paginated photos/videos (`kind=media`) or documents (`kind=docs`). Newest first. */
export const GET = mobileRoute<{ threadId: string }>(async (req, { threadId }) => {
  const kind = req.nextUrl.searchParams.get("kind");
  if (kind !== "media" && kind !== "docs") throw new Error("Invalid kind");
  const before = req.nextUrl.searchParams.get("before");
  const beforeId = req.nextUrl.searchParams.get("beforeId");
  const cursor = before && beforeId ? { before, beforeId } : null;
  return listThreadMedia(threadId, kind as ThreadMediaKind, cursor);
});
