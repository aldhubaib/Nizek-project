import type { Ionicons } from "@expo/vector-icons";
import { format } from "date-fns";
import type { Attachment, Message } from "@/lib/types";
import { colors } from "@/theme";
import { notePath, taskPath } from "@/lib/panel-links";

/**
 * Everything the panel renders as a card in a chat, described as data. The
 * rules here are the panel's own (`message-row.tsx` + `components/messages/*`),
 * so a message looks the same on the phone as on the web — just in phone
 * clothes. The view (`SystemCard.tsx`) only draws what this returns.
 */
export type CardIcon = keyof typeof Ionicons.glyphMap;

export type Card = {
  /** Theme colour — border, icon, eyebrow and action text. */
  accent: string;
  icon: CardIcon;
  /** Small upper-case label: "SPRINT REVIEW", "TASK REJECTED", "VIDEO REQUEST"… */
  category: string;
  title: string;
  projectName: string | null;
  /** Right-aligned status pill: "3 days overdue", "Business Case", "Approved by Ali"… */
  status: string | null;
  /** Grey quoted text (a highlight, a document excerpt, a rejection reason). */
  quote: string | null;
  /** Plain body lines under the quote. */
  lines: string[];
  /** Dashed footer note, e.g. the automated-message disclaimer. */
  footer: string | null;
  /** Monospace "code · title" line for sprint scope changes. */
  scopeLine: string | null;
  /** Shows the "@all" chip (deadline reminders mention everyone). */
  mentionsAll: boolean;
  /** Panel path the whole card (and the action row) opens. */
  path: string | null;
  actionLabel: string | null;
  /** Secondary actions, only when the card has decisions pending on the panel. */
  extraActions: { label: string; path: string; icon: CardIcon }[];
  /** Pictures / videos / files drawn inside the card. */
  attachments: Attachment[];
};

// ── Panel vocabulary ──────────────────────────────────────────────────────────

/** `TYPE_LABEL` in the panel's note-activity payload. */
const NOTE_TYPE_LABEL: Record<string, string> = {
  MEETING_NOTE: "Meeting Note",
  DECISION: "Decision",
  CLARIFICATION: "Clarification",
  DEADLINE: "RoadMap",
  SPRINT_PLANNING: "Sprint Planning",
  SPRINT_REVIEW: "Sprint Review",
  SPRINT_DOC: "Sprint Document",
  SPRINT_TASK_ADDED: "Added to Sprint",
  SPRINT_TASK_REMOVED: "Removed from Sprint",
  FEATURE: "Business Case",
  ENHANCEMENT: "Enhancement",
  BUG: "Bug",
  REPORTED_BUG: "Reported Bug",
  DESIGN: "Design",
};

/** Panel `activity-themes.ts` + `task-type-style.ts`, in Ionicons. */
const NOTE_THEME: Record<string, { icon: CardIcon; accent: string }> = {
  MEETING_NOTE: { icon: "document-text-outline", accent: colors.primary },
  DECISION: { icon: "hammer-outline", accent: colors.orange },
  CLARIFICATION: { icon: "help-circle-outline", accent: colors.sky },
  DEADLINE: { icon: "calendar-outline", accent: colors.danger },
  SPRINT_PLANNING: { icon: "repeat-outline", accent: colors.success },
  SPRINT_REVIEW: { icon: "clipboard-outline", accent: colors.orange },
  SPRINT_DOC: { icon: "repeat-outline", accent: colors.success },
  SPRINT_TASK_ADDED: { icon: "add-circle-outline", accent: colors.violet },
  SPRINT_TASK_REMOVED: { icon: "remove-circle-outline", accent: colors.danger },
  FEATURE: { icon: "sparkles-outline", accent: colors.primary },
  ENHANCEMENT: { icon: "construct-outline", accent: colors.violet },
  BUG: { icon: "bug-outline", accent: colors.danger },
  REPORTED_BUG: { icon: "alert-circle-outline", accent: colors.danger },
  DESIGN: { icon: "color-palette-outline", accent: colors.cyan },
};

/** Panel `TASK_TYPE_BADGE` labels (what the client-issue pill shows). */
const TASK_TYPE_BADGE_LABEL: Record<string, string> = {
  FEATURE: "Business Case",
  ENHANCEMENT: "Enhancement",
  BUG: "Bug",
  REPORTED_BUG: "Reported Bug",
  DESIGN: "Design",
};

/** Panel `FIELD_LABEL` in the note-activity card. */
const FIELD_LABEL: Record<string, string> = {
  title: "title",
  content: "content",
  date: "date",
  roadmapStatus: "status",
  dueDate: "due date",
  startedAt: "starting date",
  workingDays: "efforts",
};

function taskTypePrefix(taskType: string): string {
  switch (taskType) {
    case "BUG":
      return "B";
    case "REPORTED_BUG":
      return "RB";
    case "ENHANCEMENT":
      return "E";
    case "DESIGN":
      return "D";
    default:
      return "F";
  }
}

/** "B-012", like the panel's `taskCode`. */
export function taskCode(taskType: string, taskNumber: number): string {
  return `${taskTypePrefix(taskType)}-${String(taskNumber).padStart(3, "0")}`;
}

/** "T-001", like the panel's `fmtTaskNumber` (used where the type is unknown). */
export function fmtTaskNumber(n: number): string {
  return `T-${String(n).padStart(3, "0")}`;
}

function noteTheme(noteType: string) {
  return NOTE_THEME[noteType] ?? { icon: "document-text-outline" as CardIcon, accent: colors.primary };
}

function taskTheme(taskType: string) {
  return NOTE_THEME[taskType] ?? NOTE_THEME.FEATURE;
}

// ── Detection ─────────────────────────────────────────────────────────────────

const PROOF_OF_WORK_RE = /^Proof of work(\s+\(\d+ videos\))?\s+for\s+/i;

export function isVideoAttachment(a: Attachment): boolean {
  return (a.contentType ?? "").startsWith("video/");
}

/** Panel `isProofOfWorkChatMessage`: a plain message that posts proof videos. */
export function isProofOfWork(m: Message): boolean {
  if (!m.task) return false;
  return m.attachments.some(isVideoAttachment) || PROOF_OF_WORK_RE.test(m.body);
}

/** Panel `isCardMessage`: anything that isn't a plain chat message. */
export function isCardMessage(m: Message): boolean {
  return m.kind !== "message" || isProofOfWork(m);
}

// ── Builders ──────────────────────────────────────────────────────────────────

const base = (over: Partial<Card> & Pick<Card, "accent" | "icon" | "category" | "title">): Card => ({
  projectName: null,
  status: null,
  quote: null,
  lines: [],
  footer: null,
  scopeLine: null,
  mentionsAll: false,
  path: null,
  actionLabel: null,
  extraActions: [],
  attachments: [],
  ...over,
});

/**
 * Same order of checks as the panel's `MessageRow`. Returns null only for a
 * `kind` we don't know (then the message shows as a plain bubble).
 */
export function cardFor(m: Message, opts: { memberId: string; isClient: boolean }): Card | null {
  if (m.deadlineReminder) return deadlineCard(m);
  if (m.noteActivity) return noteActivityCard(m);
  if (m.clientIssue) return clientIssueCard(m, opts.isClient);
  if (m.taskComment) return taskCommentCard(m);
  if (m.kind === "rejection") return rejectionCard(m);
  if (m.kind === "proof_bypass" || m.proofBypass) return proofBypassCard(m, opts.memberId);
  if (isProofOfWork(m)) return proofOfWorkCard(m);
  if (m.noteComment) return noteCommentCard(m);
  return null;
}

function deadlineCard(m: Message): Card {
  const p = m.deadlineReminder!;
  const days = Math.abs(p.offsetDays);
  const theme =
    p.offsetDays < 0
      ? { category: "OVERDUE", status: `${days} day${days === 1 ? "" : "s"} overdue`, accent: colors.danger }
      : p.offsetDays === 0
        ? { category: "DUE TODAY", status: "Due today", accent: colors.warning }
        : p.offsetDays <= 10
          ? { category: "ROADMAP REMINDER", status: `Due in ${p.offsetDays} days`, accent: colors.warning }
          : { category: "ROADMAP REMINDER", status: `Due in ${p.offsetDays} days`, accent: colors.sky };
  const due = safeDate(p.dueDate, "MMM d, yyyy");
  return base({
    accent: theme.accent,
    icon: "alarm-outline",
    category: theme.category,
    title: p.title,
    projectName: p.projectName ?? null,
    status: theme.status,
    lines: due ? [`Due ${due}`] : [],
    mentionsAll: true,
    footer: "This is an automated system message. Mark the note as completed to stop receiving this alert.",
    path: notePath(p.projectId, p.noteId),
    actionLabel: `Open note · ${p.title}`,
  });
}

function noteActivityCard(m: Message): Card {
  const p = m.noteActivity!;
  const theme = noteTheme(p.noteType);
  const label = NOTE_TYPE_LABEL[p.noteType] ?? "Note";
  const category =
    p.action === "published" ? label : p.action === "created" ? `${label} Created` : `${label} Created edited`;
  const isSprintDoc = p.noteType === "SPRINT_PLANNING" || p.noteType === "SPRINT_REVIEW" || p.noteType === "SPRINT_DOC";
  const isScope = p.noteType === "SPRINT_TASK_ADDED" || p.noteType === "SPRINT_TASK_REMOVED";
  const changed = (p.fields ?? []).map((f) => FIELD_LABEL[f] ?? f);
  const lines: string[] = [];
  if (p.action === "updated" && changed.length > 0) lines.push(`Changed ${changed.join(", ")}`);

  const path = notePath(p.projectId, p.noteId);
  const extraActions: Card["extraActions"] = [];
  if (p.noteType === "SPRINT_REVIEW" && p.sprintId) {
    // The panel's approve button lives on the sprint document itself.
    extraActions.push({ label: "Review & approve on the panel", path, icon: "checkmark-circle-outline" });
  }

  return base({
    accent: theme.accent,
    icon: theme.icon,
    category: category.toUpperCase(),
    title: p.noteTitle.trim() || "Untitled",
    projectName: p.projectName ?? null,
    // Sprint documents always open with the same fixed intro, so the panel
    // skips their excerpt (`noteCardShowsExcerpt`).
    quote: !isSprintDoc && !isScope && p.excerpt ? trim(p.excerpt, 220) : null,
    lines,
    scopeLine: isScope && p.scopeTask ? `${p.scopeTask.code}  ${p.scopeTask.title}` : null,
    path,
    actionLabel: isSprintDoc ? "Open sprint document" : "Open original note",
    extraActions,
  });
}

function clientIssueCard(m: Message, isClient: boolean): Card {
  const p = m.clientIssue!;
  const theme = taskTheme(p.taskType);
  const code = taskCode(p.taskType, p.taskNumber);
  return base({
    accent: theme.accent,
    icon: "alert-circle-outline",
    category: "REPORTED BY CLIENT",
    title: p.title,
    projectName: p.projectName ?? null,
    status: TASK_TYPE_BADGE_LABEL[p.taskType] ?? "Issue",
    quote: p.excerpt ? trim(p.excerpt, 220) : null,
    // Clients don't get a task link on the panel either — just the confirmation.
    lines: isClient ? [`Logged as ${code}. The team will pick this up from here.`] : [code],
    path: isClient ? null : taskPath(p.projectId, p.taskId),
    actionLabel: isClient ? null : `Open task · ${code}`,
  });
}

function taskCommentCard(m: Message): Card {
  const p = m.taskComment!;
  return base({
    accent: colors.sky,
    icon: "chatbox-ellipses-outline",
    category: "TASK COMMENT",
    title: p.taskTitle,
    projectName: p.projectName ?? null,
    quote: p.quoteText ? trim(p.quoteText, 220) : null,
    lines: p.comment ? [p.comment] : [],
    path: taskPath(p.projectId, p.taskId, p.threadId),
    actionLabel: "Open task · reply on the highlight",
    attachments: m.attachments,
  });
}

function noteCommentCard(m: Message): Card {
  const p = m.noteComment!;
  return base({
    accent: colors.sky,
    icon: "chatbox-ellipses-outline",
    category: "NOTE COMMENT",
    title: p.noteTitle,
    projectName: p.projectName ?? null,
    quote: p.quoteText ? trim(p.quoteText, 220) : null,
    lines: p.comment ? [p.comment] : [],
    path: notePath(p.projectId, p.noteId, p.threadId),
    actionLabel: "Open note · reply on the highlight",
    attachments: m.attachments,
  });
}

function rejectionCard(m: Message): Card {
  const t = m.task;
  // Same as the panel's `rejectionReason`: drop the "@Name" the form prepends.
  const who = m.mentions.find((n) => m.body.startsWith(`@${n}`));
  const reason = (who ? m.body.slice(who.length + 1) : m.body).trim();
  return base({
    accent: colors.danger,
    icon: "close-circle-outline",
    category: "TASK REJECTED",
    title: t ? `${fmtTaskNumber(t.number)} · ${t.title}` : "Task rejected",
    quote: reason || null,
    path: t ? taskPath(t.projectId, t.id) : null,
    actionLabel: t ? "Open task" : null,
    attachments: m.attachments,
  });
}

function proofBypassCard(m: Message, memberId: string): Card {
  const p = m.proofBypass;
  if (!p) {
    return base({ accent: colors.warning, icon: "shield-checkmark-outline", category: "PROOF REQUEST", title: m.body });
  }
  const code = taskCode(p.taskType, p.taskNumber);
  const category = p.status === "PENDING" ? "VIDEO REQUEST" : p.status === "APPROVED" ? "VIDEO UPLOADED" : "REQUEST DECLINED";
  const accent = p.status === "APPROVED" ? colors.success : p.status === "REJECTED" ? colors.danger : colors.warning;
  const status =
    p.status === "APPROVED"
      ? `Approved${p.decidedByName ? ` by ${p.decidedByName}` : ""}`
      : p.status === "REJECTED"
        ? `Declined${p.decidedByName ? ` by ${p.decidedByName}` : ""}`
        : "Waiting for a decision";
  const taskLink = taskPath(p.projectId, p.taskId);
  const extraActions: Card["extraActions"] = [];
  if (p.status === "PENDING" && p.requesterId !== memberId) {
    // Decline / upload live on the task page; the panel shows them inline.
    extraActions.push({ label: "Decide on the panel · decline or upload video", path: taskLink, icon: "videocam-outline" });
  }
  return base({
    accent,
    icon: "shield-checkmark-outline",
    category,
    title: `${code} · ${p.taskTitle}`,
    projectName: p.projectName,
    status,
    lines: [`${p.requesterName} asked to skip the proof video.`],
    path: taskLink,
    actionLabel: `Open task · ${code}`,
    extraActions,
  });
}

function proofOfWorkCard(m: Message): Card {
  const t = m.task!;
  const videos = m.attachments.filter(isVideoAttachment).length;
  return base({
    accent: colors.success,
    icon: "videocam-outline",
    category: "PROOF OF WORK",
    title: `${fmtTaskNumber(t.number)} · ${t.title}`,
    lines: videos > 0 ? [`${videos} video${videos === 1 ? "" : "s"} attached`] : [],
    path: taskPath(t.projectId, t.id),
    actionLabel: "Open task",
    attachments: m.attachments,
  });
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function trim(s: string, max: number): string {
  const t = s.trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

function safeDate(iso: string, pattern: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : format(d, pattern);
}

/** Short text for the reply quote / chat list preview of a card. */
export function cardPreview(m: Message): string | null {
  if (m.deadlineReminder) return `Reminder · ${m.deadlineReminder.title}`;
  if (m.noteActivity) return `${NOTE_TYPE_LABEL[m.noteActivity.noteType] ?? "Note"} · ${m.noteActivity.noteTitle}`;
  if (m.clientIssue) return `Reported · ${m.clientIssue.title}`;
  if (m.taskComment) return `Task comment · ${m.taskComment.comment}`;
  if (m.noteComment) return `Note comment · ${m.noteComment.comment}`;
  if (m.proofBypass) return `Proof request · ${m.proofBypass.taskTitle}`;
  if (m.kind === "rejection") return `Task rejected · ${m.body}`;
  if (isProofOfWork(m)) return `Proof of work · ${m.task?.title ?? ""}`;
  return null;
}
