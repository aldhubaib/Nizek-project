"use server";

import { prisma } from "@/lib/prisma";
import { Prisma } from "@/generated/prisma/client";
import { isImpersonating, requireUser } from "@/lib/auth";
import { resolveThreadAccess } from "@/lib/chat-auth";
import { chatPushFields } from "@/lib/chat-push-copy";
import { isClientAccount } from "@/lib/client-role";
import {
  isClientMessageIdUniqueError,
  normalizeClientMessageId,
} from "@/lib/client-message-id";
import { INTERNAL_MESSAGE_KIND_TOKEN } from "@/lib/internal-message-token";
import {
  resolveSafeMessageKind,
  validateMessageAttachments,
} from "@/lib/upload-validation";
import { hasProjectAccess } from "@/lib/project-access";
import { getActiveContract } from "@/lib/contract-rules";
import {
  dispatchMessageEvents,
  writeMessageEvent,
} from "@/lib/message-events";
import type { MessageEventPublish, ReactionInboxJob } from "@/lib/message-events-core";
import { reactionExcerpt, reactionPreviewLine } from "@/lib/reaction-preview";
import { unreadCountsFor } from "@/lib/notify";
import { resolveProjectMentionIds } from "@/lib/project-mentions";
import {
  decodeDeadlineReminderPayload,
  deadlineReminderPreview,
  isDeadlineReminderMessage,
  NIZEK_BOT_AUTHOR_ID,
  NIZEK_BOT_NAME,
  type DeadlineReminderPayload,
} from "@/lib/deadline-reminder-payload";
import {
  decodeNoteCommentPayload,
  isNoteCommentMessage,
  noteCommentPreview,
  type NoteCommentPayload,
} from "@/lib/note-comment-payload";
import {
  decodeTaskCommentPayload,
  isTaskCommentMessage,
  taskCommentPreview,
  type TaskCommentPayload,
} from "@/lib/task-comment-payload";
import {
  decodeNoteActivityPayload,
  isClientSprintBotMessage,
  isNoteActivityMessage,
  isSprintAnnouncementCard,
  noteActivityPreview,
  type NoteActivityPayload,
  noteCardShowsExcerpt,
} from "@/lib/note-activity-payload";
import {
  clientIssuePreview,
  decodeClientIssuePayload,
  isClientIssueMessage,
  type ClientIssuePayload,
} from "@/lib/client-issue-payload";
import {
  decodeProofBypassPayload,
  isProofBypassMessage,
  proofBypassPreview,
  type ProofBypassPayload,
} from "@/lib/proof-bypass-payload";
import { revalidatePath } from "next/cache";
import { plainTextExcerpt } from "@/lib/html-annotate";
import { ALL_MENTION_ID, ALL_MENTION_NAME } from "@/lib/mentions";
import {
  broadcast,
  broadcastEphemeral,
  publish,
  taskChannel,
  projectChannel,
  conversationChannel,
  userChannel,
} from "@/lib/centrifugo";
import { NOTIFICATION_READ, TYPING_EVENT } from "@/lib/channels";
import { threadPushTag } from "@/lib/notification-read";
import { enqueueMobileBadgeSync } from "@/lib/push-queue";
import { resolveMobileThreadMeta } from "@/lib/mobile/thread-meta";
import { unreadMarkPlan } from "@/lib/unread-mark";
import { MAX_MESSAGE_CHARS, messageTooLongError } from "@/lib/message-limits";
import { canDeleteForEveryone } from "@/lib/message-delete";
import { messageSearchText } from "@/lib/message-search";
import { cleanVoiceDuration, cleanVoiceWaveform, readVoiceWaveform } from "@/lib/voice-note-meta";
import {
  countInboxMessageUnreads,
  countUnreadInboxChats,
  mentionUnreadThreadIds,
} from "@/lib/inbox-unread";
import { isThreadNotificationLevel, type ThreadNotificationLevel } from "@/lib/notification-prefs";
import {
  assertCanPostClientConversation,
  canAccessClientConversation,
  CLIENT_CONVERSATION_KIND,
  ensureClientInbox,
  isClientUser,
} from "@/lib/client-chat";
import {
  ANNOUNCEMENTS_CONVERSATION_ID,
  ANNOUNCEMENTS_CONVERSATION_KIND,
  ANNOUNCEMENTS_SUBTITLE,
  ANNOUNCEMENTS_THREAD_ID,
  ANNOUNCEMENTS_TITLE,
  announcementAudienceIds,
  canPostAnnouncement,
  canReadAnnouncements,
  getOrCreateAnnouncementsConversation,
} from "@/lib/announcements";
import { GROUP_ACTIVITY_KIND, GROUP_CONVERSATION_KIND } from "@/lib/group-chat";

const CONTRACT_SELECT = {
  id: true,
  contractType: true,
  label: true,
  startDate: true,
  endDate: true,
  latePayment: true,
} as const;

// Single write path for every chat surface: project channels, direct messages,
// and (deep-linked) task threads. Persists to Postgres (source of truth),
// creates Notification rows (bell / push), records ChatReadCursor for inbox
// unread, and publishes live via Centrifugo. Identity everywhere is User.id.

export type ActionResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: string };

async function safeAction<T>(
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

const MENTION_RE = /@\[([^\]]+)\]\(([^)]+)\)/g;

function parseMentions(body: string): string[] {
  const ids = new Set<string>();
  let match;
  while ((match = MENTION_RE.exec(body)) !== null) {
    ids.add(match[2]);
  }
  return [...ids];
}

/** Strip mention markup down to plain "@Name" for display/previews. */
function toDisplayBody(body: string): string {
  return body.replace(MENTION_RE, "@$1");
}

function safeCardPreview(fn: () => string | null): string | null {
  try {
    return fn();
  } catch {
    return null;
  }
}

type PreviewAttachment = {
  filename?: string | null;
  name?: string | null;
  mimeType?: string | null;
  contentType?: string | null;
  durationMs?: number | null;
};

function formatVoicePreviewClock(durationMs: number): string {
  const totalSec = Math.max(0, Math.round(durationMs / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

function attachmentPreviewLabel(att: PreviewAttachment | undefined): string {
  if (!att) return "📎 Attachment";
  const name = (att.filename ?? att.name ?? "").trim();
  const mime = (att.mimeType ?? att.contentType ?? "").toLowerCase();
  if (mime.startsWith("audio/") || /\.(m4a|mp3|ogg|webm|wav|aac)$/i.test(name)) {
    return att.durationMs != null && att.durationMs > 0
      ? `🎤 Voice message (${formatVoicePreviewClock(att.durationMs)})`
      : "🎤 Voice message";
  }
  if (mime.startsWith("image/") || /\.(png|jpe?g|gif|webp|heic)$/i.test(name)) {
    return "📷 Photo";
  }
  if (mime.startsWith("video/") || /\.(mp4|mov|m4v|mkv)$/i.test(name)) {
    return "🎬 Video";
  }
  return name ? `📎 ${name}` : "📎 Attachment";
}

const LAST_MESSAGE_ATTACHMENT_SELECT = {
  select: { filename: true, mimeType: true, durationMs: true },
  take: 1,
} as const;

function inboxPreview(body: string, attachments?: PreviewAttachment[]): string {
  const cardPreview =
    safeCardPreview(() => {
      const activity = decodeNoteActivityPayload(body);
      return activity ? noteActivityPreview(activity) : null;
    }) ??
    safeCardPreview(() => {
      const issue = decodeClientIssuePayload(body);
      return issue ? clientIssuePreview(issue) : null;
    }) ??
    safeCardPreview(() => {
      const note = decodeNoteCommentPayload(body);
      return note?.comment ?? null;
    }) ??
    safeCardPreview(() => {
      const task = decodeTaskCommentPayload(body);
      return task?.comment ?? null;
    }) ??
    safeCardPreview(() => {
      const bypass = decodeProofBypassPayload(body);
      return bypass ? proofBypassPreview(bypass) : null;
    }) ??
    safeCardPreview(() => {
      const reminder = decodeDeadlineReminderPayload(body);
      return reminder ? deadlineReminderPreview(reminder) : null;
    });
  if (cardPreview) return cardPreview;
  return toDisplayBody(body) || attachmentPreviewLabel(attachments?.[0]);
}

function mapDeadlineReminderMessage<T extends { kind: string; body: string; authorId: string; author: { name: string | null; email: string; imageUrl: string | null } }>(
  c: T,
  options: { isClientRoom?: boolean } = {},
) {
  const body = c.body;
  const payload = decodeDeadlineReminderPayload(body);
  const noteActivity = isNoteActivityMessage(c.kind)
    ? decodeNoteActivityPayload(body)
    : null;
  const isBot =
    isDeadlineReminderMessage(c.kind) ||
    Boolean(
      options.isClientRoom &&
        noteActivity &&
        isSprintAnnouncementCard(noteActivity.noteType),
    );
  const noteComment = isNoteCommentMessage(c.kind)
    ? decodeNoteCommentPayload(body)
    : null;
  const taskComment = isTaskCommentMessage(c.kind)
    ? decodeTaskCommentPayload(body)
    : null;
  const clientIssue = isClientIssueMessage(c.kind)
    ? decodeClientIssuePayload(body)
    : null;
  const proofBypass = isProofBypassMessage(c.kind)
    ? decodeProofBypassPayload(body)
    : null;
  const highlight = noteComment ?? taskComment;
  return {
    authorId: isBot ? NIZEK_BOT_AUTHOR_ID : c.authorId,
    authorName: isBot ? NIZEK_BOT_NAME : (c.author.name ?? c.author.email),
    authorImageUrl: isBot ? null : (c.author.imageUrl ?? null),
    body:
      isBot && payload
        ? `@${ALL_MENTION_NAME}`
        : highlight
          ? highlight.comment
          : noteActivity
            ? noteActivityPreview(noteActivity)
            : clientIssue
              ? clientIssuePreview(clientIssue)
              : proofBypass
                ? proofBypassPreview(proofBypass)
                : toDisplayBody(body),
    mentions: isBot && payload ? [ALL_MENTION_NAME] : parseMentionNames(body),
    deadlineReminder: payload,
    noteComment,
    taskComment,
    noteActivity,
    clientIssue,
    proofBypass,
  };
}

function inboxLastAuthor(
  last: {
    kind: string;
    body: string;
    author: { id: string; name: string | null; email: string };
  },
  options: { clientRoom?: boolean } = {},
): string {
  if (options.clientRoom && isClientSprintBotMessage(last.kind, last.body)) {
    return NIZEK_BOT_NAME;
  }
  return last.author.name ?? last.author.email;
}

/** Names mentioned in a body — the client highlights "@Name" runs as chips. */
function parseMentionNames(body: string): string[] {
  const names = new Set<string>();
  let match;
  while ((match = MENTION_RE.exec(body)) !== null) {
    names.add(match[1]);
  }
  return [...names];
}

function isImageType(mimeType: string | null): boolean {
  return Boolean(mimeType && mimeType.startsWith("image/"));
}

/** Task summary rendered as a reference card on chat bubbles. */
export type MessageTaskRef = {
  id: string;
  projectId: string;
  number: number;
  title: string;
};

export type MessageAttachment = {
  id: string;
  name: string;
  url: string;
  contentType: string | null;
  sizeBytes: number | null;
  isImage: boolean;
  /** Voice notes recorded by a client that measures them. */
  durationMs?: number | null;
  waveform?: number[] | null;
};

// A message's reactions grouped by emoji. Each client derives count + "mine".
export type ReactionSummary = { emoji: string; memberIds: string[] };

// Keep this in sync with REACTION_EMOJIS in the phone app.
const ALLOWED_EMOJIS = [
  "👍", "❤️", "😂", "😮", "😢", "🙏",
  "🔥", "🎉", "👏", "✅", "👀", "💯",
  "😍", "🤔", "😭", "🤣", "🙌", "👎",
  "💪", "✨", "🤝", "😴", "🤯", "🥳",
];

export type MessageDTO = {
  id: string;
  clientMessageId?: string | null;
  taskId: string | null;
  projectId: string | null;
  conversationId: string | null;
  kind: string;
  authorId: string;
  authorName: string;
  authorImageUrl: string | null;
  body: string;
  createdAt: string;
  attachments: MessageAttachment[];
  replyToId?: string | null;
  replyTo?: ReplyPreview | null;
  task?: MessageTaskRef | null;
  mentions?: string[];
  deadlineReminder?: DeadlineReminderPayload | null;
  noteComment?: NoteCommentPayload | null;
  taskComment?: TaskCommentPayload | null;
  noteActivity?: NoteActivityPayload | null;
  clientIssue?: ClientIssuePayload | null;
  proofBypass?: ProofBypassPayload | null;
};

type AttachmentInput = {
  filename: string;
  url: string;
  fileSize?: number | null;
  mimeType?: string | null;
  durationMs?: number | null;
  waveform?: number[] | null;
};

const ATTACHMENT_SELECT = {
  id: true,
  filename: true,
  url: true,
  fileSize: true,
  mimeType: true,
  durationMs: true,
  waveform: true,
} as const;

function toMessageAttachment(a: {
  id: string;
  filename: string;
  url: string;
  fileSize: number | null;
  mimeType: string | null;
  durationMs: number | null;
  waveform: unknown;
}): MessageAttachment {
  return {
    id: a.id,
    name: a.filename,
    url: a.url,
    contentType: a.mimeType,
    sizeBytes: a.fileSize,
    isImage: isImageType(a.mimeType),
    ...(a.durationMs != null ? { durationMs: a.durationMs, waveform: readVoiceWaveform(a.waveform) } : {}),
  };
}

type SendMessageInput = {
  body: string;
  clientMessageId?: string | null;
  taskId?: string | null;
  projectId?: string | null;
  conversationId?: string | null;
  kind?: string;
  _internalKindToken?: string;
  attachments?: AttachmentInput[];
  replyToId?: string;
};

// ─── Thread messages (paginated) ─────────────────────────────────────────────

const THREAD_PAGE_SIZE = 25;

async function resolveThreadUnreadCursor(
  userId: string,
  input: {
    taskId?: string | null;
    projectId?: string | null;
    conversationId?: string | null;
  },
  messageWhere: {
    taskId?: string;
    projectId?: string;
    conversationId?: string | null;
  },
): Promise<{ lastReadAt: string | null; unreadCount: number }> {
  let lastReadAt: Date | null = null;

  const cursorThreadId = input.conversationId
    ? `conv-${input.conversationId}`
    : input.taskId
      ? `task-${input.taskId}`
      : input.projectId
        ? `project-${input.projectId}`
        : null;
  if (cursorThreadId) {
    const cursor = await prisma.chatReadCursor.findUnique({
      where: {
        userId_threadId: { userId, threadId: cursorThreadId },
      },
      select: { lastReadAt: true },
    });
    lastReadAt = cursor?.lastReadAt ?? null;
  }

  if (!lastReadAt && input.conversationId) {
    const row = await prisma.conversationParticipant.findUnique({
      where: {
        conversationId_memberId: {
          conversationId: input.conversationId,
          memberId: userId,
        },
      },
      select: { lastReadAt: true },
    });
    lastReadAt = row?.lastReadAt ?? null;
  }

  if (!lastReadAt) {
    const linkUrl = input.conversationId
      ? `/dashboard/messages/conv-${input.conversationId}`
      : input.taskId
        ? `/dashboard/projects/${input.projectId}/tasks/${input.taskId}`
        : input.projectId
          ? `/dashboard/messages/project-${input.projectId}`
          : null;
    if (linkUrl) {
      const [lastReadNotif, oldestUnread] = await Promise.all([
        prisma.notification.findFirst({
          where: {
            recipientId: userId,
            linkUrl,
            read: true,
            readAt: { not: null },
          },
          orderBy: { readAt: "desc" },
          select: { readAt: true },
        }),
        prisma.notification.findFirst({
          where: { recipientId: userId, linkUrl, read: false },
          orderBy: { createdAt: "asc" },
          select: { createdAt: true },
        }),
      ]);
      lastReadAt =
        lastReadNotif?.readAt ??
        (oldestUnread ? new Date(oldestUnread.createdAt.getTime() - 1) : null);
    }
  }

  if (!lastReadAt) return { lastReadAt: null, unreadCount: 0 };

  const unreadCount = await prisma.message.count({
    where: {
      ...messageWhere,
      deletedAt: null,
      authorId: { not: userId },
      createdAt: { gt: lastReadAt },
    },
  });

  return { lastReadAt: lastReadAt.toISOString(), unreadCount };
}

export type ReplyPreview = {
  id: string;
  authorId: string;
  authorName: string;
  body: string;
  attachments: MessageAttachment[];
};

export type ThreadMessage = {
  id: string;
  authorId: string;
  authorName: string;
  authorImageUrl: string | null;
  body: string;
  createdAt: string;
  updatedAt: string;
  edited: boolean;
  replyToId: string | null;
  replyTo?: ReplyPreview | null;
  attachments: MessageAttachment[];
  reactions: ReactionSummary[];
  kind: string;
  task: MessageTaskRef | null;
  mentions: string[];
  deadlineReminder?: DeadlineReminderPayload | null;
  noteComment?: NoteCommentPayload | null;
  taskComment?: TaskCommentPayload | null;
  noteActivity?: NoteActivityPayload | null;
  clientIssue?: ClientIssuePayload | null;
  proofBypass?: ProofBypassPayload | null;
  important: boolean;
};

export type ThreadMessagesPage = {
  messages: ThreadMessage[]; // oldest → newest
  hasMore: boolean;
  /** True when the page was loaded around an older message and newer ones remain. */
  hasMoreNewer: boolean;
  /** When this viewer last read the thread. Null = caught up / never read. */
  lastReadAt: string | null;
  /** Other people's messages after lastReadAt. */
  unreadCount: number;
  /** Unread messages that @mention this viewer, oldest first. Capped. */
  mentionIds: string[];
};

type ThreadWhere = {
  taskId?: string;
  projectId?: string;
  conversationId?: string | null;
};

type ThreadScope = {
  where: ThreadWhere;
  isClientRoom: boolean;
};

const THREAD_MESSAGE_INCLUDE = {
  author: { select: { id: true, name: true, email: true, imageUrl: true } },
  reactions: {
    select: { emoji: true, memberId: true },
    orderBy: { createdAt: "asc" },
  },
  attachments: {
    select: ATTACHMENT_SELECT,
    orderBy: { createdAt: "asc" },
  },
  task: { select: { id: true, taskNumber: true, title: true, projectId: true } },
} satisfies Prisma.MessageInclude;

type ThreadMessageRow = Prisma.MessageGetPayload<{ include: typeof THREAD_MESSAGE_INCLUDE }>;

/** Permission check + the Message filter for one thread. Throws when the viewer may not read it. */
async function resolveThreadScope(
  user: Awaited<ReturnType<typeof requireUser>>,
  input: {
    taskId?: string | null;
    projectId?: string | null;
    conversationId?: string | null;
  },
): Promise<ThreadScope> {
  if (!input.conversationId && !input.taskId && !input.projectId) {
    throw new Error("No thread specified");
  }
  const access = await resolveThreadAccess(user, input);
  if (!access.allowed) throw new Error("Permission denied");

  const where: ThreadWhere = input.conversationId
    ? { conversationId: input.conversationId }
    : input.taskId
      ? { taskId: input.taskId }
      : { projectId: input.projectId!, conversationId: null };

  return { where, isClientRoom: access.isClientRoom };
}

/** Rows (oldest → newest) to the wire shape. */
async function toThreadMessages(
  user: Awaited<ReturnType<typeof requireUser>>,
  page: ThreadMessageRow[],
  scope: ThreadScope,
): Promise<ThreadMessage[]> {
  if (page.length === 0) return [];
  const { isClientRoom } = scope;
  const importantRows = await prisma.importantMessage.findMany({
    where: {
      userId: user.id,
      messageId: { in: page.map((m) => m.id) },
    },
    select: { messageId: true },
  });
  const importantIds = new Set(importantRows.map((r) => r.messageId));

  const messages: ThreadMessage[] = page.map((c) => {
    const byEmoji = new Map<string, string[]>();
    for (const r of c.reactions) {
      const list = byEmoji.get(r.emoji) ?? [];
      list.push(r.memberId);
      byEmoji.set(r.emoji, list);
    }
    const mapped = mapDeadlineReminderMessage(c, { isClientRoom });
    const edited = c.editedAt !== null;
    return {
      id: c.id,
      authorId: mapped.authorId,
      authorName: mapped.authorName,
      authorImageUrl: mapped.authorImageUrl,
      body: mapped.body,
      createdAt: c.createdAt.toISOString(),
      updatedAt: c.updatedAt.toISOString(),
      edited,
      replyToId: c.replyToId ?? null,
      attachments: c.attachments.map(toMessageAttachment),
      reactions: [...byEmoji.entries()].map(([emoji, memberIds]) => ({ emoji, memberIds })),
      kind: c.kind,
      task: c.task
        ? {
            id: c.task.id,
            projectId: c.task.projectId,
            number: c.task.taskNumber,
            title: c.task.title,
          }
        : null,
      mentions: mapped.mentions,
      deadlineReminder: mapped.deadlineReminder,
      noteComment: mapped.noteComment,
      taskComment: mapped.taskComment,
      noteActivity: mapped.noteActivity,
      clientIssue: mapped.clientIssue,
      proofBypass: mapped.proofBypass,
      important: importantIds.has(c.id),
    };
  });

  const missingExcerptIds = [
    ...new Set(
      messages
        .map((m) => m.noteActivity)
        .filter((a): a is NoteActivityPayload =>
          Boolean(a && !a.excerpt && noteCardShowsExcerpt(a.noteType)),
        )
        .map((a) => a.noteId),
    ),
  ];
  if (missingExcerptIds.length > 0) {
    const notes = await prisma.meetingNote.findMany({
      where: { id: { in: missingExcerptIds } },
      select: { id: true, content: true },
    });
    const byId = new Map(
      notes.map((n) => [n.id, plainTextExcerpt(n.content)]),
    );
    for (const m of messages) {
      if (
        m.noteActivity &&
        !m.noteActivity.excerpt &&
        noteCardShowsExcerpt(m.noteActivity.noteType)
      ) {
        const excerpt = byId.get(m.noteActivity.noteId);
        if (excerpt) m.noteActivity = { ...m.noteActivity, excerpt };
      }
    }
  }

  // Hydrate reply previews for parents outside the current page so every viewer
  // sees the quoted message even if they haven't scrolled back to the original.
  const pageIds = new Set(messages.map((m) => m.id));
  const missingReplyIds = [
    ...new Set(
      messages
        .map((m) => m.replyToId)
        .filter((id): id is string => Boolean(id && !pageIds.has(id))),
    ),
  ];
  if (missingReplyIds.length > 0) {
    const parents = await prisma.message.findMany({
      where: { id: { in: missingReplyIds }, deletedAt: null },
      select: {
        id: true,
        kind: true,
        body: true,
        authorId: true,
        author: { select: { name: true, email: true, imageUrl: true } },
        attachments: { select: ATTACHMENT_SELECT },
      },
    });
    const parentById = new Map<string, ReplyPreview>();
    for (const p of parents) {
      const mapped = mapDeadlineReminderMessage(p, { isClientRoom });
      parentById.set(p.id, {
        id: p.id,
        authorId: mapped.authorId,
        authorName: mapped.authorName,
        body: mapped.body,
        attachments: p.attachments.map(toMessageAttachment),
      });
    }
    for (const m of messages) {
      if (m.replyToId && !pageIds.has(m.replyToId)) {
        m.replyTo = parentById.get(m.replyToId) ?? null;
      }
    }
  }
  return messages;
}

const MENTION_JUMP_CAP = 30;

/** Unread messages that @mention this person, oldest first. */
async function unreadMentionIds(
  userId: string,
  where: ThreadWhere,
  lastReadAt: string | null,
): Promise<string[]> {
  const rows = await prisma.message.findMany({
    where: {
      ...where,
      deletedAt: null,
      authorId: { not: userId },
      hides: { none: { userId } },
      mentions: { some: { memberId: userId } },
      ...(lastReadAt ? { createdAt: { gt: new Date(lastReadAt) } } : {}),
    },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    take: MENTION_JUMP_CAP,
    select: { id: true },
  });
  return rows.map((row) => row.id);
}

export async function getThreadMessages(input: {
  taskId?: string | null;
  projectId?: string | null;
  conversationId?: string | null;
  cursorId?: string;
  /** Load a window centered on this message instead of the newest page. */
  aroundId?: string;
}): Promise<ThreadMessagesPage> {
  const user = await requireUser();
  const scope = await resolveThreadScope(user, input);
  const { where } = scope;

  if (input.aroundId) {
    const target = await prisma.message.findFirst({
      where: { id: input.aroundId, ...where, deletedAt: null, hides: { none: { userId: user.id } } },
      include: THREAD_MESSAGE_INCLUDE,
    });
    if (target) {
    const olderThan = {
      OR: [
        { createdAt: { lt: target.createdAt } },
        { createdAt: target.createdAt, id: { lt: target.id } },
      ],
    };
    const newerThan = {
      OR: [
        { createdAt: { gt: target.createdAt } },
        { createdAt: target.createdAt, id: { gt: target.id } },
      ],
    };
    const [older, newer] = await Promise.all([
      prisma.message.findMany({
        where: { ...where, deletedAt: null, hides: { none: { userId: user.id } }, ...olderThan },
        include: THREAD_MESSAGE_INCLUDE,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: THREAD_PAGE_SIZE + 1,
      }),
      prisma.message.findMany({
        where: { ...where, deletedAt: null, hides: { none: { userId: user.id } }, ...newerThan },
        include: THREAD_MESSAGE_INCLUDE,
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        take: THREAD_PAGE_SIZE + 1,
      }),
    ]);
    const hasMore = older.length > THREAD_PAGE_SIZE;
    const hasMoreNewer = newer.length > THREAD_PAGE_SIZE;
    const page = [
      ...older.slice(0, THREAD_PAGE_SIZE).reverse(),
      target,
      ...newer.slice(0, THREAD_PAGE_SIZE),
    ];
    const [messages, unread] = await Promise.all([
      toThreadMessages(user, page, scope),
      resolveThreadUnreadCursor(user.id, input, where),
    ]);
    const mentionIds =
      unread.lastReadAt && unread.unreadCount === 0
        ? []
        : await unreadMentionIds(user.id, where, unread.lastReadAt);
    return {
      messages,
      hasMore,
      hasMoreNewer,
      lastReadAt: unread.lastReadAt,
      unreadCount: unread.unreadCount,
      mentionIds,
    };
    }
  }

  const rows = await prisma.message.findMany({
    where: { ...where, deletedAt: null, hides: { none: { userId: user.id } } },
    include: THREAD_MESSAGE_INCLUDE,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: THREAD_PAGE_SIZE + 1,
    ...(input.cursorId ? { cursor: { id: input.cursorId }, skip: 1 } : {}),
  });

  const hasMore = rows.length > THREAD_PAGE_SIZE;
  const page = rows.slice(0, THREAD_PAGE_SIZE).reverse();
  const [messages, unread] = await Promise.all([
    toThreadMessages(user, page, scope),
    input.cursorId
      ? Promise.resolve({ lastReadAt: null as string | null, unreadCount: 0 })
      : resolveThreadUnreadCursor(user.id, input, where),
  ]);
  const mentionIds =
    input.cursorId || (unread.lastReadAt && unread.unreadCount === 0)
      ? []
      : await unreadMentionIds(user.id, where, unread.lastReadAt);

  return {
    messages,
    hasMore,
    hasMoreNewer: false,
    lastReadAt: unread.lastReadAt,
    unreadCount: unread.unreadCount,
    mentionIds,
  };
}

// ─── Thread catch-up ─────────────────────────────────────────────────────────

/** More changes than this in one gap → the client reloads the newest page instead. */
const THREAD_CHANGES_CAP = 200;

export type ThreadChanges = {
  /** Created or changed (edit, reaction) after `since`, oldest → newest. */
  messages: ThreadMessage[];
  /** Deleted after `since`. */
  deletedIds: string[];
  /** Pass back as the next `since`. */
  serverTime: string;
  /** The change set was cut at THREAD_CHANGES_CAP; reload the newest page. */
  truncated: boolean;
};

/**
 * Everything that happened in a thread after `sinceIso` — new messages, edits,
 * reactions and deletions — so a client whose socket was asleep can reconcile
 * without reloading. `Message.updatedAt` moves on every one of those, which is
 * what makes a single column the cursor.
 */
export async function getThreadChangesSince(
  input: {
    taskId?: string | null;
    projectId?: string | null;
    conversationId?: string | null;
  },
  sinceIso: string,
): Promise<ThreadChanges> {
  const user = await requireUser();
  const since = new Date(sinceIso);
  if (Number.isNaN(since.getTime())) throw new Error("Invalid cursor");
  const scope = await resolveThreadScope(user, input);
  const { where } = scope;
  const serverTime = new Date();

  const [rows, deleted, hidden] = await Promise.all([
    prisma.message.findMany({
      where: { ...where, deletedAt: null, hides: { none: { userId: user.id } }, updatedAt: { gt: since } },
      include: THREAD_MESSAGE_INCLUDE,
      orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
      take: THREAD_CHANGES_CAP + 1,
    }),
    prisma.message.findMany({
      where: { ...where, deletedAt: { gt: since } },
      select: { id: true },
      orderBy: { deletedAt: "desc" },
      take: THREAD_CHANGES_CAP,
    }),
    prisma.messageHidden.findMany({
      where: { userId: user.id, createdAt: { gt: since }, message: where },
      select: { messageId: true },
      take: THREAD_CHANGES_CAP,
    }),
  ]);
  const truncated = rows.length > THREAD_CHANGES_CAP;
  const page = rows
    .slice(0, THREAD_CHANGES_CAP)
    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || (a.id < b.id ? -1 : 1));
  const messages = await toThreadMessages(user, page, scope);

  return {
    messages,
    deletedIds: [...new Set([...deleted.map((d) => d.id), ...hidden.map((h) => h.messageId)])],
    serverTime: serverTime.toISOString(),
    truncated,
  };
}

export type ImportantMessageDTO = {
  id: string;
  body: string;
  createdAt: string;
  authorName: string;
  threadId: string;
  threadName: string;
};

function threadIdForMessage(m: {
  conversationId: string | null;
  taskId: string | null;
  projectId: string | null;
}): string | null {
  if (m.conversationId) return `conv-${m.conversationId}`;
  if (m.taskId) return `task-${m.taskId}`;
  if (m.projectId) return `project-${m.projectId}`;
  return null;
}

async function userCanAccessMessage(
  user: { id: string; systemRole: string },
  message: {
    conversationId: string | null;
    projectId: string | null;
    taskId: string | null;
  },
): Promise<boolean> {
  const access = await resolveThreadAccess(user, message);
  return access.allowed;
}

export async function toggleImportantMessage(
  messageId: string,
): Promise<{ ok: true; important: boolean } | { ok: false; error: string }> {
  try {
    const user = await requireUser();
    const message = await prisma.message.findFirst({
      where: { id: messageId, deletedAt: null },
      select: {
        id: true,
        conversationId: true,
        projectId: true,
        taskId: true,
      },
    });
    if (!message) return { ok: false, error: "Message not found" };
    if (!(await userCanAccessMessage(user, message))) {
      return { ok: false, error: "Permission denied" };
    }

    const existing = await prisma.importantMessage.findUnique({
      where: {
        messageId_userId: { messageId, userId: user.id },
      },
    });
    if (existing) {
      await prisma.importantMessage.delete({ where: { id: existing.id } });
      return { ok: true, important: false };
    }
    await prisma.importantMessage.create({
      data: { messageId, userId: user.id },
    });
    return { ok: true, important: true };
  } catch (err) {
    console.error("[toggleImportantMessage]", err);
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Could not update",
    };
  }
}

export async function listImportantMessages(target?: {
  taskId?: string | null;
  projectId?: string | null;
  conversationId?: string | null;
}): Promise<ImportantMessageDTO[]> {
  const user = await requireUser();

  const threadFilter = target?.conversationId
    ? { conversationId: target.conversationId }
    : target?.taskId
      ? { taskId: target.taskId }
      : target?.projectId
        ? { projectId: target.projectId, conversationId: null }
        : undefined;

  const rows = await prisma.importantMessage.findMany({
    where: {
      userId: user.id,
      message: { ...(threadFilter ?? {}), deletedAt: null, hides: { none: { userId: user.id } } },
    },
    orderBy: { createdAt: "desc" },
    take: 100,
    include: {
      message: {
        select: {
          id: true,
          body: true,
          createdAt: true,
          conversationId: true,
          projectId: true,
          taskId: true,
          authorId: true,
          author: { select: { name: true, email: true } },
          attachments: LAST_MESSAGE_ATTACHMENT_SELECT,
          project: { select: { name: true } },
          conversation: {
            select: {
              title: true,
              kind: true,
              projectId: true,
              project: { select: { name: true } },
            },
          },
          task: { select: { title: true, taskNumber: true } },
        },
      },
    },
  });

  const accessible = await filterAccessibleMessageIds(
    user,
    rows.map((r) => r.message),
  );

  const out: ImportantMessageDTO[] = [];
  for (const row of rows) {
    const m = row.message;
    if (!accessible.has(m.id)) continue;
    const threadId = threadIdForMessage(m);
    if (!threadId) continue;
    const threadName = m.conversation
      ? (m.conversation.title ??
        m.conversation.project?.name ??
        m.project?.name ??
        "Chat")
      : m.task
        ? `#${m.task.taskNumber} ${m.task.title}`
        : (m.project?.name ?? "Chat");
    out.push({
      id: m.id,
      // Cards (reminders, comments, proof requests…) read as their summary,
      // not the payload they're stored as.
      body: inboxPreview(m.body, m.attachments),
      createdAt: m.createdAt.toISOString(),
      authorName: m.author.name ?? m.author.email ?? "Someone",
      threadId,
      threadName,
    });
  }
  return out;
}

async function filterAccessibleMessageIds(
  user: { id: string; systemRole: string },
  messages: Array<{
    id: string;
    conversationId: string | null;
    projectId: string | null;
    taskId: string | null;
  }>,
): Promise<Set<string>> {
  const convIds = [
    ...new Set(
      messages
        .map((m) => m.conversationId)
        .filter((id): id is string => Boolean(id)),
    ),
  ];
  const projectIds = [
    ...new Set(
      messages
        .map((m) => m.projectId)
        .filter((id): id is string => Boolean(id)),
    ),
  ];

  const [parts, convos] = await Promise.all([
    convIds.length
      ? prisma.conversationParticipant.findMany({
          where: { memberId: user.id, conversationId: { in: convIds } },
          select: { conversationId: true },
        })
      : [],
    convIds.length
      ? prisma.conversation.findMany({
          where: { id: { in: convIds } },
          select: { id: true, kind: true },
        })
      : [],
  ]);
  const partSet = new Set(parts.map((p) => p.conversationId));
  const convoById = new Map(convos.map((c) => [c.id, c]));
  const client = isClientUser(user);

  const projectOk = new Map<string, boolean>();
  await Promise.all(
    projectIds.map(async (pid) => {
      projectOk.set(pid, client ? false : await hasProjectAccess(pid));
    }),
  );

  const clientOk = new Map<string, boolean>();
  const clientConvIds = convos
    .filter((c) => c.kind === CLIENT_CONVERSATION_KIND)
    .map((c) => c.id);
  await Promise.all(
    clientConvIds.map(async (id) => {
      const access = await canAccessClientConversation(id, user);
      clientOk.set(id, access.ok);
    }),
  );

  const allowed = new Set<string>();
  for (const m of messages) {
    if (m.conversationId) {
      const convo = convoById.get(m.conversationId);
      if (!convo) continue;
      if (convo.kind === CLIENT_CONVERSATION_KIND) {
        if (clientOk.get(m.conversationId)) allowed.add(m.id);
        continue;
      }
      if (convo.kind === ANNOUNCEMENTS_CONVERSATION_KIND) {
        if (!client) allowed.add(m.id);
        continue;
      }
      if (partSet.has(m.conversationId)) allowed.add(m.id);
      continue;
    }
    if (m.projectId && projectOk.get(m.projectId)) allowed.add(m.id);
  }
  return allowed;
}

// ─── Task references (# picker in project channels) ─────────────────────────

export type TaskPickerItem = {
  id: string;
  number: number;
  title: string;
  statusName: string | null;
  statusColor: string | null;
};

export async function getProjectTaskRefs(
  projectId: string,
): Promise<TaskPickerItem[]> {
  const user = await requireUser();
  if (isClientUser(user)) throw new Error("Permission denied");
  if (!(await hasProjectAccess(projectId))) throw new Error("Permission denied");

  const tasks = await prisma.task.findMany({
    where: { projectId, archivedAt: null },
    orderBy: { taskNumber: "desc" },
    take: 100,
    select: { id: true, taskNumber: true, title: true, stage: true },
  });

  return tasks.map((t) => ({
    id: t.id,
    number: t.taskNumber,
    title: t.title,
    statusName: t.stage ? t.stage.replace(/_/g, " ") : null,
    statusColor: null,
  }));
}

// ─── Send ────────────────────────────────────────────────────────────────────

export async function sendMessage(
  input: SendMessageInput,
): Promise<ActionResult<MessageDTO>> {
  const result = await safeAction("Send Message", async () => {
    const user = await requireUser();

    const body = input.body.trim();
    const rawAttachments = input.attachments ?? [];
    if (!body && rawAttachments.length === 0) {
      throw new Error("Message is empty");
    }
    if (body.length > MAX_MESSAGE_CHARS) {
      throw new Error(messageTooLongError(body.length));
    }
    const attachmentCheck = validateMessageAttachments(rawAttachments, {
      r2PublicUrl: process.env.R2_PUBLIC_URL,
    });
    if (!attachmentCheck.ok) {
      throw new Error(attachmentCheck.error);
    }
    const attachmentsInput = attachmentCheck.attachments;
    const safeKind = resolveSafeMessageKind(
      input.kind,
      input._internalKindToken,
      INTERNAL_MESSAGE_KIND_TOKEN,
    );

    let taskId = input.taskId ?? null;
    let projectId = input.projectId ?? null;
    const conversationId = input.conversationId ?? null;
    let taskTitle = "";
    let taskNumber = 0;
    let projectName = "";
    let projectLogoUrl: string | null = null;
    let groupAvatarUrl: string | null = null;
    /** Group-conversation name for notification titles; "" for 1:1 DMs. */
    let groupName = "";
    let participantIds: string[] = [];
    let isClientRoom = false;
    /** Set only for announcement replies — narrows who gets notified. */
    let announcementReplyAuthorId: string | null = null;
    let noteCommentThreadId: string | null = null;
    let taskHighlightThreadId: string | null = null;
    let mentionProjectId: string | null = null;

    if (conversationId) {
      const convoMeta = await prisma.conversation.findUnique({
        where: { id: conversationId },
        select: {
          id: true,
          kind: true,
          isGroup: true,
          title: true,
          avatarUrl: true,
          archivedAt: true,
          projectId: true,
          participants: { select: { memberId: true } },
          project: { select: { name: true, logoUrl: true, clientChatEnabled: true } },
          noteCommentThread: {
            select: {
              id: true,
              note: { select: { projectId: true, title: true } },
            },
          },
          taskHighlightThread: {
            select: {
              id: true,
              task: { select: { projectId: true, title: true } },
            },
          },
        },
      });
      if (!convoMeta) throw new Error("Conversation not found");

      if (convoMeta.kind === ANNOUNCEMENTS_CONVERSATION_KIND) {
        if (!canReadAnnouncements(user)) throw new Error("Conversation not found");
        if (input.replyToId) {
          const parent = await prisma.message.findFirst({
            where: { id: input.replyToId, conversationId, deletedAt: null },
            select: { id: true, authorId: true },
          });
          if (!parent) throw new Error("You can only reply inside this channel");
          // A reply is a conversation with the thread, not company-wide news:
          // it pings the author and anyone named, never all of staff.
          announcementReplyAuthorId = parent.authorId;
        } else if (!canPostAnnouncement(user)) {
          throw new Error(
            "Only admins can post announcements — you can reply to one.",
          );
        }
        participantIds = await announcementAudienceIds();
        if (!participantIds.includes(user.id)) participantIds.push(user.id);
        groupName = ANNOUNCEMENTS_TITLE;
        taskId = null;
        projectId = null;
      } else if (convoMeta.kind === CLIENT_CONVERSATION_KIND) {
        const access = await assertCanPostClientConversation(conversationId, user);
        isClientRoom = true;
        participantIds = convoMeta.participants.map((p) => p.memberId);
        // Ensure the sender is in the notify set even for admins without a row.
        if (!participantIds.includes(user.id)) participantIds.push(user.id);
        taskId = null;
        projectId = convoMeta.projectId;
        projectName = access.project?.name ?? convoMeta.project?.name ?? "Client chat";
        projectLogoUrl = access.project?.logoUrl ?? convoMeta.project?.logoUrl ?? null;
        groupName = `${projectName} · Client`;
      } else {
        if (isClientUser(user)) throw new Error("Permission denied");
        const isParticipant = convoMeta.participants.some(
          (p) => p.memberId === user.id,
        );
        if (!isParticipant) throw new Error("Conversation not found");
        if (convoMeta.archivedAt) {
          throw new Error("This group chat is archived");
        }
        participantIds = convoMeta.participants.map((p) => p.memberId);
        if (convoMeta.isGroup) {
          groupName = convoMeta.title || "Group chat";
          groupAvatarUrl = convoMeta.avatarUrl ?? null;
        }
        taskId = null;
        projectId = null;

        const noteThread = convoMeta.noteCommentThread;
        if (noteThread) {
          noteCommentThreadId = noteThread.id;
          mentionProjectId = noteThread.note.projectId;
          if (!groupName) groupName = convoMeta.title || noteThread.note.title;
          const extraIds = await resolveProjectMentionIds(body, mentionProjectId);
          const newIds = extraIds.filter((id) => !participantIds.includes(id));
          if (newIds.length > 0) {
            await prisma.conversationParticipant.createMany({
              data: newIds.map((memberId) => ({ conversationId, memberId })),
              skipDuplicates: true,
            });
            participantIds.push(...newIds);
          }
          if (extraIds.length > 0) {
            await prisma.noteCommentSubscriber.createMany({
              data: extraIds.map((userId) => ({
                threadId: noteThread.id,
                userId,
              })),
              skipDuplicates: true,
            });
          }
        } else {
          const taskThread = convoMeta.taskHighlightThread;
          if (taskThread) {
            taskHighlightThreadId = taskThread.id;
            mentionProjectId = taskThread.task.projectId;
            if (!groupName) groupName = convoMeta.title || taskThread.task.title;
            const extraIds = await resolveProjectMentionIds(body, mentionProjectId);
            const newIds = extraIds.filter((id) => !participantIds.includes(id));
            if (newIds.length > 0) {
              await prisma.conversationParticipant.createMany({
                data: newIds.map((memberId) => ({ conversationId, memberId })),
                skipDuplicates: true,
              });
              participantIds.push(...newIds);
            }
            if (extraIds.length > 0) {
              await prisma.taskHighlightSubscriber.createMany({
                data: extraIds.map((userId) => ({
                  threadId: taskThread.id,
                  userId,
                })),
                skipDuplicates: true,
              });
            }
          }
        }
      }
    } else if (taskId) {
      if (isClientUser(user)) throw new Error("Permission denied");
      const task = await prisma.task.findFirst({
        where: { id: taskId },
        select: {
          id: true,
          title: true,
          taskNumber: true,
          projectId: true,
          project: {
            select: {
              name: true,
              logoUrl: true,
              contracts: { select: CONTRACT_SELECT },
            },
          },
        },
      });
      if (!task) throw new Error("Task not found");
      if (!(await hasProjectAccess(task.projectId)))
        throw new Error("Permission denied");
      if (!getActiveContract(task.project.contracts))
        throw new Error("This project is not active");
      projectId = task.projectId;
      taskTitle = task.title;
      taskNumber = task.taskNumber;
      projectName = task.project.name;
      projectLogoUrl = task.project.logoUrl;
    } else if (projectId) {
      if (isClientUser(user)) throw new Error("Permission denied");
      if (!(await hasProjectAccess(projectId)))
        throw new Error("Permission denied");
      const project = await prisma.project.findUnique({
        where: { id: projectId },
        select: {
          name: true,
          logoUrl: true,
          contracts: { select: CONTRACT_SELECT },
        },
      });
      if (!project) throw new Error("Project not found");
      if (!getActiveContract(project.contracts))
        throw new Error("This project is not active");
      projectName = project.name;
      projectLogoUrl = project.logoUrl;
    } else {
      throw new Error("No thread specified");
    }

    let mentionedIds: string[];
    if (isClientRoom) {
      // Mentions resolve against room participants only (@all = everyone in room).
      const raw = body.match(/@\[([^\]]+)\]\(([^)]+)\)/g) ?? [];
      const ids = new Set<string>();
      for (const token of raw) {
        const m = /@\[([^\]]+)\]\(([^)]+)\)/.exec(token);
        if (!m) continue;
        if (m[2] === ALL_MENTION_ID) {
          for (const id of participantIds) ids.add(id);
        } else if (participantIds.includes(m[2])) {
          ids.add(m[2]);
        }
      }
      mentionedIds = [...ids];
    } else {
      mentionedIds = await resolveProjectMentionIds(
        body,
        mentionProjectId ?? projectId,
      );
    }

    const clientMessageId = normalizeClientMessageId(input.clientMessageId);

    const findExistingByClientId = async (): Promise<MessageDTO | null> => {
      if (!clientMessageId) return null;
      const existing = await prisma.message.findUnique({
        where: {
          authorId_clientMessageId: { authorId: user.id, clientMessageId },
        },
        include: {
          author: { select: { id: true, name: true, email: true, imageUrl: true } },
          attachments: { select: ATTACHMENT_SELECT },
        },
      });
      if (!existing) return null;
      return {
        id: existing.id,
        clientMessageId: existing.clientMessageId,
        taskId: existing.taskId,
        projectId: existing.projectId,
        conversationId: existing.conversationId,
        kind: existing.kind,
        authorId: existing.authorId,
        authorName: existing.author.name ?? existing.author.email ?? "Someone",
        authorImageUrl: existing.author.imageUrl ?? null,
        body: toDisplayBody(existing.body),
        createdAt: existing.createdAt.toISOString(),
        attachments: existing.attachments.map(toMessageAttachment),
        replyToId: existing.replyToId ?? null,
        task:
          existing.taskId && existing.projectId
            ? { id: existing.taskId, projectId: existing.projectId, number: taskNumber, title: taskTitle }
            : null,
        mentions: parseMentionNames(existing.body),
      };
    };

    const existingDto = await findExistingByClientId();
    if (existingDto) return existingDto;

    let txResult: { dto: MessageDTO; event: Awaited<ReturnType<typeof writeMessageEvent>> };
    try {
      txResult = await prisma.$transaction(async (tx) => {
      const message = await tx.message.create({
        data: {
          taskId,
          projectId,
          conversationId,
          replyToId: input.replyToId ?? null,
          authorId: user.id,
          clientMessageId,
          body,
          searchText: messageSearchText(
            body,
            attachmentsInput.map((file) => file.filename),
          ),
          kind: safeKind,
          mentions: mentionedIds.length
            ? { create: mentionedIds.map((id) => ({ memberId: id })) }
            : undefined,
          attachments: attachmentsInput.length
            ? {
                create: attachmentsInput.map((a) => {
                  const audio = Boolean(a.mimeType?.startsWith("audio/"));
                  const durationMs = audio ? cleanVoiceDuration(a.durationMs) : null;
                  const waveform = durationMs != null ? cleanVoiceWaveform(a.waveform) : null;
                  return {
                    filename: a.filename,
                    url: a.url,
                    fileSize: a.fileSize ?? null,
                    mimeType: a.mimeType ?? null,
                    durationMs,
                    ...(waveform ? { waveform } : {}),
                  };
                }),
              }
            : undefined,
        },
        include: {
          author: { select: { id: true, name: true, email: true, imageUrl: true } },
          attachments: { select: ATTACHMENT_SELECT },
        },
      });

      const attachments: MessageAttachment[] = message.attachments.map(toMessageAttachment);

      const authorName = message.author.name ?? message.author.email ?? "Someone";
      const noteCommentPayload = isNoteCommentMessage(message.kind)
        ? decodeNoteCommentPayload(body)
        : null;
      const taskCommentPayload = isTaskCommentMessage(message.kind)
        ? decodeTaskCommentPayload(body)
        : null;
      const noteActivityPayload = isNoteActivityMessage(message.kind)
        ? decodeNoteActivityPayload(body)
        : null;
      const proofBypassPayload = isProofBypassMessage(message.kind)
        ? decodeProofBypassPayload(body)
        : null;
      const highlightPayload = noteCommentPayload ?? taskCommentPayload;
      const display = highlightPayload
        ? highlightPayload.comment
        : noteActivityPayload
          ? noteActivityPreview(noteActivityPayload)
          : proofBypassPayload
            ? proofBypassPreview(proofBypassPayload)
            : toDisplayBody(body);
      const previewText =
        (noteCommentPayload
          ? noteCommentPreview(noteCommentPayload)
          : taskCommentPayload
            ? taskCommentPreview(taskCommentPayload)
            : noteActivityPayload
              ? noteActivityPreview(noteActivityPayload)
              : proofBypassPayload
                ? proofBypassPreview(proofBypassPayload)
                : display) || (attachments.length > 0 ? attachmentPreviewLabel(attachments[0]) : "");
      const preview =
        previewText.length > 80 ? previewText.slice(0, 80) + "…" : previewText;

      if (noteCommentThreadId) {
        await tx.noteComment.create({
          data: {
            threadId: noteCommentThreadId,
            userId: user.id,
            content: display,
            messageId: message.id,
            ...(mentionedIds.length
              ? {
                  mentions: {
                    create: mentionedIds.map((id) => ({ userId: id })),
                  },
                }
              : {}),
          },
        });
      }

      if (taskHighlightThreadId) {
        await tx.taskHighlightComment.create({
          data: {
            threadId: taskHighlightThreadId,
            userId: user.id,
            content: display,
            messageId: message.id,
            ...(mentionedIds.length
              ? {
                  mentions: {
                    create: mentionedIds.map((id) => ({ userId: id })),
                  },
                }
              : {}),
          },
        });
      }

      let replyAuthorId: string | null = announcementReplyAuthorId;
      let replyPreview: ReplyPreview | null = null;
      if (input.replyToId) {
        const parent = await tx.message.findFirst({
          where: {
            id: input.replyToId,
            deletedAt: null,
            ...(conversationId
              ? { conversationId }
              : {
                  projectId,
                  conversationId: null,
                  ...(taskId ? { taskId } : { taskId: null }),
                }),
          },
          select: {
            id: true,
            authorId: true,
            body: true,
            author: { select: { name: true, email: true } },
            attachments: { select: ATTACHMENT_SELECT },
          },
        });
        if (parent) {
          if (!replyAuthorId && parent.authorId !== user.id) {
            replyAuthorId = parent.authorId;
          }
          replyPreview = {
            id: parent.id,
            authorId: parent.authorId,
            authorName: parent.author.name ?? parent.author.email ?? "Someone",
            body: toDisplayBody(parent.body),
            attachments: parent.attachments.map(toMessageAttachment),
          };
        }
      }

      const dto: MessageDTO = {
        id: message.id,
        clientMessageId: message.clientMessageId,
        taskId,
        projectId,
        conversationId,
        kind: message.kind,
        authorId: user.id,
        authorName,
        authorImageUrl: message.author.imageUrl ?? null,
        body: display,
        createdAt: message.createdAt.toISOString(),
        attachments,
        replyToId: input.replyToId ?? null,
        replyTo: replyPreview,
        task:
          taskId && projectId
            ? { id: taskId, projectId, number: taskNumber, title: taskTitle }
            : null,
        mentions: parseMentionNames(body),
        noteComment: noteCommentPayload,
        taskComment: taskCommentPayload,
        noteActivity: noteActivityPayload,
        proofBypass: proofBypassPayload,
      };

      // Recipients + notification. The per-thread level (all / mentions / none)
      // decides who actually gets one. Default is every message. Project and
      // task candidates are every non-client member, so someone who left the
      // default really gets every message, and Mentions only keeps `namedIds`.
      let url: string;
      let threadId: string;
      let recipients: string[];
      /** Body @mentions plus the person a reply answers. Mentions level keys on this. */
      let namedIds: string[] = mentionedIds;
      if (conversationId) {
        url = `/dashboard/messages/conv-${conversationId}`;
        threadId = `conv-${conversationId}`;
        if (announcementReplyAuthorId) {
          namedIds = [...new Set([announcementReplyAuthorId, ...mentionedIds])];
          recipients = namedIds.filter((id) => id !== user.id);
        } else {
          recipients = participantIds.filter((id) => id !== user.id);
        }
      } else {
        url = taskId
          ? `/dashboard/projects/${projectId}/tasks/${taskId}`
          : `/dashboard/messages/project-${projectId}`;
        threadId = taskId ? `task-${taskId}` : `project-${projectId}`;
        const members = projectId
          ? await prisma.projectMember.findMany({
              where: { projectId, user: { systemRole: { not: "CLIENT" } } },
              select: { userId: true },
            })
          : [];
        recipients = [
          ...new Set([...members.map((m) => m.userId), ...mentionedIds]),
        ].filter((id) => id !== user.id);
      }
      if (replyAuthorId) namedIds = [...new Set([replyAuthorId, ...namedIds])];

      const notifyType = input.kind === "rejection" ? "rejection" : "message";
      // Slack-shaped banner. The bold line is the room. The sender leads the
      // message. A direct message has no room, so the bold line is the person.
      const place = conversationId ? groupName || null : projectName || "Project";
      const messageText =
        input.kind === "rejection"
          ? `declined "${taskTitle}"`
          : taskTitle
            ? `"${taskTitle}" — ${preview}`
            : preview;
      const { title, notifBody } = chatPushFields({
        authorName,
        place,
        message: messageText,
      });
      // DMs and groups show the sender's face; project threads show the project
      // logo. The service worker falls back to the app icon when neither exists.
      const notifIcon =
        (isClientRoom
          ? (projectLogoUrl ?? message.author.imageUrl)
          : conversationId
            ? (groupAvatarUrl ?? message.author.imageUrl)
            : (projectLogoUrl ?? message.author.imageUrl)) ?? undefined;

      const uniqueRecipients = [...new Set(recipients)];

      // Everything that must happen now that the message exists — the live
      // broadcast and the notification fan-out — is recorded as ONE event row in
      // this same transaction. The worker delivers it and retries, so a
      // Centrifugo hiccup or a replica restart during a deploy can no longer
      // lose it. The sender still sees their own bubble at once from the client
      // outbox, and the message itself is already in Postgres.
      const threadChannels: string[] = [];
      if (taskId) threadChannels.push(taskChannel(taskId));
      if (projectId && !conversationId) threadChannels.push(projectChannel(projectId));
      if (conversationId) threadChannels.push(conversationChannel(conversationId));
      const publishes: MessageEventPublish[] = [
        { channels: threadChannels, data: { type: "message.new", message: dto } },
      ];

      const event = await writeMessageEvent(tx, {
        kind: "message.new",
        messageId: message.id,
        payload: {
          v: 1,
          publishes,
          fanOut: {
            conversationId,
            projectId,
            taskId,
            userId: user.id,
            isClientRoom,
            participantIds,
            uniqueRecipients,
            mentionedIds: namedIds.filter((id) => id !== user.id),
            inboxMentionIds: message.kind === "note_activity" ? [] : mentionedIds.filter((id) => id !== user.id),
            skipMobile: Boolean(noteCommentThreadId || taskHighlightThreadId),
            notifyType,
            title,
            notifBody,
            url,
            threadId,
            authorName,
            preview,
            notifIcon,
            messageCreatedAt: message.createdAt.toISOString(),
          },
        },
      });

      return { dto, event };
      });
    } catch (err) {
      if (isClientMessageIdUniqueError(err)) {
        const dup = await findExistingByClientId();
        if (dup) return dup;
      }
      throw err;
    }

    const { dto, event } = txResult;

    // After commit. Fire-and-forget so a slow Redis never stalls the HTTP send
    // tick; the outbox row is already committed and the worker sweeps every 20s.
    void dispatchMessageEvents([event]);

    return dto;
  });
  if (!result.ok) {
    // One structured line per failed send, with the sizes involved, so "long
    // messages cannot be sent" can be answered from the logs instead of guessed.
    console.error(
      "[send-failure]",
      JSON.stringify({
        error: result.error,
        bodyLength: input.body?.length ?? 0,
        attachmentCount: input.attachments?.length ?? 0,
        attachmentBytes: (input.attachments ?? []).reduce(
          (sum, a) => sum + (typeof a.fileSize === "number" ? a.fileSize : 0),
          0,
        ),
        kind: input.kind ?? "message",
        thread: input.conversationId
          ? `conv-${input.conversationId}`
          : input.taskId
            ? `task-${input.taskId}`
            : input.projectId
              ? `project-${input.projectId}`
              : null,
      }),
    );
  }
  return result;
}

/**
 * Live "is typing…" for a chat channel. Published from the server so it works
 * even when the browser cannot publish on the Centrifugo subscription
 * (client rooms often fail that path). skip_history so it never replays.
 */
export async function publishTypingEvent(channel: string): Promise<void> {
  const user = await requireUser();
  const trimmed = channel.trim();
  if (!trimmed) return;

  const idx = trimmed.indexOf(":");
  if (idx === -1) return;
  const namespace = trimmed.slice(0, idx);
  const rest = trimmed.slice(idx + 1);
  if (!rest) return;

  const extraUserChannels: string[] = [];

  if (namespace === "conv") {
    const conversationId = rest;

    const convo = await prisma.conversation.findUnique({
      where: { id: conversationId },
      select: {
        kind: true,
        participants: { select: { memberId: true } },
      },
    });
    if (!convo) return;
    if (convo.kind === CLIENT_CONVERSATION_KIND) {
      const access = await canAccessClientConversation(conversationId, user);
      if (!access.ok || !access.canPost) return;
    } else if (
      isClientUser(user) ||
      !convo.participants.some((p) => p.memberId === user.id)
    ) {
      return;
    }

    // Also on each participant's own channel, so the inbox list shows typing
    // for people who do not have this thread open.
    for (const p of convo.participants) {
      if (p.memberId !== user.id) extraUserChannels.push(userChannel(p.memberId));
    }
  } else if (namespace === "project") {
    if (isClientUser(user)) return;
    if (!(await hasProjectAccess(rest))) return;
    const members = await prisma.projectMember.findMany({
      where: {
        projectId: rest,
        role: { not: "CLIENT" },
        user: { systemRole: { not: "CLIENT" } },
        OR: [{ roleId: null }, { projectRole: { isClient: false } }],
      },
      select: { userId: true },
    });
    for (const member of members) {
      if (member.userId !== user.id) extraUserChannels.push(userChannel(member.userId));
    }
  } else if (namespace === "task") {
    if (isClientUser(user)) return;
    const task = await prisma.task.findFirst({
      where: { id: rest },
      select: { projectId: true },
    });
    if (!task || !(await hasProjectAccess(task.projectId))) return;
  } else {
    return;
  }

  await broadcastEphemeral(
    [trimmed, ...extraUserChannels],
    {
      type: TYPING_EVENT,
      memberId: user.id,
      name: user.name?.trim() || user.email,
      channel: trimmed,
    },
  );
}

// ─── Read state ───────────────────────────────────────────────────────────────

/**
 * Marks a thread's notifications as read. Deliberately a client-initiated
 * action rather than a side effect of rendering the thread page: Next.js
 * prefetches thread pages from the inbox list, and a prefetch must never count
 * as reading. The client calls this only while the thread is actually visible
 * (and again when messages arrive while the user is watching).
 */
export async function markThreadRead(target: {
  taskId?: string | null;
  projectId?: string | null;
  conversationId?: string | null;
}): Promise<{ unread: number; inboxUnread: number } | void> {
  const user = await requireUser();

  const access = await resolveThreadAccess(user, target);
  if (!access.allowed) throw new Error("Permission denied");

  const linkUrl = target.conversationId
    ? `/dashboard/messages/conv-${target.conversationId}`
    : target.taskId
      ? `/dashboard/projects/${target.projectId}/tasks/${target.taskId}`
      : target.projectId
        ? `/dashboard/messages/project-${target.projectId}`
        : null;
  if (!linkUrl) return;

  // An admin on "view as" reads with the other person's identity. Marking
  // anything read here would clear THEIR unread badges on all of THEIR devices
  // ("someone else read my notification"). Look, don't touch.
  if (await isImpersonating()) {
    console.info(`[read-state] view-as: skipped markThreadRead for ${user.id} on ${linkUrl}`);
    return;
  }

  const now = new Date();

  const inboxThreadId = target.conversationId
    ? `conv-${target.conversationId}`
    : target.taskId
      ? `task-${target.taskId}`
      : target.projectId
        ? `project-${target.projectId}`
        : null;
  if (inboxThreadId) {
    await prisma.chatReadCursor.upsert({
      where: {
        userId_threadId: { userId: user.id, threadId: inboxThreadId },
      },
      create: {
        userId: user.id,
        threadId: inboxThreadId,
        lastReadAt: now,
        lastDeliveredAt: now,
        markedUnread: false,
      },
      update: { lastReadAt: now, lastDeliveredAt: now, markedUnread: false },
    });
  }

  // Advance participant cursor (DMs/groups) and broadcast `thread.read` on
  // both conversations and project chats so senders see live blue ticks.
  if (target.conversationId) {
    await prisma.conversationParticipant.updateMany({
      where: { conversationId: target.conversationId, memberId: user.id },
      data: { lastReadAt: now },
    });
    void broadcast([conversationChannel(target.conversationId)], {
      type: "thread.read",
      memberId: user.id,
      lastReadAt: now.toISOString(),
    });
  } else if (target.projectId && !target.taskId) {
    void broadcast([projectChannel(target.projectId)], {
      type: "thread.read",
      memberId: user.id,
      lastReadAt: now.toISOString(),
    });
  }

  // Only the caller's own notification rows are touched, so no further access
  // checks are needed. Always publish even when there are no rows — other tabs
  // still need the lastReadAt-driven inbox count.
  const toMark = await prisma.notification.findMany({
    where: { recipientId: user.id, read: false, linkUrl },
    select: { id: true, tag: true },
  });
  if (toMark.length > 0) {
    await prisma.notification.updateMany({
      where: { recipientId: user.id, read: false, linkUrl },
      data: { read: true, readAt: now },
    });
  }
  const { unread, inboxUnread } = await unreadCountsFor(user.id);
  const pushTag = threadPushTag(target);
  const tags = [
    ...new Set(
      [
        ...toMark.map((n) => n.tag),
        pushTag,
      ].filter((t): t is string => !!t),
    ),
  ];
  // Sync read-state to the user's other devices/tabs (bell + app badge +
  // inbox list) and let them close the matching OS push banners by tag.
  void publish(userChannel(user.id), {
    type: NOTIFICATION_READ,
    ids: toMark.map((n) => n.id),
    tags,
    linkUrls: [linkUrl],
    unread,
    inboxUnread,
  });
  // Phones that are closed cannot hear the event above; push them the new
  // badge number so the app icon matches what was just read here.
  if (inboxThreadId) enqueueMobileBadgeSync(user.id);
  return { unread, inboxUnread };
}

/**
 * Flag a chat so it looks unread on this account. Does not move lastReadAt
 * and does not publish thread.read, so the other person's receipt stays.
 */
export async function markThreadUnread(threadId: string): Promise<void> {
  const user = await requireUser();
  if (await isImpersonating()) return;

  const meta = await resolveMobileThreadMeta(threadId);
  const target = meta.target;
  const inboxThreadId = target.conversationId
    ? `conv-${target.conversationId}`
    : target.projectId && !target.taskId
      ? `project-${target.projectId}`
      : null;
  if (!inboxThreadId) return;

  const existing = await prisma.chatReadCursor.findUnique({
    where: { userId_threadId: { userId: user.id, threadId: inboxThreadId } },
    select: { threadId: true },
  });

  let clientRoomNeverOpened = false;
  if (!existing && target.conversationId) {
    const conv = await prisma.conversation.findUnique({
      where: { id: target.conversationId },
      select: { kind: true },
    });
    if (conv?.kind === CLIENT_CONVERSATION_KIND) {
      const foreign = await prisma.message.count({
        where: {
          conversationId: target.conversationId,
          deletedAt: null,
          authorId: { not: user.id },
        },
      });
      clientRoomNeverOpened = foreign > 0;
    }
  }

  const plan = unreadMarkPlan({ hasCursor: Boolean(existing), clientRoomNeverOpened });
  if (plan === "skip") return;
  if (plan === "flag") {
    await prisma.chatReadCursor.update({
      where: { userId_threadId: { userId: user.id, threadId: inboxThreadId } },
      data: { markedUnread: true },
    });
    return;
  }
  await prisma.chatReadCursor.create({
    data: {
      userId: user.id,
      threadId: inboxThreadId,
      lastReadAt: new Date(),
      markedUnread: true,
    },
  });
}

/** Unread chats across the inbox (note-comment threads excluded). */
export async function getInboxUnreadCount(): Promise<number> {
  const user = await requireUser();
  return countUnreadInboxChats(user.id);
}

/**
 * Edit own message body. There is no time limit. Sets updatedAt via Prisma.
 */
export async function editMessage(
  messageId: string,
  body: string,
): Promise<ActionResult<{ id: string; body: string; updatedAt: string }>> {
  return safeAction("Edit message", async () => {
    const user = await requireUser();
    const trimmed = body.trim();
    if (!trimmed) throw new Error("Message cannot be empty");

    const message = await prisma.message.findFirst({
      where: { id: messageId, deletedAt: null },
      select: {
        id: true,
        authorId: true,
        conversationId: true,
        projectId: true,
        taskId: true,
        kind: true,
        conversation: { select: { projectId: true } },
        attachments: { select: { filename: true } },
      },
    });
    if (!message) throw new Error("Message not found");
    if (message.authorId !== user.id)
      throw new Error("You can only edit your own messages");
    if (message.kind !== "message")
      throw new Error("This message cannot be edited");
    if (message.conversationId) {
      const convo = await prisma.conversation.findUnique({
        where: { id: message.conversationId },
        select: { kind: true },
      });
      if (convo?.kind === CLIENT_CONVERSATION_KIND) {
        await assertCanPostClientConversation(message.conversationId, user);
      }
    }

    const { updated, event } = await prisma.$transaction(async (tx) => {
      const updated = await tx.message.update({
        where: { id: message.id },
        data: {
          body: trimmed,
          editedAt: new Date(),
          searchText: messageSearchText(
            trimmed,
            message.attachments.map((file) => file.filename),
          ),
        },
        select: { id: true, body: true, updatedAt: true },
      });

      const channels: string[] = [];
      if (message.taskId) channels.push(taskChannel(message.taskId));
      if (message.projectId) channels.push(projectChannel(message.projectId));
      if (message.conversationId)
        channels.push(conversationChannel(message.conversationId));
      const publishes: MessageEventPublish[] = [
        {
          channels,
          data: {
            type: "message.updated",
            messageId: updated.id,
            body: toDisplayBody(updated.body),
            updatedAt: updated.updatedAt.toISOString(),
            edited: true,
          },
        },
      ];

      const event = await writeMessageEvent(tx, {
        kind: "message.updated",
        messageId: updated.id,
        payload: { v: 1, publishes },
      });
      return { updated, event };
    });
    await dispatchMessageEvents([event]);

    return {
      id: updated.id,
      body: toDisplayBody(updated.body),
      updatedAt: updated.updatedAt.toISOString(),
    };
  });
}

// ─── Reactions ────────────────────────────────────────────────────────────────

/**
 * Inbox payload for whatever is now the latest activity in this message's
 * thread: the newest reaction, or the newest message when that is newer.
 */
async function reactionInboxJob(
  tx: Prisma.TransactionClient,
  message: {
    taskId: string | null;
    projectId: string | null;
    conversationId: string | null;
  },
): Promise<ReactionInboxJob | null> {
  if (!message.conversationId && !message.projectId) return null;
  const scope = message.conversationId
    ? { conversationId: message.conversationId }
    : { projectId: message.projectId!, conversationId: null };

  let oneToOne = false;
  let clientRoom = false;
  let isStandaloneGroup = false;
  let recipientIds: string[] = [];
  if (message.conversationId) {
    const convo = await tx.conversation.findUnique({
      where: { id: message.conversationId },
      select: {
        kind: true,
        isGroup: true,
        projectId: true,
        noteCommentThread: { select: { id: true } },
        taskHighlightThread: { select: { id: true } },
        participants: { select: { memberId: true } },
      },
    });
    if (!convo) return null;
    clientRoom = convo.kind === CLIENT_CONVERSATION_KIND;
    isStandaloneGroup = convo.kind === GROUP_CONVERSATION_KIND;
    oneToOne =
      convo.kind === "direct" &&
      !convo.isGroup &&
      !convo.projectId &&
      !convo.noteCommentThread &&
      !convo.taskHighlightThread;
    recipientIds = convo.participants.map((p) => p.memberId);
  } else {
    const members = await tx.projectMember.findMany({
      where: {
        projectId: message.projectId!,
        role: { not: "CLIENT" },
        user: { systemRole: { not: "CLIENT" } },
        OR: [{ roleId: null }, { projectRole: { isClient: false } }],
      },
      select: { userId: true },
    });
    recipientIds = members.map((m) => m.userId);
  }
  if (recipientIds.length === 0) return null;

  const [latestMessage, latestReaction] = await Promise.all([
    tx.message.findFirst({
      where: { ...scope, deletedAt: null },
      orderBy: { createdAt: "desc" },
      select: {
        body: true,
        kind: true,
        createdAt: true,
        author: { select: { id: true, name: true, email: true } },
        attachments: LAST_MESSAGE_ATTACHMENT_SELECT,
      },
    }),
    tx.messageReaction.findFirst({
      where: { message: { ...scope, deletedAt: null } },
      orderBy: { createdAt: "desc" },
      select: {
        emoji: true,
        createdAt: true,
        memberId: true,
        member: { select: { name: true, email: true } },
        message: {
          select: {
            body: true,
            attachments: LAST_MESSAGE_ATTACHMENT_SELECT,
          },
        },
      },
    }),
  ]);

  const threadId = message.conversationId
    ? `conv-${message.conversationId}`
    : `project-${message.projectId}`;
  const kind: ReactionInboxJob["kind"] = clientRoom
    ? "client"
    : isStandaloneGroup
      ? "group"
      : message.conversationId
        ? "direct"
        : "project";
  const base = {
    threadId,
    projectId: message.projectId,
    taskId: message.taskId,
    conversationId: message.conversationId,
    kind,
    oneToOne,
    recipientIds,
  };

  const messageAt = latestMessage?.createdAt.getTime() ?? 0;
  const reactedAt = latestReaction?.createdAt.getTime() ?? 0;
  if (latestReaction && reactedAt > messageAt) {
    return {
      ...base,
      actorId: latestReaction.memberId,
      actorName: latestReaction.member.name ?? latestReaction.member.email,
      emoji: latestReaction.emoji,
      excerpt: reactionExcerpt(
        inboxPreview(
          latestReaction.message.body,
          latestReaction.message.attachments,
        ),
      ),
      lastAt: latestReaction.createdAt.toISOString(),
      fallback: null,
    };
  }
  if (!latestMessage) return null;
  return {
    ...base,
    actorId: latestMessage.author.id,
    actorName: latestMessage.author.name ?? latestMessage.author.email,
    emoji: "",
    excerpt: "",
    lastAt: latestMessage.createdAt.toISOString(),
    fallback: {
      lastMessage: inboxPreview(latestMessage.body, latestMessage.attachments),
      lastAuthor: inboxLastAuthor(latestMessage, { clientRoom }),
      authorId: latestMessage.author.id,
      lastAt: latestMessage.createdAt.toISOString(),
    },
  };
}

export async function toggleReaction(
  messageId: string,
  emoji: string,
): Promise<ActionResult<{ messageId: string; reactions: ReactionSummary[] }>> {
  return safeAction("React", async () => {
    const user = await requireUser();

    if (!ALLOWED_EMOJIS.includes(emoji)) throw new Error("Invalid reaction");

    const message = await prisma.message.findFirst({
      where: { id: messageId, deletedAt: null },
      select: { id: true, taskId: true, projectId: true, conversationId: true },
    });
    if (!message) throw new Error("Message not found");

    const access = await resolveThreadAccess(user, message);
    if (!access.allowed || (access.isClientRoom && !access.canPost)) {
      throw new Error("Permission denied");
    }

    const { reactions, event } = await prisma.$transaction(async (tx) => {
      const existing = await tx.messageReaction.findFirst({
        where: { messageId, memberId: user.id },
        orderBy: { createdAt: "desc" },
        select: { id: true, emoji: true },
      });
      if (existing && existing.emoji === emoji) {
        await tx.messageReaction.deleteMany({ where: { messageId, memberId: user.id } });
      } else if (existing) {
        await tx.messageReaction.update({
          where: { id: existing.id },
          data: { emoji, createdAt: new Date() },
        });
        await tx.messageReaction.deleteMany({
          where: { messageId, memberId: user.id, id: { not: existing.id } },
        });
      } else {
        await tx.messageReaction.create({
          data: { messageId, memberId: user.id, emoji },
        });
      }

      // The reaction lives on its own table; touching the message moves its
      // updatedAt so an offline client's "changes since" picks this up.
      await tx.message.update({
        where: { id: messageId },
        data: { updatedAt: new Date() },
        select: { id: true },
      });

      const all = await tx.messageReaction.findMany({
        where: { messageId },
        select: { emoji: true, memberId: true },
        orderBy: { createdAt: "asc" },
      });
      const byEmoji = new Map<string, string[]>();
      for (const r of all) {
        const list = byEmoji.get(r.emoji) ?? [];
        list.push(r.memberId);
        byEmoji.set(r.emoji, list);
      }
      const reactions: ReactionSummary[] = [...byEmoji.entries()].map(
        ([e, memberIds]) => ({ emoji: e, memberIds }),
      );

      const channels: string[] = [];
      if (message.taskId) channels.push(taskChannel(message.taskId));
      if (message.projectId) channels.push(projectChannel(message.projectId));
      if (message.conversationId)
        channels.push(conversationChannel(message.conversationId));
      const reactionInbox = await reactionInboxJob(tx, message);
      const event = await writeMessageEvent(tx, {
        kind: "reaction.updated",
        messageId,
        payload: {
          v: 1,
          publishes: [
            { channels, data: { type: "reaction.updated", messageId, reactions } },
          ],
          ...(reactionInbox ? { reactionInbox } : {}),
        },
      });
      return { reactions, event };
    });
    void dispatchMessageEvents([event]);

    return { messageId, reactions };
  });
}

export async function deleteMessage(
  messageId: string,
  scope: "me" | "everyone" = "everyone",
): Promise<ActionResult<void>> {
  return safeAction("Delete message", async () => {
    const user = await requireUser();

    const message = await prisma.message.findFirst({
      where: { id: messageId, deletedAt: null },
      select: {
        id: true,
        authorId: true,
        createdAt: true,
        conversationId: true,
        projectId: true,
        taskId: true,
      },
    });
    if (!message) throw new Error("Message not found");
    await assertCanReadMessage(user, message);

    if (scope === "me" || !canDeleteForEveryone(message.createdAt, message.authorId, user.id)) {
      if (scope === "everyone") {
        throw new Error("This message can only be deleted for you now");
      }
      await prisma.messageHidden.upsert({
        where: { messageId_userId: { messageId: message.id, userId: user.id } },
        create: { messageId: message.id, userId: user.id },
        update: {},
      });
      return;
    }

    if (message.conversationId) {
      const convo = await prisma.conversation.findUnique({
        where: { id: message.conversationId },
        select: { kind: true },
      });
      if (convo?.kind === CLIENT_CONVERSATION_KIND) {
        await assertCanPostClientConversation(message.conversationId, user);
      }
    }

    const channels: string[] = [];
    if (message.taskId) channels.push(taskChannel(message.taskId));
    if (message.projectId) channels.push(projectChannel(message.projectId));
    if (message.conversationId)
      channels.push(conversationChannel(message.conversationId));

    const event = await prisma.$transaction(async (tx) => {
      // Tombstone, not a hard delete: a client that was offline learns about
      // the removal through getThreadChangesSince. Readers filter deletedAt.
      await tx.message.update({
        where: { id: message.id },
        data: { deletedAt: new Date() },
        select: { id: true },
      });
      await tx.importantMessage.deleteMany({ where: { messageId: message.id } });
      return writeMessageEvent(tx, {
        kind: "message.deleted",
        messageId: message.id,
        payload: {
          v: 1,
          publishes: [
            { channels, data: { type: "message.deleted", messageId: message.id } },
          ],
        },
      });
    });
    await dispatchMessageEvents([event]);
  });
}

async function assertCanReadMessage(
  user: { id: string; systemRole: string },
  message: { authorId: string; conversationId: string | null; projectId: string | null },
) {
  if (message.authorId === user.id) return;
  if (message.conversationId === ANNOUNCEMENTS_CONVERSATION_ID) {
    if (!canReadAnnouncements(user)) throw new Error("Permission denied");
    return;
  }
  if (message.conversationId) {
    const convo = await prisma.conversation.findUnique({
      where: { id: message.conversationId },
      select: { kind: true },
    });
    if (!convo) throw new Error("Permission denied");
    if (convo.kind === CLIENT_CONVERSATION_KIND) {
      const access = await canAccessClientConversation(message.conversationId, user);
      if (!access.ok) throw new Error("Permission denied");
      return;
    }
    const part = await prisma.conversationParticipant.findFirst({
      where: { conversationId: message.conversationId, memberId: user.id },
      select: { id: true },
    });
    if (!part) throw new Error("Permission denied");
    return;
  }
  if (message.projectId) {
    if (!(await hasProjectAccess(message.projectId))) throw new Error("Permission denied");
    return;
  }
  throw new Error("Permission denied");
}

// ─── Inbox ─────────────────────────────────────────────────────────────────

export type InboxThread = {
  id: string; // project-<id> | conv-<id>
  kind: "project" | "direct" | "group" | "client" | "announcements";
  /** A 1:1 direct message. Search lists these under People, not Chats. */
  oneToOne?: boolean;
  name: string;
  subtitle: string;
  projectId: string | null;
  conversationId: string | null;
  logoUrl: string | null;
  peerImageUrl: string | null;
  peerMemberIds: string[];
  lastMessage: string;
  lastAuthor: string;
  lastAt: string;
  unread: number;
  avatar: string;
  initials: string;
  inactive: boolean;
  /** Client rooms: true when the viewer can open the thread but not post. */
  readOnly?: boolean;
  /** A note's comment thread. The mobile inbox leaves these out; the panel keeps them. */
  noteComment?: boolean;
  /** Personal reminder. The unread count can still be zero; their receipt is unchanged. */
  markedUnread?: boolean;
  /** An unread message in this thread @mentions the viewer. A plain reply does not. */
  mentionUnread?: boolean;
  /** Resolved per-thread level. Missing means every message. */
  notifications?: ThreadNotificationLevel;
};

/** When a reaction is newer than the last message, the row preview becomes that sentence. */
async function withReactionActivity(userId: string, threads: InboxThread[]): Promise<InboxThread[]> {
  const convIds = [...new Set(threads.flatMap((t) => (t.conversationId ? [t.conversationId] : [])))];
  const projectIds = [
    ...new Set(
      threads.flatMap((t) => (t.conversationId == null && t.projectId ? [t.projectId] : [])),
    ),
  ];
  if (convIds.length === 0 && projectIds.length === 0) return threads;
  const convFilter = convIds.length
    ? Prisma.sql`m."conversationId" IN (${Prisma.join(convIds)})`
    : Prisma.sql`FALSE`;
  const projectFilter = projectIds.length
    ? Prisma.sql`(m."conversationId" IS NULL AND m."projectId" IN (${Prisma.join(projectIds)}))`
    : Prisma.sql`FALSE`;
  const rows = await prisma.$queryRaw<
    Array<{
      key: string;
      reactedAt: Date;
      emoji: string;
      actorId: string;
      actorName: string;
      body: string;
    }>
  >`
    SELECT DISTINCT ON (key)
      CASE
        WHEN m."conversationId" IS NOT NULL THEN 'conv-' || m."conversationId"
        ELSE 'project-' || m."projectId"
      END AS key,
      r."createdAt" AS "reactedAt",
      r.emoji,
      r."memberId" AS "actorId",
      COALESCE(u.name, u.email) AS "actorName",
      m.body
    FROM "MessageReaction" r
    JOIN "Message" m ON m.id = r."messageId"
    JOIN "User" u ON u.id = r."memberId"
    WHERE m."deletedAt" IS NULL
      AND NOT EXISTS (
        SELECT 1 FROM "MessageHidden" h
        WHERE h."messageId" = m.id AND h."userId" = ${userId}
      )
      AND (${convFilter} OR ${projectFilter})
    ORDER BY key, r."createdAt" DESC
  `;
  const byThread = new Map(rows.map((row) => [row.key, row]));
  return threads.map((thread) => {
    const row = byThread.get(thread.id);
    if (!row) return thread;
    const reactedAt = new Date(row.reactedAt).getTime();
    const messageAt = thread.lastAt ? new Date(thread.lastAt).getTime() : 0;
    if (!(reactedAt > messageAt)) return thread;
    return {
      ...thread,
      lastMessage: reactionPreviewLine({
        oneToOne: thread.oneToOne === true,
        actorIsViewer: row.actorId === userId,
        actorName: row.actorName,
        emoji: row.emoji,
        excerpt: reactionExcerpt(inboxPreview(row.body)),
      }),
      lastAuthor: "",
      lastAt: new Date(row.reactedAt).toISOString(),
    };
  });
}

export async function getInboxThreads(): Promise<InboxThread[]> {
  const user = await requireUser();
  const client = isClientUser(user);

  const unreadMap = await countInboxMessageUnreads(user.id);

  // Clients only see enabled client rooms they participate in.
  if (client) {
    const loadClientConversations = () =>
      prisma.conversation.findMany({
        where: {
          kind: CLIENT_CONVERSATION_KIND,
          participants: { some: { memberId: user.id } },
          project: { clientChatEnabled: true },
        },
        orderBy: { updatedAt: "desc" },
        take: 200,
        include: {
          project: {
            select: {
              id: true,
              name: true,
              logoUrl: true,
              clientChatEnabled: true,
              contracts: { select: CONTRACT_SELECT },
            },
          },
          messages: {
            where: { deletedAt: null, hides: { none: { userId: user.id } } },
            orderBy: { createdAt: "desc" },
            take: 1,
            include: {
              author: { select: { id: true, name: true, email: true } },
              attachments: LAST_MESSAGE_ATTACHMENT_SELECT,
            },
          },
        },
      });

    let conversations = await loadClientConversations();
    if (conversations.length === 0) {
      await ensureClientInbox(user.id);
      conversations = await loadClientConversations();
    }

    return finishInbox(
      user.id,
      await withReactionActivity(
        user.id,
        conversations.map((c) => {
        const last = c.messages[0];
        const name = c.project?.name ?? c.title ?? "Client chat";
        return {
          id: `conv-${c.id}`,
          kind: "client" as const,
          name,
          subtitle: "Chatting with Nizek",
          projectId: c.project?.id ?? null,
          conversationId: c.id,
          logoUrl: c.project?.logoUrl ?? null,
          peerImageUrl: null,
          peerMemberIds: [],
          lastMessage: last ? inboxPreview(last.body, last.attachments) : "",
          lastAuthor: last ? inboxLastAuthor(last, { clientRoom: true }) : "",
          lastAt: last ? last.createdAt.toISOString() : "",
          unread: unreadMap.get(`conv-${c.id}`) ?? 0,
          avatar: generateColor(name),
          initials: name.charAt(0).toUpperCase(),
          inactive: c.project ? !getActiveContract(c.project.contracts) : false,
        };
      }),
      ),
    );
  }

  const [
    projects,
    clientConversations,
    noteCommentConversations,
    dmConversations,
    groupConversations,
  ] = await Promise.all([
    prisma.project.findMany({
      // Membership only — system admins still manage every project from
      // /projects, but chat is the rooms they actually belong to.
      where: { members: { some: { userId: user.id } } },
      select: {
        id: true,
        name: true,
        logoUrl: true,
        contracts: { select: CONTRACT_SELECT },
        messages: {
          where: { conversationId: null, deletedAt: null, hides: { none: { userId: user.id } } },
          orderBy: { createdAt: "desc" },
          take: 1,
          include: {
            author: { select: { id: true, name: true, email: true } },
            attachments: LAST_MESSAGE_ATTACHMENT_SELECT,
          },
        },
      },
    }),
    prisma.conversation.findMany({
      where: {
        kind: CLIENT_CONVERSATION_KIND,
        OR: [
          { participants: { some: { memberId: user.id } } },
          { project: { members: { some: { userId: user.id } } } },
        ],
      },
      orderBy: { updatedAt: "desc" },
      take: 200,
      include: {
        project: {
          select: {
            id: true,
            name: true,
            logoUrl: true,
            clientChatEnabled: true,
            contracts: { select: CONTRACT_SELECT },
          },
        },
        participants: {
          where: { memberId: user.id },
          select: { id: true },
        },
        messages: {
          where: { deletedAt: null, hides: { none: { userId: user.id } } },
          orderBy: { createdAt: "desc" },
          take: 1,
          include: {
            author: { select: { id: true, name: true, email: true } },
            attachments: LAST_MESSAGE_ATTACHMENT_SELECT,
          },
        },
      },
    }),
    prisma.conversation.findMany({
      where: {
        OR: [
          { noteCommentThread: { isNot: null } },
          { taskHighlightThread: { isNot: null } },
        ],
        participants: { some: { memberId: user.id } },
      },
      orderBy: { updatedAt: "desc" },
      take: 100,
      include: {
        noteCommentThread: {
          select: {
            note: {
              select: {
                title: true,
                project: { select: { id: true, name: true } },
              },
            },
          },
        },
        taskHighlightThread: {
          select: {
            task: {
              select: {
                title: true,
                projectId: true,
                project: { select: { id: true, name: true } },
              },
            },
          },
        },
        messages: {
          where: { deletedAt: null, hides: { none: { userId: user.id } } },
          orderBy: { createdAt: "desc" },
          take: 1,
          include: {
            author: { select: { id: true, name: true, email: true } },
            attachments: LAST_MESSAGE_ATTACHMENT_SELECT,
          },
        },
        participants: {
          select: { memberId: true, member: { select: { imageUrl: true } } },
        },
      },
    }),
    prisma.conversation.findMany({
      where: {
        kind: "direct",
        isGroup: false,
        projectId: null,
        noteCommentThread: null,
        taskHighlightThread: null,
        participants: { some: { memberId: user.id } },
      },
      orderBy: { updatedAt: "desc" },
      take: 100,
      include: {
        messages: {
          where: { deletedAt: null, hides: { none: { userId: user.id } } },
          orderBy: { createdAt: "desc" },
          take: 1,
          include: {
            author: { select: { id: true, name: true, email: true } },
            attachments: LAST_MESSAGE_ATTACHMENT_SELECT,
          },
        },
        participants: {
          select: {
            memberId: true,
            member: { select: { name: true, email: true, imageUrl: true } },
          },
        },
      },
    }),
    prisma.conversation.findMany({
      where: {
        kind: GROUP_CONVERSATION_KIND,
        projectId: null,
        participants: { some: { memberId: user.id } },
      },
      orderBy: { updatedAt: "desc" },
      take: 100,
      include: {
        messages: {
          where: { deletedAt: null, hides: { none: { userId: user.id } } },
          orderBy: { createdAt: "desc" },
          take: 1,
          include: {
            author: { select: { id: true, name: true, email: true } },
            attachments: LAST_MESSAGE_ATTACHMENT_SELECT,
          },
        },
        participants: {
          select: {
            memberId: true,
          },
        },
      },
    }),
  ]);

  const projectThreads: InboxThread[] = projects.map((p) => {
    const last = p.messages[0];
    const unread = unreadMap.get(`project-${p.id}`) ?? 0;
    return {
      id: `project-${p.id}`,
      kind: "project" as const,
      name: p.name,
      subtitle: "Project chat",
      projectId: p.id,
      conversationId: null,
      logoUrl: p.logoUrl ?? null,
      peerImageUrl: null,
      peerMemberIds: [],
      lastMessage: last ? inboxPreview(last.body, last.attachments) : "",
      lastAuthor: last ? (last.author.name ?? last.author.email) : "",
      lastAt: last ? last.createdAt.toISOString() : "",
      unread,
      avatar: generateColor(p.name),
      initials: p.name.charAt(0).toUpperCase(),
      inactive: !getActiveContract(p.contracts),
    };
  });

  // One group chat per project (+ optional client room). No inbox DMs.
  const clientThreads: InboxThread[] = clientConversations
    .filter((c) => {
      if (!c.project) return false;
      return true;
    })
    .map((c) => {
      const last = c.messages[0];
      const name = c.project!.name;
      const enabled = c.project!.clientChatEnabled;
      const inRoom = c.participants.length > 0;
      return {
        id: `conv-${c.id}`,
        kind: "client" as const,
        name,
        subtitle: enabled
          ? inRoom
            ? "Client chat"
            : "Client chat · View only"
          : "Client chat (disabled)",
        projectId: c.project!.id,
        conversationId: c.id,
        logoUrl: c.project!.logoUrl ?? null,
        peerImageUrl: null,
        peerMemberIds: [],
        lastMessage: last ? inboxPreview(last.body, last.attachments) : "",
        lastAuthor: last
          ? inboxLastAuthor(last, { clientRoom: true })
          : "",
        lastAt: last ? last.createdAt.toISOString() : "",
        unread: unreadMap.get(`conv-${c.id}`) ?? 0,
        avatar: generateColor(name),
        initials: name.charAt(0).toUpperCase(),
        inactive: !enabled || !getActiveContract(c.project!.contracts),
        readOnly: enabled && !inRoom,
      };
    });

  const noteCommentThreads: InboxThread[] = noteCommentConversations.map((c) => {
    const last = c.messages[0];
    const note = c.noteCommentThread?.note;
    const task = c.taskHighlightThread?.task;
    const isTask = Boolean(task) && !note;
    const name = note?.title ?? task?.title ?? c.title ?? (isTask ? "Task comment" : "Note comment");
    const notePayload = last ? decodeNoteCommentPayload(last.body) : null;
    const taskPayload = last ? decodeTaskCommentPayload(last.body) : null;
    const bypassPayload = last ? decodeProofBypassPayload(last.body) : null;
    const isBypass = Boolean(bypassPayload) && !note && !task;
    const lastBody = notePayload
      ? notePayload.comment
      : taskPayload
        ? taskPayload.comment
        : bypassPayload
          ? proofBypassPreview(bypassPayload)
          : last
            ? inboxPreview(last.body, last.attachments)
            : "";
    const peer = c.participants.find((p) => p.memberId !== user.id);
    const projectName = note?.project.name ?? task?.project.name ?? bypassPayload?.projectName;
    const projectId = note?.project.id ?? task?.project.id ?? task?.projectId ?? bypassPayload?.projectId ?? null;
    const threadLabel = isBypass ? "Video bypass" : isTask ? "Task comment" : "Note comment";
    return {
      id: `conv-${c.id}`,
      kind: "direct" as const,
      name: isBypass ? (bypassPayload?.taskTitle ?? c.title ?? "Video bypass") : name,
      subtitle: projectName ? `${projectName} · ${threadLabel}` : threadLabel,
      projectId,
      conversationId: c.id,
      logoUrl: null,
      peerImageUrl: peer?.member.imageUrl ?? null,
      peerMemberIds: c.participants
        .map((p) => p.memberId)
        .filter((id) => id !== user.id),
      lastMessage: lastBody,
      lastAuthor: last ? (last.author.name ?? last.author.email) : "",
      lastAt: last ? last.createdAt.toISOString() : "",
      unread: unreadMap.get(`conv-${c.id}`) ?? 0,
      avatar: generateColor(name),
      initials: name.charAt(0).toUpperCase(),
      inactive: false,
      noteComment: Boolean(note),
    };
  });

  const dmThreads: InboxThread[] = dmConversations.map((c) => {
    const last = c.messages[0];
    const peer = c.participants.find((p) => p.memberId !== user.id);
    const peerName = peer?.member.name ?? peer?.member.email ?? "Direct message";
    return {
      id: `conv-${c.id}`,
      kind: "direct" as const,
      oneToOne: true,
      name: peerName,
      subtitle: "Direct message",
      projectId: null,
      conversationId: c.id,
      logoUrl: null,
      peerImageUrl: peer?.member.imageUrl ?? null,
      peerMemberIds: c.participants
        .map((p) => p.memberId)
        .filter((id) => id !== user.id),
      lastMessage: last ? inboxPreview(last.body, last.attachments) : "",
      lastAuthor: last ? (last.author.name ?? last.author.email) : "",
      lastAt: last ? last.createdAt.toISOString() : "",
      unread: unreadMap.get(`conv-${c.id}`) ?? 0,
      avatar: generateColor(peerName),
      initials: peerName.charAt(0).toUpperCase(),
      inactive: false,
    };
  });

  const groupThreads: InboxThread[] = groupConversations.map((c) => {
    const last = c.messages[0];
    const name = c.title?.trim() || "Group chat";
    const isActivity = last?.kind === GROUP_ACTIVITY_KIND;
    return {
      id: `conv-${c.id}`,
      kind: "group" as const,
      name,
      subtitle: c.archivedAt
        ? "Group chat (archived)"
        : `${c.participants.length} members`,
      projectId: null,
      conversationId: c.id,
      logoUrl: c.avatarUrl ?? null,
      peerImageUrl: null,
      peerMemberIds: c.participants
        .map((p) => p.memberId)
        .filter((id) => id !== user.id),
      lastMessage: last ? inboxPreview(last.body, last.attachments) : "",
      lastAuthor: last && !isActivity ? (last.author.name ?? last.author.email) : "",
      lastAt: last ? last.createdAt.toISOString() : c.createdAt.toISOString(),
      unread: unreadMap.get(`conv-${c.id}`) ?? 0,
      avatar: generateColor(name),
      initials: name.charAt(0).toUpperCase(),
      inactive: Boolean(c.archivedAt),
    };
  });

  const noteConvIds = new Set(noteCommentConversations.map((c) => c.id));
  const uniqueDmThreads = dmThreads.filter((t) => !noteConvIds.has(t.conversationId!));

  const overlaid = await withReactionActivity(user.id, [
    await buildAnnouncementsThread(user.id, unreadMap),
    ...projectThreads,
    ...groupThreads,
    ...clientThreads,
    ...noteCommentThreads,
    ...uniqueDmThreads,
  ]);
  const pinned = overlaid.find((t) => t.kind === "announcements");
  const sorted = overlaid
    .filter((t) => t.kind !== "announcements")
    .sort((a, b) => {
      const ta = a.lastAt ? new Date(a.lastAt).getTime() : 0;
      const tb = b.lastAt ? new Date(b.lastAt).getTime() : 0;
      return tb - ta;
    });

  // Pinned: stays first no matter how long since the last announcement.
  return finishInbox(user.id, pinned ? [pinned, ...sorted] : sorted);
}

export type InboxChanges = {
  /** Pass back as the next `since`. */
  serverTime: string;
  /** Fresh list when something the viewer can see changed; null = nothing did. */
  threads: InboxThread[] | null;
};

/**
 * Inbox catch-up for a tab coming back to the foreground. Three index probes
 * decide whether anything visible to this person changed after `sinceIso` —
 * a message written, edited, reacted to or deleted in one of their threads, a
 * thread read on another device, or a conversation they were added to. Only
 * then is the full list rebuilt; the common "nothing happened" case costs no
 * scan and no re-render.
 */
export async function getInboxChangesSince(sinceIso: string): Promise<InboxChanges> {
  const user = await requireUser();
  const since = new Date(sinceIso);
  if (Number.isNaN(since.getTime())) throw new Error("Invalid cursor");
  const serverTime = new Date().toISOString();

  const visible: Prisma.MessageWhereInput[] = isClientUser(user)
    ? [
        {
          conversation: {
            kind: CLIENT_CONVERSATION_KIND,
            participants: { some: { memberId: user.id } },
          },
        },
      ]
    : [
        { conversationId: null, project: { members: { some: { userId: user.id } } } },
        { conversation: { participants: { some: { memberId: user.id } } } },
        {
          conversation: {
            kind: CLIENT_CONVERSATION_KIND,
            project: { members: { some: { userId: user.id } } },
          },
        },
        { conversationId: ANNOUNCEMENTS_CONVERSATION_ID },
      ];

  const [message, cursor, joined, groupUpdated] = await Promise.all([
    prisma.message.findFirst({
      where: { updatedAt: { gt: since }, OR: visible },
      select: { id: true },
    }),
    prisma.chatReadCursor.findFirst({
      where: { userId: user.id, updatedAt: { gt: since } },
      select: { threadId: true },
    }),
    prisma.conversationParticipant.findFirst({
      where: { memberId: user.id, createdAt: { gt: since } },
      select: { id: true },
    }),
    isClientUser(user)
      ? Promise.resolve(null)
      : prisma.conversation.findFirst({
          where: {
            kind: GROUP_CONVERSATION_KIND,
            updatedAt: { gt: since },
            participants: { some: { memberId: user.id } },
          },
          select: { id: true },
        }),
  ]);
  if (!message && !cursor && !joined && !groupUpdated) {
    return { serverTime, threads: null };
  }
  return { serverTime, threads: await getInboxThreads() };
}

async function buildAnnouncementsThread(
  userId: string,
  unreadMap: Map<string, number>,
): Promise<InboxThread> {
  const [, last] = await Promise.all([
    getOrCreateAnnouncementsConversation(),
    prisma.message.findFirst({
      where: {
        conversationId: ANNOUNCEMENTS_CONVERSATION_ID,
        deletedAt: null,
        hides: { none: { userId } },
      },
      orderBy: { createdAt: "desc" },
      select: {
        body: true,
        createdAt: true,
        author: { select: { name: true, email: true } },
        attachments: LAST_MESSAGE_ATTACHMENT_SELECT,
      },
    }),
  ]);

  return {
    id: ANNOUNCEMENTS_THREAD_ID,
    kind: "announcements",
    name: ANNOUNCEMENTS_TITLE,
    subtitle: ANNOUNCEMENTS_SUBTITLE,
    projectId: null,
    conversationId: ANNOUNCEMENTS_CONVERSATION_ID,
    logoUrl: null,
    peerImageUrl: null,
    peerMemberIds: [],
    lastMessage: last ? inboxPreview(last.body, last.attachments) : "No announcements yet",
    lastAuthor: last ? (last.author.name ?? last.author.email) : "",
    lastAt: last ? last.createdAt.toISOString() : "",
    unread: unreadMap.get(ANNOUNCEMENTS_THREAD_ID) ?? 0,
    avatar: generateColor(ANNOUNCEMENTS_TITLE),
    initials: "A",
    inactive: false,
  };
}

async function finishInbox(userId: string, threads: InboxThread[]): Promise<InboxThread[]> {
  const [marked, mentions, prefs] = await Promise.all([
    applyMarkedUnread(userId, threads),
    mentionUnreadThreadIds(userId),
    prisma.threadNotificationPref.findMany({
      where: { userId },
      select: { threadKey: true, level: true },
    }),
  ]);
  const levels = new Map<string, ThreadNotificationLevel>();
  for (const row of prefs) {
    if (isThreadNotificationLevel(row.level)) levels.set(row.threadKey, row.level);
  }
  return marked.map((thread) => ({
    ...thread,
    mentionUnread: mentions.has(thread.id),
    notifications: levels.get(thread.id) ?? "all",
  }));
}

async function applyMarkedUnread(userId: string, threads: InboxThread[]): Promise<InboxThread[]> {
  const marks = await prisma.chatReadCursor.findMany({
    where: { userId, markedUnread: true },
    select: { threadId: true },
  });
  if (marks.length === 0) return threads;
  const ids = new Set(marks.map((mark) => mark.threadId));
  return threads.map((thread) => (ids.has(thread.id) ? { ...thread, markedUnread: true } : thread));
}

// ─── Direct conversations ─────────────────────────────────────────────────────

export async function getOrCreateDirectConversation(
  otherMemberId: string,
): Promise<ActionResult<string>> {
  return safeAction("Open Conversation", async () => {
    const user = await requireUser();
    if (isClientUser(user)) throw new Error("Permission denied");
    if (otherMemberId === user.id) throw new Error("Cannot message yourself");

    const other = await prisma.user.findUnique({
      where: { id: otherMemberId },
      select: { id: true, blocked: true, systemRole: true },
    });
    if (!other || other.blocked) throw new Error("User not found");
    if (isClientUser(other) || (await isClientAccount(other.id))) {
      throw new Error("Permission denied");
    }

    const existing = await prisma.conversation.findFirst({
      where: {
        kind: "direct",
        isGroup: false,
        projectId: null,
        noteCommentThread: null,
        taskHighlightThread: null,
        participants: { every: { memberId: { in: [user.id, otherMemberId] } } },
        AND: [
          { participants: { some: { memberId: user.id } } },
          { participants: { some: { memberId: otherMemberId } } },
        ],
      },
      select: { id: true, participants: { select: { memberId: true } } },
    });

    if (existing && existing.participants.length === 2) {
      return `conv-${existing.id}`;
    }

    const conv = await prisma.conversation.create({
      data: {
        kind: "direct",
        isGroup: false,
        participants: {
          createMany: {
            data: [{ memberId: user.id }, { memberId: otherMemberId }],
          },
        },
      },
      select: { id: true },
    });

    revalidatePath("/dashboard/messages");

    return `conv-${conv.id}`;
  });
}

export async function getMessageableMembers() {
  const user = await requireUser();
  // Clients cannot start new threads, and this list is a directory of real
  // staff names — never hand it to them, even by a direct action call.
  if (isClientUser(user)) return [];
  return prisma.user.findMany({
    where: {
      id: { not: user.id },
      blocked: false,
      systemRole: { not: "CLIENT" },
    },
    select: { id: true, name: true, email: true, imageUrl: true },
    orderBy: { name: "asc" },
  });
}

const PALETTE = [
  "#6366f1", "#10b981", "#f59e0b", "#ec4899",
  "#0ea5e9", "#a855f7", "#f97316", "#14b8a6",
];

function generateColor(name: string) {
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = name.charCodeAt(i) + ((hash << 5) - hash);
  }
  return PALETTE[Math.abs(hash) % PALETTE.length];
}
