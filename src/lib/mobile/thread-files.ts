import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth";
import { parseThreadId } from "@/lib/mobile/route";
import { resolveMobileThreadMeta } from "@/lib/mobile/thread-meta";
import {
  FILE_GROUPS,
  isSharedImage,
  isSharedVideo,
  linksFromMessages,
  type FileGroup,
  type SharedLink,
} from "@/lib/mobile/shared-file-kind";

const PAGE_SIZE = 40;

export type ThreadMediaKind = "media" | "docs";

export type ThreadMediaItem = {
  id: string;
  messageId: string;
  name: string;
  url: string;
  contentType: string | null;
  sizeBytes: number | null;
  isImage: boolean;
  isVideo: boolean;
  createdAt: string;
};

export type ThreadFileCursor = { before: string; beforeId: string };

function messageScope(threadId: string): Prisma.MessageWhereInput {
  const target = parseThreadId(threadId);
  if (target.taskId) return { taskId: target.taskId };
  if (target.conversationId) return { conversationId: target.conversationId };
  return { projectId: target.projectId, conversationId: null };
}

function groupWhere(group: FileGroup): Prisma.MessageAttachmentWhereInput {
  return {
    OR: [
      { mimeType: { startsWith: group.mimePrefix, mode: "insensitive" } },
      ...group.extensions.map((ext) => ({
        filename: { endsWith: `.${ext}`, mode: "insensitive" as const },
      })),
    ],
  };
}

function kindWhere(kind: ThreadMediaKind): Prisma.MessageAttachmentWhereInput {
  if (kind === "media") {
    return { OR: [groupWhere(FILE_GROUPS.image), groupWhere(FILE_GROUPS.video)] };
  }
  return {
    NOT: {
      OR: [
        groupWhere(FILE_GROUPS.image),
        groupWhere(FILE_GROUPS.video),
        groupWhere(FILE_GROUPS.audio),
      ],
    },
  };
}

function cursorWhere(cursor: ThreadFileCursor | null): Prisma.MessageAttachmentWhereInput {
  if (!cursor) return {};
  const beforeAt = new Date(cursor.before);
  if (Number.isNaN(beforeAt.getTime()) || !cursor.beforeId) throw new Error("Invalid cursor");
  return {
    OR: [
      { createdAt: { lt: beforeAt } },
      { createdAt: beforeAt, id: { lt: cursor.beforeId } },
    ],
  };
}

/**
 * Shared photos/videos (`media`) or documents (`docs`) for Chat Info.
 * Voice notes and other audio are in neither list. Newest first.
 */
export async function listThreadMedia(
  threadId: string,
  kind: ThreadMediaKind,
  cursor: ThreadFileCursor | null,
): Promise<{ items: ThreadMediaItem[]; hasMore: boolean }> {
  const user = await requireUser();
  await resolveMobileThreadMeta(threadId);

  const filters: Prisma.MessageAttachmentWhereInput[] = [
    kindWhere(kind),
    {
      message: {
        ...messageScope(threadId),
        deletedAt: null,
        hides: { none: { userId: user.id } },
      },
    },
  ];
  const older = cursorWhere(cursor);
  if (Object.keys(older).length > 0) filters.push(older);

  const rows = await prisma.messageAttachment.findMany({
    where: { AND: filters },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: PAGE_SIZE + 1,
    select: {
      id: true,
      filename: true,
      url: true,
      mimeType: true,
      fileSize: true,
      createdAt: true,
      messageId: true,
    },
  });

  const hasMore = rows.length > PAGE_SIZE;
  return {
    hasMore,
    items: rows.slice(0, PAGE_SIZE).map((row) => {
      const facts = { mimeType: row.mimeType, filename: row.filename };
      return {
        id: row.id,
        messageId: row.messageId,
        name: row.filename,
        url: row.url,
        contentType: row.mimeType,
        sizeBytes: row.fileSize,
        isImage: isSharedImage(facts),
        isVideo: isSharedVideo(facts),
        createdAt: row.createdAt.toISOString(),
      };
    }),
  };
}

function messageCursor(cursor: ThreadFileCursor | null): Prisma.MessageWhereInput {
  if (!cursor) return {};
  const beforeAt = new Date(cursor.before);
  if (Number.isNaN(beforeAt.getTime()) || !cursor.beforeId) throw new Error("Invalid cursor");
  return {
    OR: [
      { createdAt: { lt: beforeAt } },
      { createdAt: beforeAt, id: { lt: cursor.beforeId } },
    ],
  };
}

/** http(s) links typed in this thread, newest message first. */
export async function listThreadLinks(
  threadId: string,
  cursor: ThreadFileCursor | null,
): Promise<{ items: SharedLink[]; hasMore: boolean }> {
  const user = await requireUser();
  await resolveMobileThreadMeta(threadId);

  const filters: Prisma.MessageWhereInput[] = [
    messageScope(threadId),
    { deletedAt: null },
    { hides: { none: { userId: user.id } } },
    {
      OR: [
        { body: { contains: "https://", mode: "insensitive" } },
        { body: { contains: "http://", mode: "insensitive" } },
      ],
    },
  ];
  const older = messageCursor(cursor);
  if (Object.keys(older).length > 0) filters.push(older);

  const rows = await prisma.message.findMany({
    where: { AND: filters },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: PAGE_SIZE + 1,
    select: { id: true, body: true, createdAt: true },
  });

  const hasMore = rows.length > PAGE_SIZE;
  return { hasMore, items: linksFromMessages(rows.slice(0, PAGE_SIZE)) };
}
