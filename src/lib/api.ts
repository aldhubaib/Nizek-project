import { API_URL } from "./config";
import { sessionCookie } from "./auth-client";
import type {
  AttachmentInput,
  FileSearchHit,
  ImportantMessage,
  InboxResponse,
  LinkPreview,
  Me,
  MessageSearchHit,
  MessagesPage,
  Person,
  ReactionSummary,
  SentMessage,
  ThreadChanges,
  ThreadResponse,
} from "./types";

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

type Method = "GET" | "POST" | "PATCH" | "DELETE";

async function request<T>(
  path: string,
  init: { method?: Method; body?: unknown; signal?: AbortSignal } = {},
): Promise<T> {
  const cookie = await sessionCookie();
  const headers: Record<string, string> = { Accept: "application/json" };
  if (cookie) headers.Cookie = cookie;
  if (init.body !== undefined) headers["Content-Type"] = "application/json";

  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, {
      method: init.method ?? "GET",
      headers,
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      // The cookie is attached by hand; letting fetch manage cookies as well
      // can replace it with a stale one.
      credentials: "omit",
      signal: init.signal,
    });
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") throw err;
    throw new ApiError(0, `Can't reach ${API_URL}.`);
  }

  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    try {
      const data = (await res.json()) as { error?: string };
      if (data?.error) message = data.error;
    } catch {
      // Non-JSON error body — keep the generic message.
    }
    throw new ApiError(res.status, message);
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

const enc = encodeURIComponent;

export const api = {
  me: () => request<Me>("/api/mobile/me"),

  inbox: () => request<InboxResponse>("/api/mobile/inbox"),
  inboxChanges: (since: string) =>
    request<InboxResponse>(`/api/mobile/inbox?since=${enc(since)}`),

  thread: (threadId: string, around?: string) =>
    request<ThreadResponse>(
      `/api/mobile/threads/${enc(threadId)}${around ? `?around=${enc(around)}` : ""}`,
    ),
  olderMessages: (threadId: string, cursor: string) =>
    request<MessagesPage>(`/api/mobile/threads/${enc(threadId)}/messages?cursor=${enc(cursor)}`),
  threadChanges: (threadId: string, since: string) =>
    request<ThreadChanges>(`/api/mobile/threads/${enc(threadId)}/changes?since=${enc(since)}`),
  send: (
    threadId: string,
    body: { body: string; replyToId?: string | null; attachments?: AttachmentInput[] },
  ) =>
    request<{ message: SentMessage }>(`/api/mobile/threads/${enc(threadId)}/messages`, {
      method: "POST",
      body,
    }),
  markRead: (threadId: string) =>
    request<{ unread: number | null; inboxUnread: number | null }>(
      `/api/mobile/threads/${enc(threadId)}/read`,
      { method: "POST" },
    ),
  markDelivered: (threadId: string) =>
    request<{ ok: true }>(`/api/mobile/threads/${enc(threadId)}/delivered`, { method: "POST" }),
  markUnread: (threadId: string) =>
    request<{ ok: true }>(`/api/mobile/threads/${enc(threadId)}/unread`, { method: "POST" }),
  typing: (threadId: string) =>
    request<{ ok: true }>(`/api/mobile/threads/${enc(threadId)}/typing`, { method: "POST" }),

  editMessage: (messageId: string, body: string) =>
    request<{ id: string; body: string; updatedAt: string }>(`/api/mobile/messages/${enc(messageId)}`, {
      method: "PATCH",
      body: { body },
    }),
  deleteMessage: (messageId: string, scope: "me" | "everyone") =>
    request<{ ok: true }>(`/api/mobile/messages/${enc(messageId)}`, {
      method: "DELETE",
      body: { scope },
    }),
  react: (messageId: string, emoji: string) =>
    request<{ messageId: string; reactions: ReactionSummary[] }>(
      `/api/mobile/messages/${enc(messageId)}/reactions`,
      { method: "POST", body: { emoji } },
    ),
  toggleImportant: (messageId: string) =>
    request<{ important: boolean }>(`/api/mobile/messages/${enc(messageId)}/important`, {
      method: "POST",
    }),
  important: () => request<{ messages: ImportantMessage[] }>("/api/mobile/important"),

  people: () => request<{ people: Person[] }>("/api/mobile/people"),
  openDm: (memberId: string) =>
    request<{ threadId: string }>("/api/mobile/dm", { method: "POST", body: { memberId } }),
  searchMessages: (
    q: string,
    cursor: { before: string; beforeId: string } | { fileBefore: string; fileBeforeId: string } | null,
    signal?: AbortSignal,
    threadId?: string,
  ) => {
    const params = new URLSearchParams({ q });
    if (threadId) params.set("thread", threadId);
    if (cursor && "before" in cursor) {
      params.set("before", cursor.before);
      params.set("beforeId", cursor.beforeId);
    }
    if (cursor && "fileBefore" in cursor) {
      params.set("fileBefore", cursor.fileBefore);
      params.set("fileBeforeId", cursor.fileBeforeId);
    }
    return request<{
      messages: MessageSearchHit[];
      hasMore: boolean;
      files: FileSearchHit[];
      filesHasMore: boolean;
    }>(`/api/mobile/search?${params.toString()}`, { signal });
  },

  /** Open Graph summary for the first link in a message (panel route, cached there). */
  linkPreview: (url: string, signal?: AbortSignal) =>
    request<LinkPreview>(`/api/link-preview?url=${enc(url)}`, { signal }),

  // Push notifications
  registerPushToken: (body: {
    token: string;
    deviceId: string;
    platform: "ios" | "android";
    deviceName?: string | null;
    appVersion?: string | null;
  }) => request<{ ok: true }>("/api/mobile/push/token", { method: "POST", body }),
  unregisterPushToken: (body: { token?: string; deviceId?: string }) =>
    request<{ ok: true; removed: number }>("/api/mobile/push/token", { method: "DELETE", body }),
  /** Tells the server which chat this phone is looking at (null = none). */
  activeThread: (deviceId: string, threadKey: string | null, signal?: AbortSignal) =>
    request<{ ok: true }>("/api/mobile/active-thread", {
      method: "POST",
      body: { deviceId, threadKey },
      signal,
    }),
};

export type UploadedFile = {
  url: string;
  filename: string;
  fileSize: number;
  mimeType: string | null;
};

/**
 * Uploads one file through the panel's `/api/upload` (same route the web
 * composer uses as a fallback; 100 MB limit). Returns what `send` needs.
 */
export async function uploadFile(file: {
  uri: string;
  name: string;
  mimeType: string | null;
}): Promise<UploadedFile> {
  const cookie = await sessionCookie();
  const form = new FormData();
  // React Native's FormData accepts a { uri, name, type } object for files.
  form.append("file", {
    uri: file.uri,
    name: file.name,
    type: file.mimeType ?? "application/octet-stream",
  } as unknown as Blob);

  let res: Response;
  try {
    res = await fetch(`${API_URL}/api/upload`, {
      method: "POST",
      headers: cookie ? { Cookie: cookie } : undefined,
      body: form,
      credentials: "omit",
    });
  } catch {
    throw new ApiError(0, "Upload failed. Check your connection.");
  }
  const data = (await res.json().catch(() => ({}))) as Partial<UploadedFile> & { error?: string };
  if (!res.ok || !data.url) {
    throw new ApiError(res.status, data.error ?? "Upload failed");
  }
  return {
    url: data.url,
    filename: data.filename ?? file.name,
    fileSize: data.fileSize ?? 0,
    mimeType: data.mimeType ?? file.mimeType,
  };
}
