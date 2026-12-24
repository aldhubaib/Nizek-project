// Pure decision logic for the in-app notification chime. Unit tested — keep
// free of browser globals; the caller passes the current context in.

import { NOTIFICATION_NEW } from "@/lib/channels";
import type { ThreadNotificationLevel } from "@/lib/notification-prefs";
import { inboxThreadIdFromLinkUrl } from "@/lib/notification-read";

export interface SoundEventPayload {
  type?: string;
  authorId?: string;
  threadKey?: string | null;
  notification?: {
    type?: string | null;
    linkUrl?: string | null;
    tag?: string | null;
  } | null;
}

export interface SoundContext {
  currentUserId?: string;
  /** document.visibilityState === "visible" && document.hasFocus() */
  appFocused: boolean;
  /** Current location.pathname, used to skip the chime for the open thread. */
  pathname: string;
  /** Per-device / server-synced preference. Defaults to enabled. */
  soundEnabled?: boolean;
  /** Per-thread notification levels ("all" | "mentions" | "none"). */
  threadLevels?: Record<string, ThreadNotificationLevel>;
}

export type SoundDecisionReason =
  | "played"
  | "invalid-payload"
  | "not-notification-new"
  | "app-not-focused"
  | "viewing-thread"
  | "self-authored"
  | "thread-muted"
  | "mentions-only"
  | "sound-disabled";

export type SoundDecision = {
  play: boolean;
  reason: SoundDecisionReason;
};

function projectThreadKeyFromLinkUrl(linkUrl: string | null | undefined): string | null {
  if (typeof linkUrl !== "string") return null;
  const projectMatch = /\/dashboard\/projects\/([\w-]+)/.exec(linkUrl);
  return projectMatch ? `project-${projectMatch[1]}` : null;
}

function threadKeyFromSoundPayload(payload: SoundEventPayload): string | null {
  if (payload.threadKey) return payload.threadKey;
  const tag = payload.notification?.tag;
  if (typeof tag === "string" && tag.startsWith("thread-")) {
    const key = tag.slice("thread-".length);
    if (key) return key;
  }
  const linkUrl = payload.notification?.linkUrl;
  const inboxId = inboxThreadIdFromLinkUrl(linkUrl);
  if (inboxId) return inboxId;
  return projectThreadKeyFromLinkUrl(linkUrl);
}

/**
 * WhatsApp / mobile parity behavior:
 * - Chime ONLY for `notification.new`.
 * - No chime when the app isn't focused/visible — OS push covers that case.
 * - No chime when the user is already looking at the thread the notification
 *   links to, or when the current user authored it.
 * - Respects per-thread notification levels:
 *   - "none" (muted) → never chime
 *   - "mentions" → only chime when notification.type === "mention"
 */
export function decideNotificationSound(
  payload: SoundEventPayload | null | undefined,
  ctx: SoundContext,
): SoundDecision {
  if (!payload || typeof payload !== "object") {
    return { play: false, reason: "invalid-payload" };
  }
  if (payload.type !== NOTIFICATION_NEW) {
    return { play: false, reason: "not-notification-new" };
  }
  if (!ctx.appFocused) {
    return { play: false, reason: "app-not-focused" };
  }
  if (
    ctx.currentUserId &&
    payload.authorId &&
    payload.authorId === ctx.currentUserId
  ) {
    return { play: false, reason: "self-authored" };
  }

  const linkUrl = payload.notification?.linkUrl;
  if (linkUrl && isViewingLink(ctx.pathname, linkUrl)) {
    return { play: false, reason: "viewing-thread" };
  }

  const threadKey = threadKeyFromSoundPayload(payload);
  const fallbackKey = projectThreadKeyFromLinkUrl(linkUrl);
  const level =
    (threadKey ? ctx.threadLevels?.[threadKey] : undefined) ??
    (fallbackKey ? ctx.threadLevels?.[fallbackKey] : undefined) ??
    "all";
  if (level === "none") {
    return { play: false, reason: "thread-muted" };
  }
  if (level === "mentions" && payload.notification?.type !== "mention") {
    return { play: false, reason: "mentions-only" };
  }

  if (ctx.soundEnabled === false) {
    return { play: false, reason: "sound-disabled" };
  }

  return { play: true, reason: "played" };
}

export function shouldPlayNotificationSound(
  payload: SoundEventPayload | null | undefined,
  ctx: SoundContext,
): boolean {
  return decideNotificationSound(payload, ctx).play;
}

/** True when the current pathname is the page the notification links to. */
export function isViewingLink(pathname: string, linkUrl: string): boolean {
  try {
    const linkPath = linkUrl.startsWith("http")
      ? new URL(linkUrl).pathname
      : linkUrl.split("?")[0];
    const current = pathname.split("?")[0].replace(/\/$/, "");
    const target = linkPath.replace(/\/$/, "");
    return current === target;
  } catch {
    return false;
  }
}
