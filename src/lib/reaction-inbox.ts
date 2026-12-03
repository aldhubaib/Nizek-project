import "server-only";
import { batchPublish } from "@/lib/centrifugo";
import { userChannel } from "@/lib/channels";
import type { ReactionInboxJob } from "@/lib/message-events-core";
import { reactionPreviewLine } from "@/lib/reaction-preview";

/**
 * Pushes the inbox row for a reaction. One publish per person, because the
 * sentence depends on who is reading. Does not change unread.
 */
export async function publishReactionInbox(job: ReactionInboxJob): Promise<void> {
  if (job.recipientIds.length === 0) return;
  const items = job.recipientIds.map((userId) => {
    const mine = userId === (job.fallback ? job.fallback.authorId : job.actorId);
    const lastMessage = job.fallback
      ? job.fallback.lastMessage
      : reactionPreviewLine({
          oneToOne: job.oneToOne,
          actorIsViewer: userId === job.actorId,
          actorName: job.actorName,
          emoji: job.emoji,
          excerpt: job.excerpt,
        });
    const lastAuthor = job.fallback ? (mine ? "You" : job.fallback.lastAuthor) : "";
    const authorId = job.fallback ? job.fallback.authorId : job.actorId;
    const lastAt = job.fallback ? job.fallback.lastAt : job.lastAt;
    return {
      channel: userChannel(userId),
      data: {
        type: "inbox",
        threadId: job.threadId,
        projectId: job.projectId,
        taskId: job.taskId,
        conversationId: job.conversationId,
        kind: job.kind,
        authorId,
        lastAuthor,
        lastMessage,
        lastAt,
        mentionedIds: [] as string[],
        bumpUnread: false,
      },
    };
  });
  await batchPublish(items, { strict: true });
}
