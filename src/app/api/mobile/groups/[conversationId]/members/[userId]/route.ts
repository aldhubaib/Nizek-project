import { removeGroupChatMember } from "@/actions/group-chat";
import { mobileRoute, unwrap } from "@/lib/mobile/route";

export const runtime = "nodejs";

/** DELETE → removes a member from the group (Admin only). */
export const DELETE = mobileRoute<{ conversationId: string; userId: string }>(
  async (_req, { conversationId, userId }) => {
    return unwrap(await removeGroupChatMember({ conversationId, userId }));
  },
);
