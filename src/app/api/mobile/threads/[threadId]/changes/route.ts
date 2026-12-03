import type { NextRequest } from "next/server";
import { getThreadChangesSince } from "@/actions/messages";
import { requireUser } from "@/lib/auth";
import { mobileRoute, parseThreadId } from "@/lib/mobile/route";
import { loadThreadPeerCursors } from "@/lib/mobile/thread-meta";

export const runtime = "nodejs";

/**
 * GET ?since=ISO → new / edited / reacted / deleted messages after `since`,
 * plus current peer read/delivery cursors so the client does not need a
 * separate full thread refetch when the delta applies cleanly.
 */
export const GET = mobileRoute<{ threadId: string }>(async (req: NextRequest, { threadId }) => {
  const since = req.nextUrl.searchParams.get("since");
  if (!since) throw new Error("Invalid cursor");
  const user = await requireUser();
  const [changes, cursors] = await Promise.all([
    getThreadChangesSince(parseThreadId(threadId), since),
    loadThreadPeerCursors(threadId, user.id),
  ]);
  return { ...changes, ...cursors };
});
