import { setGroupChatArchived } from "@/actions/group-chat";
import { mobileRoute, readJson, unwrap } from "@/lib/mobile/route";

export const runtime = "nodejs";

/** POST { archived } → archives or unarchives a standalone group (Admin only). */
export const POST = mobileRoute<{ conversationId: string }>(async (req, { conversationId }) => {
  const body = await readJson<{ archived?: boolean }>(req);
  return unwrap(
    await setGroupChatArchived({
      conversationId,
      archived: Boolean(body.archived),
    }),
  );
});
