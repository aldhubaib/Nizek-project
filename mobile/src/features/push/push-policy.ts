export type PushData = {
  kind?: "notification" | "badge";
  url?: string;
  threadId?: string;
  tag?: string;
  type?: string;
};

export type ThreadNotifyLevel = "all" | "mentions" | "none";

/**
 * Where a tap should go. Chat pushes carry the thread key directly; other
 * kinds (deadlines, task/PoW updates) only have the panel URL, which maps onto
 * the project chat rather than an isolated task thread. Anything else lands on
 * the Chats tab.
 */
export function threadIdForPush(data: PushData): string | null {
  const url = typeof data.url === "string" ? data.url : "";
  const projectFromTask = /\/dashboard\/projects\/([\w-]+)\/tasks\/[\w-]+/.exec(url);
  if (data.threadId && /^(conv|project)-[\w-]{1,64}$/.test(data.threadId)) {
    return data.threadId;
  }
  if (data.threadId && /^task-[\w-]{1,64}$/.test(data.threadId)) {
    return projectFromTask ? `project-${projectFromTask[1]}` : data.threadId;
  }
  const messages = /\/dashboard\/messages\/((?:conv|project)-[\w-]+)/.exec(url);
  if (messages) return messages[1];
  if (projectFromTask) return `project-${projectFromTask[1]}`;
  return null;
}

/**
 * Foreground banner policy:
 *  - badge-only sync → silent badge update
 *  - actively viewing that thread → suppress
 *  - muted ("none") → suppress
 *  - "mentions" and not a mention push → suppress
 *  - otherwise → show banner + sound
 */
export function shouldShowForegroundPush(input: {
  data: PushData;
  activeThreadId: string | null;
  threadLevel: ThreadNotifyLevel;
}): { banner: boolean; badge: boolean } {
  const { data, activeThreadId, threadLevel } = input;
  if (data.kind === "badge") return { banner: false, badge: true };
  const threadId = threadIdForPush(data);
  if (threadId !== null && activeThreadId === threadId) {
    return { banner: false, badge: false };
  }
  if (threadLevel === "none") return { banner: false, badge: false };
  if (threadLevel === "mentions" && data.type !== "mention") {
    return { banner: false, badge: false };
  }
  return { banner: true, badge: true };
}
