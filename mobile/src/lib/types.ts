/**
 * Wire types for `/api/mobile/*`. These mirror the DTOs the panel's chat
 * actions return (Nizek-project/src/actions/messages.ts) — keep the two
 * in step when a field is added there.
 */

export type Me = {
  user: {
    id: string;
    name: string;
    email: string;
    imageUrl: string | null;
    systemRole: string;
  };
  realtime: { wsUrl: string | null };
};

export type InboxThreadKind = "project" | "direct" | "group" | "client" | "announcements";

export type InboxThread = {
  id: string; // project-<id> | conv-<id>
  kind: InboxThreadKind;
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
  /** Personal reminder. Can be set when unread is 0. Their read receipt is unchanged. */
  markedUnread?: boolean;
  /** An unread message in this chat @mentions the viewer. */
  mentionUnread?: boolean;
  /** Per-thread notification level. Missing means every message. */
  notifications?: "all" | "mentions" | "none";
  avatar: string; // hex colour for the initials avatar
  initials: string;
  inactive: boolean;
  readOnly?: boolean;
  /** A 1:1 direct message. Search lists it under Chats, by the other person's name. */
  oneToOne?: boolean;
};

export type Person = {
  id: string;
  name: string;
  email: string;
  imageUrl: string | null;
};

export type FileSearchKind = "image" | "video" | "audio" | "file";

export type FileSearchHit = {
  id: string;
  messageId: string;
  threadId: string;
  threadName: string;
  name: string;
  contentType: string | null;
  kind: FileSearchKind;
  createdAt: string;
  matchStart: number;
  matchEnd: number;
};

export type MessageSearchHit = {
  id: string;
  threadId: string;
  threadName: string;
  authorName: string;
  createdAt: string;
  snippet: string;
  matchStart: number;
  matchEnd: number;
  starred: boolean;
  oneToOne: boolean;
};

export type InboxResponse = { threads: InboxThread[] | null; serverTime: string };

export type ThreadTarget = { taskId?: string; projectId?: string; conversationId?: string };

export type ThreadKind =
  | "project"
  | "task"
  | "direct"
  | "group"
  | "client"
  | "announcements"
  | "note-comment"
  | "task-comment";

export type ThreadMeta = {
  threadId: string;
  kind: ThreadKind;
  target: ThreadTarget;
  channel: string;
  title: string;
  subtitle: string;
  avatarUrl: string | null;
  memberNames: Record<string, string>;
  memberAvatars?: Record<string, string | null>;
  memberRoles?: Record<string, string>;
  peerMemberIds: string[];
  mentionables: { id: string; name: string }[];
  peerReads: Record<string, string>;
  peerDeliveries?: Record<string, string>;
  inactive: boolean;
  readOnly: boolean;
  replyOnly: boolean;
  isClientRoom: boolean;
  /** Resolved notification level for this viewer. */
  notifications?: "all" | "mentions" | "none";
  /** Standalone group chat fields. */
  archivedAt?: string | null;
  canManageGroup?: boolean;
};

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

export type Attachment = {
  id: string;
  name: string;
  url: string;
  contentType: string | null;
  sizeBytes: number | null;
  isImage: boolean;
  /** Voice notes: length, when the sender recorded it on a client that measures it. */
  durationMs?: number | null;
  /** Voice notes: loudness bars, 0–100 each, oldest first. */
  waveform?: number[] | null;
};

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

export type ThreadLink = {
  id: string;
  messageId: string;
  url: string;
  host: string;
  createdAt: string;
};

export type ThreadLinkPage = {
  items: ThreadLink[];
  hasMore: boolean;
};

export type ThreadMediaPage = {
  items: ThreadMediaItem[];
  hasMore: boolean;
};

export type ReactionSummary = { emoji: string; memberIds: string[] };

export type TaskRef = { id: string; projectId: string; number: number; title: string };

/**
 * Structured "card" payloads the panel writes for bot/system messages. Same
 * shapes as the panel's `src/lib/*-payload.ts`; the ids are what a tap opens.
 */
export type DeadlineReminderPayload = {
  noteId: string;
  projectId: string;
  projectName?: string;
  title: string;
  dueDate: string;
  offsetDays: number;
};

export type NoteCommentPayload = {
  noteId: string;
  projectId: string;
  projectName?: string;
  threadId: string;
  noteTitle: string;
  quoteText: string;
  comment: string;
};

export type TaskCommentPayload = {
  taskId: string;
  projectId: string;
  projectName?: string;
  threadId?: string;
  taskTitle: string;
  quoteText?: string;
  comment: string;
};

export type NoteActivityPayload = {
  noteId: string;
  projectId: string;
  projectName?: string;
  noteTitle: string;
  /** MEETING_NOTE · DECISION · CLARIFICATION · DEADLINE · SPRINT_PLANNING · SPRINT_REVIEW · SPRINT_DOC · SPRINT_TASK_ADDED · SPRINT_TASK_REMOVED · FEATURE · ENHANCEMENT · BUG · REPORTED_BUG · DESIGN */
  noteType: string;
  action: "created" | "updated" | "published";
  fields?: string[];
  excerpt?: string;
  /** Sprint cards only. */
  sprintId?: string;
  /** Scope-change cards only: the task that joined or left the sprint. */
  scopeTask?: { code: string; title: string };
};

export type ClientIssuePayload = {
  taskId: string;
  taskNumber: number;
  projectId: string;
  projectName?: string;
  taskType: string;
  title: string;
  excerpt?: string;
};

export type ProofBypassPayload = {
  passId: string;
  taskId: string;
  projectId: string;
  projectName: string;
  taskTitle: string;
  taskNumber: number;
  taskType: string;
  status: "PENDING" | "APPROVED" | "REJECTED";
  requesterId: string;
  requesterName: string;
  decidedByName?: string | null;
};

export type CardPayloads = {
  deadlineReminder?: DeadlineReminderPayload | null;
  noteComment?: NoteCommentPayload | null;
  taskComment?: TaskCommentPayload | null;
  noteActivity?: NoteActivityPayload | null;
  clientIssue?: ClientIssuePayload | null;
  proofBypass?: ProofBypassPayload | null;
};

/** What `/api/link-preview?url=` returns (the panel's `LinkPreview`). */
export type LinkPreview = {
  url: string;
  title?: string | null;
  description?: string | null;
  image?: string | null;
  siteName?: string | null;
  unavailable?: boolean;
};

export type ReplyPreview = {
  id: string;
  authorId: string;
  authorName: string;
  body: string;
  attachments: Attachment[];
};

export type Message = CardPayloads & {
  id: string;
  clientMessageId?: string | null;
  authorId: string;
  authorName: string;
  authorImageUrl: string | null;
  body: string;
  createdAt: string;
  updatedAt?: string;
  edited?: boolean;
  replyToId: string | null;
  replyTo?: ReplyPreview | null;
  attachments: Attachment[];
  reactions: ReactionSummary[];
  kind: string;
  task: TaskRef | null;
  mentions: string[];
  important: boolean;
};

export type MessagesPage = {
  messages: Message[]; // oldest → newest
  hasMore: boolean;
  /** Set when the page is a window around an older message and newer ones remain. */
  hasMoreNewer?: boolean;
  lastReadAt: string | null;
  unreadCount: number;
  /** Unread messages that @mention the viewer, oldest first. */
  mentionIds?: string[];
};

export type ThreadResponse = { meta: ThreadMeta; page: MessagesPage };

export type ThreadChanges = {
  messages: Message[];
  deletedIds: string[];
  serverTime: string;
  truncated: boolean;
  peerReads?: Record<string, string>;
  peerDeliveries?: Record<string, string>;
};

/** What `POST …/messages` returns (the panel's MessageDTO). */
export type SentMessage = {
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
  attachments: Attachment[];
  replyToId?: string | null;
  replyTo?: ReplyPreview | null;
  task?: TaskRef | null;
  mentions?: string[];
};

export type ImportantMessage = {
  id: string;
  body: string;
  createdAt: string;
  authorName: string;
  threadId: string;
  threadName: string;
};

export type AttachmentInput = {
  filename: string;
  url: string;
  fileSize?: number | null;
  mimeType?: string | null;
  durationMs?: number | null;
  waveform?: number[] | null;
};

/** Reactions the server accepts. Keep in sync with ALLOWED_EMOJIS on the panel. */
export const REACTION_EMOJIS = [
  "👍", "❤️", "😂", "😮", "😢", "🙏",
  "🔥", "🎉", "👏", "✅", "👀", "💯",
  "😍", "🤔", "😭", "🤣", "🙌", "👎",
  "💪", "✨", "🤝", "😴", "🤯", "🥳",
] as const;

/** Own messages newer than this can be removed for the whole chat. Matches the panel. */
export const DELETE_FOR_EVERYONE_MS = 48 * 60 * 60 * 1000;

/** Centrifugo payloads on a thread channel. */
export type ThreadEvent =
  | { type: "message.new"; message: SentMessage & { updatedAt?: string; edited?: boolean } }
  | { type: "message.updated"; messageId: string; body: string; updatedAt: string; edited: boolean }
  | { type: "message.deleted"; messageId: string }
  | { type: "reaction.updated"; messageId: string; reactions: ReactionSummary[] }
  | { type: "thread.read"; memberId: string; lastReadAt: string }
  | { type: "thread.delivered"; memberId: string; lastDeliveredAt: string }
  | { type: "typing"; memberId: string; name?: string; channel: string };

/** Centrifugo payloads on the user's own channel. */
export type UserEvent =
  | {
      type: "inbox";
      threadId: string;
      authorId: string;
      lastAuthor: string;
      lastMessage: string;
      lastAt: string;
      kind?: "client" | "direct" | "project";
      /** Body @mentions on the new message. */
      mentionedIds?: string[];
      /**
       * False for a reaction (or a reaction being removed). The row preview
       * updates and unread stays put. lastAuthor is already the final label.
       */
      bumpUnread?: boolean;
    }
  | { type: "notification.new"; [k: string]: unknown }
  | { type: "notification.read"; inboxUnread?: number; linkUrls?: string[]; tags?: string[] }
  | { type: "notification.read-all"; inboxUnread?: number; linkUrls?: string[]; tags?: string[] }
  | { type: "typing"; memberId: string; name?: string; channel: string };
