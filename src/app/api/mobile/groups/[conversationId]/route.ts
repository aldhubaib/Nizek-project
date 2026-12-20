import { getGroupChatDetails, updateGroupConversation } from "@/actions/group-chat";
import { mobileRoute, readJson, unwrap } from "@/lib/mobile/route";

export const runtime = "nodejs";

/** GET → group details, members, and (for admins) addable staff. */
export const GET = mobileRoute<{ conversationId: string }>(async (_req, { conversationId }) => {
  return unwrap(await getGroupChatDetails(conversationId));
});

/** PATCH { title?, avatarUrl? } → updates group name and/or photo (Admin only). */
export const PATCH = mobileRoute<{ conversationId: string }>(async (req, { conversationId }) => {
  const body = await readJson<{ title?: string; avatarUrl?: string | null }>(req);
  return unwrap(
    await updateGroupConversation({
      conversationId,
      ...(body.title !== undefined ? { title: body.title } : {}),
      ...(body.avatarUrl !== undefined ? { avatarUrl: body.avatarUrl } : {}),
    }),
  );
});
