"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth";
import { isClientUser } from "@/lib/client-chat";
import { isClientAccount } from "@/lib/client-role";
import { conversationChannel } from "@/lib/channels";
import { dispatchMessageEvents, writeMessageEvent } from "@/lib/message-events";
import { broadcastInboxPreview } from "@/lib/inbox-broadcast";
import {
  canManageGroupChat,
  formatGroupArchivedActivity,
  formatGroupAvatarActivity,
  formatGroupCreatedActivity,
  formatGroupMemberRemovedActivity,
  formatGroupMembersAddedActivity,
  formatGroupRenamedActivity,
  GROUP_ACTIVITY_KIND,
  GROUP_CONVERSATION_KIND,
  normalizeGroupAvatarUrl,
  normalizeGroupTitle,
  normalizeInitialGroupMemberIds,
} from "@/lib/group-chat";
import type { ActionResult, MessageDTO } from "@/actions/messages";

async function safeGroupAction<T>(
  label: string,
  fn: () => Promise<T>,
): Promise<ActionResult<T>> {
  try {
    return { ok: true, data: await fn() };
  } catch (err) {
    const error = err instanceof Error ? err.message : "Something went wrong";
    console.error(`[${label}]`, error);
    return { ok: false, error };
  }
}

function buildActivityDto(input: {
  id: string;
  conversationId: string;
  body: string;
  createdAt: Date;
  author: { id: string; name: string | null; email: string; imageUrl: string | null };
}): MessageDTO {
  return {
    id: input.id,
    taskId: null,
    projectId: null,
    conversationId: input.conversationId,
    kind: GROUP_ACTIVITY_KIND,
    authorId: input.author.id,
    authorName: input.author.name ?? input.author.email,
    authorImageUrl: input.author.imageUrl,
    body: input.body,
    createdAt: input.createdAt.toISOString(),
    attachments: [],
    replyToId: null,
    replyTo: null,
    task: null,
    mentions: [],
  };
}

export type GroupChatPerson = {
  id: string;
  name: string | null;
  email: string;
  imageUrl: string | null;
  systemRole: string;
};

export type GroupChatDetails = {
  id: string;
  threadId: string;
  title: string;
  avatarUrl: string | null;
  archivedAt: string | null;
  canManage: boolean;
  members: GroupChatPerson[];
  addableStaff: GroupChatPerson[];
};

export async function createGroupConversation(input: {
  title: string;
  memberIds: string[];
  avatarUrl?: string | null;
}): Promise<
  ActionResult<{
    threadId: string;
    conversationId: string;
    title: string;
    avatarUrl: string | null;
    memberIds: string[];
  }>
> {
  return safeGroupAction("Create Group Chat", async () => {
    const user = await requireUser();
    if (isClientUser(user) || !canManageGroupChat(user)) {
      throw new Error("Only admins can create group chats");
    }

    const title = normalizeGroupTitle(input.title);
    const avatarUrl = normalizeGroupAvatarUrl(input.avatarUrl);
    const otherIds = normalizeInitialGroupMemberIds(user.id, input.memberIds);

    const validUsers = await prisma.user.findMany({
      where: {
        id: { in: otherIds },
        blocked: false,
        systemRole: { not: "CLIENT" },
      },
      select: { id: true },
    });

    const validSet = new Set(validUsers.map((u) => u.id));
    for (const id of otherIds) {
      if (!validSet.has(id) || (await isClientAccount(id))) {
        throw new Error("One or more selected users cannot be added to a staff group");
      }
    }

    const allMemberIds = [user.id, ...otherIds];
    const actorName = user.name ?? user.email;
    const activityBody = formatGroupCreatedActivity(actorName, title);

    const { conv, event, messageCreatedAt } = await prisma.$transaction(async (tx) => {
      const conv = await tx.conversation.create({
        data: {
          kind: GROUP_CONVERSATION_KIND,
          isGroup: true,
          title,
          avatarUrl,
          createdById: user.id,
          participants: {
            createMany: {
              data: allMemberIds.map((memberId) => ({ memberId })),
            },
          },
        },
        select: { id: true, createdAt: true },
      });

      const msg = await tx.message.create({
        data: {
          conversationId: conv.id,
          authorId: user.id,
          body: activityBody,
          searchText: activityBody,
          kind: GROUP_ACTIVITY_KIND,
        },
        select: { id: true, createdAt: true },
      });

      const dto = buildActivityDto({
        id: msg.id,
        conversationId: conv.id,
        body: activityBody,
        createdAt: msg.createdAt,
        author: {
          id: user.id,
          name: user.name,
          email: user.email,
          imageUrl: user.imageUrl,
        },
      });

      const event = await writeMessageEvent(tx, {
        kind: "message.new",
        messageId: msg.id,
        payload: {
          v: 1,
          publishes: [
            {
              channels: [conversationChannel(conv.id)],
              data: { type: "message.new", message: dto },
            },
          ],
        },
      });

      return { conv, event, messageCreatedAt: msg.createdAt };
    });

    await dispatchMessageEvents([event]);
    await broadcastInboxPreview(allMemberIds, {
      threadId: `conv-${conv.id}`,
      projectId: null,
      taskId: null,
      conversationId: conv.id,
      kind: "group",
      authorId: user.id,
      lastAuthor: "",
      lastMessage: activityBody,
      lastAt: messageCreatedAt.toISOString(),
    });

    revalidatePath("/dashboard/messages");

    return {
      threadId: `conv-${conv.id}`,
      conversationId: conv.id,
      title,
      avatarUrl,
      memberIds: allMemberIds,
    };
  });
}

export async function getGroupChatDetails(
  conversationId: string,
): Promise<ActionResult<GroupChatDetails>> {
  return safeGroupAction("Get Group Chat Details", async () => {
    const user = await requireUser();
    if (isClientUser(user)) throw new Error("Permission denied");

    const convo = await prisma.conversation.findUnique({
      where: { id: conversationId },
      select: {
        id: true,
        kind: true,
        title: true,
        avatarUrl: true,
        archivedAt: true,
        participants: {
          orderBy: { createdAt: "asc" },
          select: {
            member: {
              select: {
                id: true,
                name: true,
                email: true,
                imageUrl: true,
                systemRole: true,
              },
            },
          },
        },
      },
    });

    if (!convo || convo.kind !== GROUP_CONVERSATION_KIND) {
      throw new Error("Group not found");
    }

    const isParticipant = convo.participants.some((p) => p.member.id === user.id);
    if (!isParticipant) throw new Error("Group not found");

    const canManage = canManageGroupChat(user);
    const members: GroupChatPerson[] = convo.participants.map((p) => p.member);

    let addableStaff: GroupChatPerson[] = [];
    if (canManage) {
      const existingIds = members.map((m) => m.id);
      addableStaff = await prisma.user.findMany({
        where: {
          id: { notIn: existingIds },
          blocked: false,
          systemRole: { not: "CLIENT" },
        },
        select: {
          id: true,
          name: true,
          email: true,
          imageUrl: true,
          systemRole: true,
        },
        orderBy: { name: "asc" },
      });
    }

    return {
      id: convo.id,
      threadId: `conv-${convo.id}`,
      title: convo.title ?? "Group chat",
      avatarUrl: convo.avatarUrl ?? null,
      archivedAt: convo.archivedAt ? convo.archivedAt.toISOString() : null,
      canManage,
      members,
      addableStaff,
    };
  });
}

async function postGroupActivity(
  conversationId: string,
  user: { id: string; name: string | null; email: string; imageUrl: string | null },
  activityBody: string,
  recipientIds: string[],
) {
  const { event, createdAt } = await prisma.$transaction(async (tx) => {
    const msg = await tx.message.create({
      data: {
        conversationId,
        authorId: user.id,
        body: activityBody,
        searchText: activityBody,
        kind: GROUP_ACTIVITY_KIND,
      },
      select: { id: true, createdAt: true },
    });

    await tx.conversation.update({
      where: { id: conversationId },
      data: { updatedAt: msg.createdAt },
    });

    const dto = buildActivityDto({
      id: msg.id,
      conversationId,
      body: activityBody,
      createdAt: msg.createdAt,
      author: user,
    });

    const event = await writeMessageEvent(tx, {
      kind: "message.new",
      messageId: msg.id,
      payload: {
        v: 1,
        publishes: [
          {
            channels: [conversationChannel(conversationId)],
            data: { type: "message.new", message: dto },
          },
        ],
      },
    });

    return { event, createdAt: msg.createdAt };
  });

  await dispatchMessageEvents([event]);
  await broadcastInboxPreview(recipientIds, {
    threadId: `conv-${conversationId}`,
    projectId: null,
    taskId: null,
    conversationId,
    kind: "group",
    authorId: user.id,
    lastAuthor: "",
    lastMessage: activityBody,
    lastAt: createdAt.toISOString(),
  });
}

export async function updateGroupConversation(input: {
  conversationId: string;
  title?: string;
  avatarUrl?: string | null;
}): Promise<ActionResult<{ title: string; avatarUrl: string | null }>> {
  return safeGroupAction("Update Group Chat", async () => {
    const user = await requireUser();
    if (isClientUser(user) || !canManageGroupChat(user)) {
      throw new Error("Only admins can manage group chats");
    }

    const convo = await prisma.conversation.findUnique({
      where: { id: input.conversationId },
      select: {
        id: true,
        kind: true,
        title: true,
        avatarUrl: true,
        participants: { select: { memberId: true } },
      },
    });
    if (!convo || convo.kind !== GROUP_CONVERSATION_KIND) {
      throw new Error("Group not found");
    }

    const nextTitle =
      input.title !== undefined ? normalizeGroupTitle(input.title) : (convo.title ?? "Group chat");
    const nextAvatarUrl =
      input.avatarUrl !== undefined
        ? normalizeGroupAvatarUrl(input.avatarUrl)
        : (convo.avatarUrl ?? null);

    const titleChanged = nextTitle !== (convo.title ?? "");
    const avatarChanged = nextAvatarUrl !== (convo.avatarUrl ?? null);
    if (!titleChanged && !avatarChanged) {
      return { title: nextTitle, avatarUrl: nextAvatarUrl };
    }

    await prisma.conversation.update({
      where: { id: convo.id },
      data: {
        ...(titleChanged ? { title: nextTitle } : {}),
        ...(avatarChanged ? { avatarUrl: nextAvatarUrl } : {}),
      },
    });

    const actorName = user.name ?? user.email;
    const recipientIds = convo.participants.map((p) => p.memberId);
    if (titleChanged) {
      await postGroupActivity(
        convo.id,
        user,
        formatGroupRenamedActivity(actorName, nextTitle),
        recipientIds,
      );
    }
    if (avatarChanged) {
      await postGroupActivity(
        convo.id,
        user,
        formatGroupAvatarActivity(actorName, nextAvatarUrl === null),
        recipientIds,
      );
    }

    revalidatePath("/dashboard/messages");
    revalidatePath(`/dashboard/messages/conv-${convo.id}`);

    return { title: nextTitle, avatarUrl: nextAvatarUrl };
  });
}

export async function addGroupChatMembers(input: {
  conversationId: string;
  memberIds: string[];
}): Promise<ActionResult<{ addedCount: number }>> {
  return safeGroupAction("Add Group Chat Members", async () => {
    const user = await requireUser();
    if (isClientUser(user) || !canManageGroupChat(user)) {
      throw new Error("Only admins can manage group chats");
    }

    const convo = await prisma.conversation.findUnique({
      where: { id: input.conversationId },
      select: {
        id: true,
        kind: true,
        participants: { select: { memberId: true } },
      },
    });
    if (!convo || convo.kind !== GROUP_CONVERSATION_KIND) {
      throw new Error("Group not found");
    }

    const existing = new Set(convo.participants.map((p) => p.memberId));
    const requested = [...new Set(input.memberIds.map((id) => id.trim()).filter(Boolean))].filter(
      (id) => !existing.has(id),
    );
    if (requested.length === 0) return { addedCount: 0 };

    const usersToAdd = await prisma.user.findMany({
      where: {
        id: { in: requested },
        blocked: false,
        systemRole: { not: "CLIENT" },
      },
      select: { id: true, name: true, email: true },
    });

    const filtered: typeof usersToAdd = [];
    for (const candidate of usersToAdd) {
      if (!(await isClientAccount(candidate.id))) {
        filtered.push(candidate);
      }
    }
    if (filtered.length === 0) {
      throw new Error("No valid staff members selected");
    }

    await prisma.conversationParticipant.createMany({
      data: filtered.map((u) => ({
        conversationId: convo.id,
        memberId: u.id,
      })),
      skipDuplicates: true,
    });

    const actorName = user.name ?? user.email;
    const allRecipientIds = [
      ...convo.participants.map((p) => p.memberId),
      ...filtered.map((u) => u.id),
    ];
    await postGroupActivity(
      convo.id,
      user,
      formatGroupMembersAddedActivity(
        actorName,
        filtered.map((u) => u.name ?? u.email),
      ),
      allRecipientIds,
    );

    revalidatePath("/dashboard/messages");
    revalidatePath(`/dashboard/messages/conv-${convo.id}`);

    return { addedCount: filtered.length };
  });
}

export async function removeGroupChatMember(input: {
  conversationId: string;
  userId: string;
}): Promise<ActionResult<{ removed: boolean }>> {
  return safeGroupAction("Remove Group Chat Member", async () => {
    const user = await requireUser();
    if (isClientUser(user) || !canManageGroupChat(user)) {
      throw new Error("Only admins can manage group chats");
    }

    const convo = await prisma.conversation.findUnique({
      where: { id: input.conversationId },
      select: {
        id: true,
        kind: true,
        participants: {
          select: {
            memberId: true,
            member: { select: { id: true, name: true, email: true } },
          },
        },
      },
    });
    if (!convo || convo.kind !== GROUP_CONVERSATION_KIND) {
      throw new Error("Group not found");
    }

    const target = convo.participants.find((p) => p.memberId === input.userId);
    if (!target) return { removed: false };

    if (convo.participants.length <= 1) {
      throw new Error("Cannot remove the last member — archive the group instead");
    }

    await prisma.conversationParticipant.deleteMany({
      where: { conversationId: convo.id, memberId: input.userId },
    });

    const actorName = user.name ?? user.email;
    const targetName = target.member.name ?? target.member.email;
    const remainingIds = convo.participants
      .map((p) => p.memberId)
      .filter((id) => id !== input.userId);

    await postGroupActivity(
      convo.id,
      user,
      formatGroupMemberRemovedActivity(actorName, targetName, input.userId === user.id),
      remainingIds,
    );

    revalidatePath("/dashboard/messages");
    revalidatePath(`/dashboard/messages/conv-${convo.id}`);

    return { removed: true };
  });
}

export async function setGroupChatArchived(input: {
  conversationId: string;
  archived: boolean;
}): Promise<ActionResult<{ archivedAt: string | null }>> {
  return safeGroupAction("Archive Group Chat", async () => {
    const user = await requireUser();
    if (isClientUser(user) || !canManageGroupChat(user)) {
      throw new Error("Only admins can manage group chats");
    }

    const convo = await prisma.conversation.findUnique({
      where: { id: input.conversationId },
      select: {
        id: true,
        kind: true,
        archivedAt: true,
        participants: { select: { memberId: true } },
      },
    });
    if (!convo || convo.kind !== GROUP_CONVERSATION_KIND) {
      throw new Error("Group not found");
    }

    const currentlyArchived = Boolean(convo.archivedAt);
    if (currentlyArchived === input.archived) {
      return { archivedAt: convo.archivedAt ? convo.archivedAt.toISOString() : null };
    }

    const archivedAt = input.archived ? new Date() : null;
    await prisma.conversation.update({
      where: { id: convo.id },
      data: { archivedAt },
    });

    const actorName = user.name ?? user.email;
    await postGroupActivity(
      convo.id,
      user,
      formatGroupArchivedActivity(actorName, input.archived),
      convo.participants.map((p) => p.memberId),
    );

    revalidatePath("/dashboard/messages");
    revalidatePath(`/dashboard/messages/conv-${convo.id}`);

    return { archivedAt: archivedAt ? archivedAt.toISOString() : null };
  });
}
