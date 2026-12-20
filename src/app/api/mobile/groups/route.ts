import { createGroupConversation } from "@/actions/group-chat";
import { mobileRoute, readJson, unwrap } from "@/lib/mobile/route";

export const runtime = "nodejs";

/** POST { title, memberIds, avatarUrl? } → creates a standalone staff group chat (Admin only). */
export const POST = mobileRoute(async (req) => {
  const body = await readJson<{
    title?: string;
    memberIds?: string[];
    avatarUrl?: string | null;
  }>(req);
  return unwrap(
    await createGroupConversation({
      title: typeof body.title === "string" ? body.title : "",
      memberIds: Array.isArray(body.memberIds) ? body.memberIds : [],
      avatarUrl: body.avatarUrl ?? null,
    }),
  );
});
