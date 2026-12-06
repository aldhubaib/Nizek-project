import { useCallback, useEffect, useRef } from "react";
import { AppState } from "react-native";
import { skipToken, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import {
  loadInboxSyncCursor,
  loadInboxThreads,
  saveInboxSyncCursor,
  saveInboxThreads,
} from "@/lib/local-store";
import type { InboxThread, UserEvent } from "@/lib/types";
import { nextSyncCursor } from "@/lib/thread-sync";
import { useChannel, useRealtime, userChannel } from "@/realtime/centrifugo";
import { getActiveThread } from "@/features/thread/active-thread";

export const INBOX_QUERY_KEY = ["inbox"] as const;

const ANNOUNCEMENTS_THREAD_ID = "conv-announcements";
/** Grace window so an in-flight `/inbox` started before `POST /read` finishes never resurrects a cleared badge. */
const LOCAL_READ_GRACE_MS = 2_000;
const localReadAt = new Map<string, number>();

export function noteLocalRead(threadId: string) {
  localReadAt.set(threadId, Date.now());
}

export function clearLocalRead(threadId: string) {
  localReadAt.delete(threadId);
}

/** Update the inbox cache and persist the same snapshot to SQLite. */
export function patchInboxCache(
  queryClient: QueryClient,
  fn: (threads: InboxThread[]) => InboxThread[],
) {
  queryClient.setQueryData<InboxThread[]>(INBOX_QUERY_KEY, (prev) => {
    if (!prev) return prev;
    const next = fn(prev);
    saveInboxThreads(next);
    return next;
  });
}

function reconcileFetchedThreads(threads: InboxThread[], fetchStartedAt: number): InboxThread[] {
  const active = getActiveThread();
  return threads.map((t) => {
    const readAt = localReadAt.get(t.id);
    const recentlyRead = readAt !== undefined && readAt > fetchStartedAt - LOCAL_READ_GRACE_MS;
    if ((t.id === active || recentlyRead) && (t.unread > 0 || t.markedUnread || t.mentionUnread)) {
      return { ...t, unread: 0, markedUnread: false, mentionUnread: false };
    }
    return t;
  });
}

/** Threads sorted newest first, Announcements pinned on top (server order). */
export function sortThreads(threads: InboxThread[]): InboxThread[] {
  const pinned = threads.filter((t) => t.id === ANNOUNCEMENTS_THREAD_ID);
  const rest = threads
    .filter((t) => t.id !== ANNOUNCEMENTS_THREAD_ID)
    .sort((a, b) => {
      const ta = a.lastAt ? new Date(a.lastAt).getTime() : 0;
      const tb = b.lastAt ? new Date(b.lastAt).getTime() : 0;
      return tb - ta;
    });
  return [...pinned, ...rest];
}

/** `/dashboard/messages/conv-abc` → `conv-abc` (what notification.read carries). */
function threadIdFromLinkUrl(url: string): string | null {
  const m = /\/dashboard\/messages\/([^/?#]+)/.exec(url);
  return m ? m[1] : null;
}

/**
 * Single owner of inbox fetching, foreground catch-up, and the personal
 * Centrifugo `user:` subscription. Mounted once inside `(app)/_layout.tsx` so
 * screens (`ChatsScreen`, `search`, `share`, `forward`) share one cache without
 * duplicating realtime handlers.
 */
export function InboxSync() {
  const queryClient = useQueryClient();
  const rt = useRealtime();
  const memberId = rt?.memberId ?? "";

  const syncCursorRef = useRef<string>(
    loadInboxSyncCursor() ?? nextSyncCursor(new Date().toISOString(), 60_000),
  );
  const syncingRef = useRef(false);

  useQuery({
    queryKey: INBOX_QUERY_KEY,
    initialData: () => {
      const cached = loadInboxThreads();
      return cached.length > 0 ? sortThreads(cached) : undefined;
    },
    initialDataUpdatedAt: 0,
    queryFn: async () => {
      const fetchStartedAt = Date.now();
      const res = await api.inbox();
      const cursor = nextSyncCursor(res.serverTime);
      syncCursorRef.current = cursor;
      saveInboxSyncCursor(cursor);
      const sorted = sortThreads(reconcileFetchedThreads(res.threads ?? [], fetchStartedAt));
      saveInboxThreads(sorted);
      return sorted;
    },
  });

  const syncChanges = useCallback(async () => {
    if (syncingRef.current) return;
    syncingRef.current = true;
    const fetchStartedAt = Date.now();
    try {
      const res = await api.inboxChanges(syncCursorRef.current);
      const cursor = nextSyncCursor(res.serverTime);
      syncCursorRef.current = cursor;
      saveInboxSyncCursor(cursor);
      if (res.threads) {
        const sorted = sortThreads(reconcileFetchedThreads(res.threads, fetchStartedAt));
        saveInboxThreads(sorted);
        queryClient.setQueryData(INBOX_QUERY_KEY, sorted);
      }
    } catch {
      // Best effort — the next open or realtime event reconciles.
    } finally {
      syncingRef.current = false;
    }
  }, [queryClient]);

  // Foreground after a brief switch away → probe for changes.
  useEffect(() => {
    let hiddenAt: number | null = null;
    const sub = AppState.addEventListener("change", (state) => {
      if (state !== "active") {
        hiddenAt = hiddenAt ?? Date.now();
        return;
      }
      if (hiddenAt && Date.now() - hiddenAt > 3_000) void syncChanges();
      hiddenAt = null;
    });
    return () => sub.remove();
  }, [syncChanges]);

  useChannel(
    memberId ? userChannel(memberId) : null,
    (data) => {
      const ev = data as UserEvent | null;
      if (!ev || typeof ev !== "object") return;

      if (ev.type === "inbox") {
        const current = queryClient.getQueryData<InboxThread[]>(INBOX_QUERY_KEY);
        const idx = current?.findIndex((t) => t.id === ev.threadId) ?? -1;
        if (!current || idx === -1) {
          // A thread we have never seen (new DM, new project) — rebuild.
          void queryClient.invalidateQueries({ queryKey: INBOX_QUERY_KEY });
          return;
        }
        const fromMe = ev.authorId === memberId;
        const viewing = getActiveThread() === ev.threadId;
        const keepUnread = ev.bumpUnread === false;
        if (!fromMe && !viewing && !keepUnread) {
          clearLocalRead(ev.threadId);
          void api.markDelivered(ev.threadId).catch(() => {});
        }
        patchInboxCache(queryClient, (threads) =>
          sortThreads(
            threads.map((t) =>
              t.id === ev.threadId
                ? {
                    ...t,
                    lastMessage: ev.lastMessage,
                    lastAuthor: keepUnread ? ev.lastAuthor : fromMe ? "You" : ev.lastAuthor,
                    lastAt: ev.lastAt,
                    unread: fromMe ? 0 : keepUnread || viewing ? t.unread : t.unread + 1,
                    markedUnread: fromMe ? false : t.markedUnread,
                    mentionUnread: fromMe
                      ? false
                      : keepUnread || viewing
                        ? t.mentionUnread
                        : ev.mentionedIds?.includes(memberId)
                          ? true
                          : t.mentionUnread,
                  }
                : t,
            ),
          ),
        );
        return;
      }

      if (ev.type === "notification.read" && Array.isArray(ev.linkUrls)) {
        const ids = new Set(
          ev.linkUrls.map((u) => threadIdFromLinkUrl(String(u))).filter((x): x is string => Boolean(x)),
        );
        if (ids.size === 0) return;
        for (const id of ids) noteLocalRead(id);
        patchInboxCache(queryClient, (threads) =>
          threads.map((t) =>
            ids.has(t.id) ? { ...t, unread: 0, markedUnread: false, mentionUnread: false } : t,
          ),
        );
        return;
      }

      if (ev.type === "notification.read-all") {
        patchInboxCache(queryClient, (threads) =>
          threads.map((t) => {
            noteLocalRead(t.id);
            return { ...t, unread: 0, markedUnread: false, mentionUnread: false };
          }),
        );
      }
    },
    ({ recovered }) => {
      if (!recovered) void syncChanges();
    },
  );

  return null;
}

/**
 * Read-only view of the chat list + inbox row actions. Fetching and realtime
 * updates live in `InboxSync` so multiple screens never duplicate handlers.
 */
export function useInbox() {
  const queryClient = useQueryClient();

  const query = useQuery<InboxThread[]>({
    queryKey: INBOX_QUERY_KEY,
    queryFn: skipToken,
  });

  const refetch = useCallback(
    () => queryClient.refetchQueries({ queryKey: INBOX_QUERY_KEY }),
    [queryClient],
  );

  /** Instant: the pill disappears the moment the user opens the chat. */
  const clearUnread = useCallback(
    (threadId: string) => {
      noteLocalRead(threadId);
      patchInboxCache(queryClient, (threads) =>
        threads.map((t) =>
          t.id === threadId && (t.unread > 0 || t.markedUnread || t.mentionUnread)
            ? { ...t, unread: 0, markedUnread: false, mentionUnread: false }
            : t,
        ),
      );
    },
    [queryClient],
  );

  /** Reminder on this account only. Does not tell the other person. */
  const rememberUnread = useCallback(
    (threadId: string) => {
      clearLocalRead(threadId);
      patchInboxCache(queryClient, (threads) =>
        threads.map((t) => (t.id === threadId ? { ...t, markedUnread: true } : t)),
      );
      void api.markUnread(threadId).catch(() => {
        void queryClient.invalidateQueries({ queryKey: INBOX_QUERY_KEY });
      });
    },
    [queryClient],
  );

  /** Mark the chat read from the list. This is a real read, so receipts go out. */
  const markReadThread = useCallback(
    (threadId: string) => {
      clearUnread(threadId);
      void api.markRead(threadId).catch(() => {
        void queryClient.invalidateQueries({ queryKey: INBOX_QUERY_KEY });
      });
    },
    [clearUnread, queryClient],
  );

  return {
    threads: query.data ?? [],
    isLoading: query.isPending,
    isRefreshing: query.isFetching && !query.isPending,
    error: query.error,
    refetch,
    clearUnread,
    rememberUnread,
    markReadThread,
  };
}

/** Real unread messages, or 1 for a personal reminder that has none. */
export function inboxAttention(thread: Pick<InboxThread, "unread" | "markedUnread">): number {
  if (thread.unread > 0) return thread.unread;
  return thread.markedUnread ? 1 : 0;
}

/** Chats that still need a look. A chat with four new messages counts once. */
export function unreadChatCount(threads: Pick<InboxThread, "unread" | "markedUnread">[]): number {
  return threads.reduce((sum, thread) => sum + (thread.unread > 0 || thread.markedUnread ? 1 : 0), 0);
}

/** Unread chats, for the Chats tab and the count beside Back. */
export function useInboxUnreadTotal(): number {
  const { data } = useQuery<InboxThread[]>({
    queryKey: INBOX_QUERY_KEY,
    queryFn: skipToken,
  });
  return unreadChatCount(data ?? []);
}
