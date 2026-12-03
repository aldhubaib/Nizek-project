import { getThreadMessages } from "@/actions/messages";
import { requireUser } from "@/lib/auth";
import { mobileRoute, parseThreadId } from "@/lib/mobile/route";
import { resolveMobileThreadMeta } from "@/lib/mobile/thread-meta";

export const runtime = "nodejs";

/** Thread header info + a page of messages. `?around=<messageId>` centers that page. */
export const GET = mobileRoute<{ threadId: string }>(async (req, { threadId }) => {
  const t0 = performance.now();
  await requireUser();
  const tAuth = performance.now();
  const aroundId = req.nextUrl.searchParams.get("around") ?? undefined;
  const target = parseThreadId(threadId);
  const [meta, page] = await Promise.all([
    resolveMobileThreadMeta(threadId),
    getThreadMessages({ ...target, aroundId }),
  ]);
  const tEnd = performance.now();
  console.info(
    `[mobile-timing] route=GET/threads thread=${threadId} authMs=${Math.round(tAuth - t0)} dbMs=${Math.round(tEnd - tAuth)} totalMs=${Math.round(tEnd - t0)} count=${page.messages.length}`,
  );
  return { meta, page };
});
