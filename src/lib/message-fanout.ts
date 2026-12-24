import "server-only";
import { prisma } from "@/lib/prisma";
import { notifyAndPush, type CreatedNotification } from "@/lib/notify";
import { broadcastInboxPreview } from "@/lib/inbox-broadcast";
import { NIZEK_BOT_AUTHOR_ID } from "@/lib/deadline-reminder-payload";

/**
 * Everything that happens around a chat message once the row exists:
 * notifications, the conversation's sort position, unread cursors, and the
 * inbox preview each recipient sees.
 *
 * Lives here rather than beside sendMessage because system cards are written
 * straight to the database — they still owe the reader every one of these.
 */
export type MessageFanOutInput = {
  conversationId: string | null;
  projectId: string | null;
  taskId: string | null;
  userId: string;
  isClientRoom: boolean;
  participantIds: string[];
  /** Candidates for a notification; the per-thread level filter decides. */
  uniqueRecipients: string[];
  /** Who the message names — what level "mentions" keys on. Includes reply authors. */
  mentionedIds?: string[];
  /** Body @mentions only. The inbox @ uses this, so a plain reply does not light it. */
  inboxMentionIds?: string[];
  /** Web bell and web push still go out. The phone skips threads it cannot list. */
  skipMobile?: boolean;
  notifyType: string;
  title: string;
  notifBody: string;
  url: string;
  threadId: string;
  authorName: string;
  preview: string;
  notifIcon: string | undefined;
  messageCreatedAt: Date;
  /** Sprint cards in the client room speak as Nizek Bot rather than the actor. */
  asBot?: boolean;
};

/**
 * The notification + push step on its own. It is the one part of the fan-out
 * that is NOT safe to run twice (each run creates Notification rows), so the
 * worker tracks it separately and skips it on a retry once it has succeeded.
 */
export async function notifyMessageRecipients(
  input: MessageFanOutInput,
): Promise<CreatedNotification[]> {
  const {
    userId,
    uniqueRecipients,
    mentionedIds,
    notifyType,
    title,
    notifBody,
    url,
    threadId,
    notifIcon,
    asBot,
    skipMobile,
  } = input;
  if (uniqueRecipients.length === 0) return [];
  const pushTag = `thread-${threadId}`;
  const fallbackThreadKey =
    input.projectId && !input.conversationId && threadId !== `project-${input.projectId}`
      ? `project-${input.projectId}`
      : null;
  return notifyAndPush(
    {
      recipientIds: uniqueRecipients,
      type: notifyType,
      title,
      body: notifBody,
      linkUrl: url,
      tag: pushTag,
      threadKey: threadId,
      fallbackThreadKey,
      mentionedIds: mentionedIds ?? [],
      authorId: asBot ? NIZEK_BOT_AUTHOR_ID : userId,
    },
    {
      title,
      body: notifBody,
      url,
      type: notifyType,
      icon: notifIcon,
      ...(skipMobile ? { skipMobile: true as const } : {}),
    },
  );
}

/**
 * Seed ChatReadCursor rows for recipients before push is queued so
 * `recordThreadDelivered` can advance `lastDeliveredAt` on the first message.
 * Idempotent (`skipDuplicates`).
 */
export async function ensureInboxReadCursors(input: MessageFanOutInput): Promise<string[]> {
  const {
    conversationId,
    projectId,
    taskId,
    userId,
    participantIds,
    uniqueRecipients,
    mentionedIds,
    threadId,
    messageCreatedAt,
  } = input;

  let inboxTargets: string[];
  if (conversationId) {
    inboxTargets = participantIds;
  } else if (projectId && !taskId) {
    const members = await prisma.projectMember.findMany({
      where: {
        projectId,
        role: { not: "CLIENT" },
        user: { systemRole: { not: "CLIENT" } },
        OR: [{ roleId: null }, { projectRole: { isClient: false } }],
      },
      select: { userId: true },
    });
    inboxTargets = members.map((m) => m.userId);
    if (!inboxTargets.includes(userId)) inboxTargets.push(userId);
  } else {
    inboxTargets = [...(mentionedIds ?? uniqueRecipients), userId];
  }

  const cursorTargets = [...new Set(inboxTargets)].filter((id) => id !== userId);
  if (
    cursorTargets.length > 0 &&
    (conversationId || (projectId && !taskId))
  ) {
    await prisma.chatReadCursor.createMany({
      data: cursorTargets.map((id) => ({
        userId: id,
        threadId,
        lastReadAt: new Date(messageCreatedAt.getTime() - 1),
      })),
      skipDuplicates: true,
    });
  }
  return cursorTargets;
}

export async function fanOutMessageSideEffects(
  input: MessageFanOutInput,
  opts: {
    /** Notifications were already created (worker retry) — do the rest only. */
    skipNotifications?: boolean;
    /** Cursors were already seeded before push — skip createMany. */
    skipReadCursors?: boolean;
  } = {},
) {
  const {
    conversationId,
    projectId,
    taskId,
    userId,
    isClientRoom,
    participantIds,
    uniqueRecipients,
    mentionedIds,
    threadId,
    authorName,
    preview,
    asBot,
    inboxMentionIds,
  } = input;

  // Everything below (except notify) is idempotent. Seed cursors before push
  // so the first message to a recipient can get a delivered tick.
  if (!opts.skipReadCursors) {
    await ensureInboxReadCursors(input);
  }

  if (!opts.skipNotifications) {
    await notifyMessageRecipients(input);
  }

  if (conversationId) {
    await prisma.conversation.update({
      where: { id: conversationId },
      data: { updatedAt: new Date() },
    });
  }

  let inboxTargets: string[];
  if (conversationId) {
    inboxTargets = participantIds;
  } else if (projectId && !taskId) {
    const members = await prisma.projectMember.findMany({
      where: {
        projectId,
        role: { not: "CLIENT" },
        user: { systemRole: { not: "CLIENT" } },
        OR: [{ roleId: null }, { projectRole: { isClient: false } }],
      },
      select: { userId: true },
    });
    inboxTargets = members.map((m) => m.userId);
    if (!inboxTargets.includes(userId)) inboxTargets.push(userId);
  } else {
    // Task threads surface in the inbox only for the people the comment
    // names (plus the author), as before — candidates may now be the whole
    // project, but that is for the notification level filter, not the inbox.
    inboxTargets = [...(mentionedIds ?? uniqueRecipients), userId];
  }

  await broadcastInboxPreview(inboxTargets, {
    threadId,
    projectId,
    taskId,
    conversationId,
    kind: isClientRoom ? "client" : conversationId ? "direct" : "project",
    authorId: asBot ? NIZEK_BOT_AUTHOR_ID : userId,
    lastAuthor: authorName,
    lastMessage: preview,
    lastAt: new Date().toISOString(),
    mentionedIds: inboxMentionIds ?? [],
  });
}
