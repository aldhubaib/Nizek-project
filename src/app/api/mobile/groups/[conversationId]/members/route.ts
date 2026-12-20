import { addGroupChatMembers } from "@/actions/group-chat";
import { mobileRoute, readJson, unwrap } from "@/lib/mobile/route";

export const runtime = "nodejs";

/** POST { memberIds } → adds staff members to the group (Admin only). */
export const POST = mobileRoute<{ conversationId: string }>(async (req, { conversationId }) => {
  const body = await readJson<{ memberIds?: string[] }>(req);
  return unwrap(
    await addGroupChatMembers({
      conversationId,
      memberIds: Array.isArray(body.memberIds) ? body.memberIds : [],
    }),
  );
});
