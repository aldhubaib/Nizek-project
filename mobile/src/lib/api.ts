import { File } from "expo-file-system";
import { API_URL } from "./config";
import { notifyUnauthorized, sessionCookie } from "./auth-client";
import type {
  AttachmentInput,
  FileSearchHit,
  GroupChatDetails,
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
  ThreadLinkPage,
  ThreadMediaPage,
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

type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

const DEFAULT_REQUEST_TIMEOUT_MS = 20_000;

async function request<T>(
  path: string,
  init: { method?: Method; body?: unknown; signal?: AbortSignal; timeoutMs?: number } = {},
): Promise<T> {
  const cookie = await sessionCookie();
  const headers: Record<string, string> = { Accept: "application/json" };
  if (cookie) headers.Cookie = cookie;
  if (init.body !== undefined) headers["Content-Type"] = "application/json";

  const controller = new AbortController();
  let timedOut = false;
  const timeoutMs = init.timeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  const onExternalAbort = () => controller.abort();
  if (init.signal) {
    if (init.signal.aborted) controller.abort();
    else init.signal.addEventListener("abort", onExternalAbort, { once: true });
  }

  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, {
      method: init.method ?? "GET",
      headers,
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      // The cookie is attached by hand; letting fetch manage cookies as well
      // can replace it with a stale one.
      credentials: "omit",
      signal: controller.signal,
    });
  } catch (err) {
    if (timedOut) throw new ApiError(0, "Request timed out. Check your connection.");
    if (err instanceof Error && err.name === "AbortError") throw err;
    throw new ApiError(0, `Can't reach ${API_URL}.`);
  } finally {
    clearTimeout(timer);
    init.signal?.removeEventListener("abort", onExternalAbort);
  }

  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    try {
      const data = (await res.json()) as { error?: string };
      if (data?.error) message = data.error;
    } catch {
      // Non-JSON error body — keep the generic message.
    }
    if (res.status === 401 || message === "ACCOUNT_BLOCKED") {
      void notifyUnauthorized(res.status, message);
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
    body: { body: string; clientMessageId?: string | null; replyToId?: string | null; attachments?: AttachmentInput[] },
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
  setNotificationLevel: (threadId: string, level: "all" | "mentions" | "none") =>
    request<{ level: "all" | "mentions" | "none" }>(
      `/api/mobile/threads/${enc(threadId)}/notifications`,
      { method: "PUT", body: { level } },
    ),
  typing: (threadId: string) =>
    request<{ ok: true }>(`/api/mobile/threads/${enc(threadId)}/typing`, { method: "POST" }),
  threadMedia: (
    threadId: string,
    kind: "media" | "docs",
    cursor: { before: string; beforeId: string } | null,
  ) => {
    const params = new URLSearchParams({ kind });
    if (cursor) {
      params.set("before", cursor.before);
      params.set("beforeId", cursor.beforeId);
    }
    return request<ThreadMediaPage>(
      `/api/mobile/threads/${enc(threadId)}/media?${params.toString()}`,
    );
  },
  threadLinks: (threadId: string, cursor: { before: string; beforeId: string } | null) => {
    const params = new URLSearchParams();
    if (cursor) {
      params.set("before", cursor.before);
      params.set("beforeId", cursor.beforeId);
    }
    const q = params.toString();
    return request<ThreadLinkPage>(
      `/api/mobile/threads/${enc(threadId)}/links${q ? `?${q}` : ""}`,
    );
  },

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
  important: (threadId?: string) => {
    const q = threadId ? `?thread=${encodeURIComponent(threadId)}` : "";
    return request<{ messages: ImportantMessage[] }>(`/api/mobile/important${q}`);
  },

  people: () => request<{ people: Person[] }>("/api/mobile/people"),
  openDm: (memberId: string) =>
    request<{ threadId: string }>("/api/mobile/dm", { method: "POST", body: { memberId } }),
  createGroup: (body: { title: string; memberIds: string[]; avatarUrl?: string | null }) =>
    request<{
      threadId: string;
      conversationId: string;
      title: string;
      avatarUrl: string | null;
      memberIds: string[];
    }>("/api/mobile/groups", { method: "POST", body }),
  groupDetails: (conversationId: string) =>
    request<GroupChatDetails>(`/api/mobile/groups/${enc(conversationId)}`),
  updateGroup: (conversationId: string, body: { title?: string; avatarUrl?: string | null }) =>
    request<{ title: string; avatarUrl: string | null }>(
      `/api/mobile/groups/${enc(conversationId)}`,
      { method: "PATCH", body },
    ),
  addGroupMembers: (conversationId: string, memberIds: string[]) =>
    request<{ addedCount: number }>(`/api/mobile/groups/${enc(conversationId)}/members`, {
      method: "POST",
      body: { memberIds },
    }),
  removeGroupMember: (conversationId: string, userId: string) =>
    request<{ removed: boolean }>(
      `/api/mobile/groups/${enc(conversationId)}/members/${enc(userId)}`,
      { method: "DELETE" },
    ),
  setGroupArchived: (conversationId: string, archived: boolean) =>
    request<{ archivedAt: string | null }>(`/api/mobile/groups/${enc(conversationId)}/archive`, {
      method: "POST",
      body: { archived },
    }),
  /** One-time URL that signs the in-app browser in as this person. */
  panelHandoff: (path: string) =>
    request<{ url: string }>("/api/mobile/panel-handoff", { method: "POST", body: { path } }),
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

  /** Presigned PUT URL for direct phone-to-R2 uploads. */
  presignUpload: (body: { filename: string; contentType: string; size: number }) =>
    request<{ uploadUrl: string; url: string; key: string }>("/api/upload/presign", {
      method: "POST",
      body,
    }),
};

export type UploadedFile = {
  url: string;
  filename: string;
  fileSize: number;
  mimeType: string | null;
};

const DIRECT_UPLOAD_TIMEOUT_MS = 120_000;

function putBytesWithProgress(
  uploadUrl: string,
  bytes: Uint8Array,
  contentType: string,
  onProgress?: (ratio: number) => void,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", uploadUrl);
    xhr.timeout = DIRECT_UPLOAD_TIMEOUT_MS;
    xhr.setRequestHeader("Content-Type", contentType);
    if (onProgress && xhr.upload) {
      xhr.upload.onprogress = (ev) => {
        if (ev.lengthComputable && ev.total > 0) {
          onProgress(ev.loaded / ev.total);
        }
      };
    }
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress?.(1);
        resolve();
      } else {
        reject(new ApiError(xhr.status, `Upload failed (${xhr.status})`));
      }
    };
    xhr.onerror = () => reject(new ApiError(0, "Upload failed: network error."));
    xhr.ontimeout = () => reject(new ApiError(0, "Upload timed out. Check your connection."));
    xhr.send(bytes);
  });
}

/**
 * Uploads one file directly from the phone to Cloudflare R2 using a presigned
 * PUT URL (same route the web composer uses), avoiding Node buffering in Oregon.
 */
export async function uploadFile(
  file: {
    uri: string;
    name: string;
    mimeType: string | null;
    size?: number | null;
  },
  onProgress?: (ratio: number) => void,
): Promise<UploadedFile> {
  const localFile = new File(file.uri);
  // A missing local file makes fetch fail exactly like a dead network, so
  // check it first and say which one it is.
  if (file.uri.startsWith("file://") && !localFile.exists) {
    throw new ApiError(0, `${file.name} is no longer on this phone. Attach it again.`);
  }
  const contentType = file.mimeType ?? (localFile.type || "application/octet-stream");
  const bytes = await localFile.bytes();
  const fileSize = bytes.byteLength || file.size || 0;

  onProgress?.(0.05);
  const { uploadUrl, url } = await api.presignUpload({
    filename: file.name,
    contentType,
    size: fileSize,
  });

  await putBytesWithProgress(uploadUrl, bytes, contentType, (r) => {
    onProgress?.(0.05 + r * 0.95);
  });

  return {
    url,
    filename: file.name,
    fileSize,
    mimeType: contentType,
  };
}
