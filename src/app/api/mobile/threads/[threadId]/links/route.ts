import { listThreadLinks } from "@/lib/mobile/thread-files";
import { mobileRoute } from "@/lib/mobile/route";

export const runtime = "nodejs";

/** Paginated http(s) links from message text. Newest first. */
export const GET = mobileRoute<{ threadId: string }>(async (req, { threadId }) => {
  const before = req.nextUrl.searchParams.get("before");
  const beforeId = req.nextUrl.searchParams.get("beforeId");
  const cursor = before && beforeId ? { before, beforeId } : null;
  return listThreadLinks(threadId, cursor);
});
