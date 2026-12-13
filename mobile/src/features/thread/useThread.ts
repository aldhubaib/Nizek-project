import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AppState } from "react-native";
import * as Crypto from "expo-crypto";
import { useQueryClient } from "@tanstack/react-query";
import { api, ApiError, uploadFile } from "@/lib/api";
import {
  deleteThreadMessages,
  loadThreadSnapshot,
  saveThreadSnapshot,
  updateThreadMeta,
  upsertThreadMessages,
} from "@/lib/local-store";
import { loadThreadOutboxSync, saveThreadOutbox } from "./outbox-store";
import { setUploadProgress } from "./upload-progress";
import type {
  Attachment,
  AttachmentInput,
  Message,
  ReactionSummary,
  SentMessage,
  ThreadEvent,
  ThreadMeta,
} from "@/lib/types";
import { applyPeerDelivery, applyPeerRead, type PeerReads } from "@/lib/read-receipts";
import {
  applyThreadChanges,
  firstUnreadMessageId,
  mergeThreadMessages,
  reinsertMessage,
  replaceThreadMessages,
  threadSyncCursor,
} from "@/lib/thread-sync";
import { encodeMentions, type Mentionable } from "@/lib/mentions";
import { useChannel, useRealtime, useTyping } from "@/realtime/centrifugo";
import { noteLocalRead, patchInboxCache, sortThreads } from "@/features/inbox/useInbox";
import { reactionExcerpt, reactionPreviewLine } from "@/lib/reaction-preview";
import { formatVoiceClock } from "@/features/voice/waveform";
import { useActiveThreadHeartbeat } from "@/features/push/useActiveThreadHeartbeat";
import { subscribeThreadRefresh } from "./active-thread";

export type LocalFile = {
  uri: string;
  name: string;
  mimeType: string | null;
  size: number | null;
  isImage: boolean;
  width?: number;
  height?: number;
  /** Voice notes recorded here. */
  durationMs?: number;
  waveform?: number[];
};

/** A message the user sent that the server has not confirmed yet. */
export type OutboxItem = {
  localId: string;
  body: string; // display text (plain "@Name")
  rawBody: string; // what goes to the server (mention tokens)
  replyToId: string | null;
  files: LocalFile[];
  /** Uploaded R2 attachments cached so a retry skips re-uploading already uploaded files. */
  uploadedAttachments?: AttachmentInput[];
  createdAt: string;
  status: "sending" | "failed";
  error?: string;
};

function fromSent(m: SentMessage & { updatedAt?: string; edited?: boolean }): Message {
  return {
    id: m.id,
    clientMessageId: m.clientMessageId ?? null,
    authorId: m.authorId,
    authorName: m.authorName,
    authorImageUrl: m.authorImageUrl ?? null,
    body: m.body,
    createdAt: m.createdAt,
    updatedAt: m.updatedAt ?? m.createdAt,
    edited: m.edited ?? false,
    replyToId: m.replyToId ?? null,
    replyTo: m.replyTo ?? null,
    attachments: m.attachments ?? [],
    reactions: [],
    kind: m.kind,
    task: m.task ?? null,
    mentions: m.mentions ?? [],
    important: false,
    ...pickCards(m),
  };
}

function pickCards(m: object) {
  const src = m as Partial<Message>;
  return {
    deadlineReminder: src.deadlineReminder ?? null,
    noteComment: src.noteComment ?? null,
    taskComment: src.taskComment ?? null,
    noteActivity: src.noteActivity ?? null,
    clientIssue: src.clientIssue ?? null,
    proofBypass: src.proofBypass ?? null,
  };
}

const newLocalId = () => Crypto.randomUUID();

/** Match a server message arriving over realtime to an outbox bubble. */
export function findMatchingOutbox(outbox: OutboxItem[], m: Message): OutboxItem | undefined {
  if (m.clientMessageId) {
    const byId = outbox.find((o) => o.localId === m.clientMessageId);
    if (byId) return byId;
  }
  const body = m.body.trim();
  return outbox.find(
    (o) =>
      o.status === "sending" &&
      (o.body === body || o.rawBody === body) &&
      (o.replyToId ?? null) === (m.replyToId ?? null) &&
      o.files.length === m.attachments.length,
  );
}

export function useThread(threadId: string, focusMessageId?: string) {
  const rt = useRealtime();
  const memberId = rt?.memberId ?? "";
  const queryClient = useQueryClient();

  const initialSnap = useMemo(
    () => (focusMessageId ? null : loadThreadSnapshot(threadId)),
    [threadId, focusMessageId],
  );

  const [meta, setMeta] = useState<ThreadMeta | null>(() => initialSnap?.meta ?? null);
  const metaRef = useRef<ThreadMeta | null>(initialSnap?.meta ?? null);
  useEffect(() => {
    metaRef.current = meta;
  }, [meta]);
  const [messages, setMessages] = useState<Message[]>(() => initialSnap?.messages ?? []);
  // Latest messages for callbacks that must not re-subscribe on every change.
  const messagesRef = useRef<Message[]>(initialSnap?.messages ?? []);
  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);
  const [hasMore, setHasMore] = useState(() => initialSnap?.hasMore ?? false);
  const anchoredRef = useRef(false);
  const [anchored, setAnchored] = useState(false);
  const [loading, setLoading] = useState(() => !initialSnap);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [peerReads, setPeerReads] = useState<PeerReads>(() => initialSnap?.meta.peerReads ?? {});
  const [peerDeliveries, setPeerDeliveries] = useState<PeerReads>(
    () => initialSnap?.meta.peerDeliveries ?? initialSnap?.meta.peerReads ?? {},
  );
  const [outbox, setOutbox] = useState<OutboxItem[]>(() => loadThreadOutboxSync(threadId));
  const outboxRef = useRef<OutboxItem[]>(outbox);
  const updateOutbox = useCallback(
    (updater: (prev: OutboxItem[]) => OutboxItem[]) => {
      const next = updater(outboxRef.current);
      outboxRef.current = next;
      setOutbox(next);
      saveThreadOutbox(threadId, next);
    },
    [threadId],
  );
  // Maps a confirmed server message id back to the outbox localId it started
  // as, so the list updates that bubble in place instead of unmounting it.
  const [rowKeys, setRowKeys] = useState<Record<string, string>>({});
  /** Frozen at open so the "N unread messages" chip does not jump around. */
  const [unreadMarker, setUnreadMarker] = useState<{ firstId: string; count: number } | null>(null);
  const [newBelow, setNewBelow] = useState(0);
  const [mentionIds, setMentionIds] = useState<string[]>(() => initialSnap?.mentionIds ?? []);

  // ── Initial load ───────────────────────────────────────────────────────────
  // Only touches state after the network round-trip, so it is safe to kick off
  // from an effect. A newer load (thread changed) wins over an older one.
  const loadSeq = useRef(0);
  const load = useCallback((around?: string) => {
    const seq = ++loadSeq.current;
    api.thread(threadId, around).then(
      (res) => {
        if (seq !== loadSeq.current) return;
        metaRef.current = res.meta;
        messagesRef.current = res.page.messages;
        setMeta(res.meta);
        setPeerReads(res.meta.peerReads ?? {});
        setPeerDeliveries(res.meta.peerDeliveries ?? res.meta.peerReads ?? {});
        setMessages(res.page.messages);
        setHasMore(res.page.hasMore);
        const stay = Boolean(around && res.page.hasMoreNewer);
        anchoredRef.current = stay;
        setAnchored(stay);
        const firstId = firstUnreadMessageId(res.page.messages, memberId, res.page.lastReadAt);
        setUnreadMarker(firstId && res.page.unreadCount > 0 ? { firstId, count: res.page.unreadCount } : null);
        setMentionIds(res.page.mentionIds ?? []);
        setError(null);
        setLoading(false);
        if (!around) {
          saveThreadSnapshot(threadId, {
            meta: res.meta,
            messages: res.page.messages,
            hasMore: res.page.hasMore,
            syncCursor: threadSyncCursor(res.page.messages),
            mentionIds: res.page.mentionIds ?? [],
          });
        }
      },
      (e: unknown) => {
        if (seq !== loadSeq.current) return;
        setError(e instanceof Error ? e.message : "Couldn't open this chat");
        setLoading(false);
      },
    );
  }, [threadId, memberId]);

  /** "Try again" from the error state. */
  const reload = useCallback(() => {
    setLoading(true);
    setError(null);
    load(focusMessageId);
  }, [load, focusMessageId]);

  /** Leave a search result and open the newest page of this chat. */
  const jumpToLatest = useCallback(() => {
    anchoredRef.current = false;
    setAnchored(false);
    setLoading(true);
    setError(null);
    load();
  }, [load]);

  /** Open the page of this chat that contains a search hit. */
  const openAround = useCallback((messageId: string) => {
    load(messageId);
  }, [load]);

  // Marks this chat as "on screen" locally (inbox unread logic, foreground
  // banner policy) and on the server (push suppression for this phone).
  useActiveThreadHeartbeat(threadId);

  // ── Older pages ────────────────────────────────────────────────────────────
  const loadOlder = useCallback(async () => {
    if (loadingOlder || !hasMore) return;
    const oldest = messagesRef.current[0];
    if (!oldest) return;
    setLoadingOlder(true);
    try {
      const page = await api.olderMessages(threadId, oldest.id);
      setMessages((prev) => mergeThreadMessages(prev, page.messages));
      setHasMore(page.hasMore);
      upsertThreadMessages(threadId, page.messages);
      if (metaRef.current) {
        updateThreadMeta(threadId, metaRef.current, { hasMore: page.hasMore });
      }
    } catch {
      // Keep hasMore so a later scroll retries.
    } finally {
      setLoadingOlder(false);
    }
  }, [threadId, hasMore, loadingOlder]);

  // ── Catch-up after a gap ───────────────────────────────────────────────────
  const refreshingRef = useRef(false);
  const pendingRefreshRef = useRef(false);
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (retryTimerRef.current) {
        clearTimeout(retryTimerRef.current);
        retryTimerRef.current = null;
      }
    };
  }, []);
  const applyPeerMeta = useCallback((nextMeta: ThreadMeta) => {
    setPeerReads(nextMeta.peerReads ?? {});
    setPeerDeliveries(nextMeta.peerDeliveries ?? nextMeta.peerReads ?? {});
  }, []);
  const refreshLatest = useCallback(async (opts?: { retryOnFail?: boolean }) => {
    if (refreshingRef.current) {
      // Another pass is queued; it runs when the current one finishes.
      pendingRefreshRef.current = true;
      return;
    }
    refreshingRef.current = true;
    try {
      do {
        pendingRefreshRef.current = false;
        try {
          const since = threadSyncCursor(messagesRef.current);
          let replace = since === null;
          if (since !== null) {
            const changes = await api.threadChanges(threadId, since);
            if (!mountedRef.current) return;
            if (!changes.truncated) {
              setMessages((prev) => {
                const next = applyThreadChanges(prev, changes);
                messagesRef.current = next;
                return next;
              });
              upsertThreadMessages(threadId, changes.messages, changes.serverTime);
              deleteThreadMessages(threadId, changes.deletedIds);
              if (changes.peerReads) setPeerReads(changes.peerReads);
              if (changes.peerDeliveries || changes.peerReads) {
                setPeerDeliveries(changes.peerDeliveries ?? changes.peerReads ?? {});
              }
              if (metaRef.current && (changes.peerReads || changes.peerDeliveries)) {
                const updatedMeta: ThreadMeta = {
                  ...metaRef.current,
                  ...(changes.peerReads ? { peerReads: changes.peerReads } : {}),
                  ...(changes.peerDeliveries ? { peerDeliveries: changes.peerDeliveries } : {}),
                };
                metaRef.current = updatedMeta;
                setMeta(updatedMeta);
                updateThreadMeta(threadId, updatedMeta, { syncCursor: changes.serverTime });
              }
            }
            replace = changes.truncated;
          }
          // Only reload the full thread when we had no cursor or the delta was
          // truncated; otherwise `/changes` already updated messages + receipts.
          if (replace) {
            const res = await api.thread(threadId);
            if (!mountedRef.current) return;
            const nextMsgs = replaceThreadMessages(res.page.messages);
            metaRef.current = res.meta;
            messagesRef.current = nextMsgs;
            setMeta(res.meta);
            applyPeerMeta(res.meta);
            setMessages(nextMsgs);
            setHasMore(res.page.hasMore);
            saveThreadSnapshot(threadId, {
              meta: res.meta,
              messages: nextMsgs,
              hasMore: res.page.hasMore,
              syncCursor: threadSyncCursor(nextMsgs),
              mentionIds: res.page.mentionIds ?? [],
            });
          }
        } catch {
          // On push-tap wake from background, the OS network stack can take a
          // moment to resume. Retry once shortly so the tapped message lands.
          if (opts?.retryOnFail && mountedRef.current && !retryTimerRef.current) {
            retryTimerRef.current = setTimeout(() => {
              retryTimerRef.current = null;
              if (mountedRef.current) void refreshLatest({ retryOnFail: false });
            }, 700);
          }
        }
      } while (pendingRefreshRef.current);
    } finally {
      refreshingRef.current = false;
    }
  }, [threadId, applyPeerMeta]);

  useEffect(() => {
    if (!focusMessageId && metaRef.current) {
      // Already painted from SQLite on frame 1 — catch up via `/changes`.
      void refreshLatest({ retryOnFail: true });
      return;
    }
    load(focusMessageId);
  }, [load, focusMessageId, refreshLatest]);

  useEffect(() => {
    return subscribeThreadRefresh(threadId, () => {
      void refreshLatest({ retryOnFail: true });
    });
  }, [threadId, refreshLatest]);

  // ── Read state ─────────────────────────────────────────────────────────────
  const clearLocalInboxUnread = useCallback(() => {
    noteLocalRead(threadId);
    patchInboxCache(queryClient, (prev) =>
      prev.map((t) =>
        t.id === threadId && (t.unread > 0 || t.markedUnread || t.mentionUnread)
          ? { ...t, unread: 0, markedUnread: false, mentionUnread: false }
          : t,
      ),
    );
  }, [threadId, queryClient]);

  const markRead = useCallback(() => {
    if (AppState.currentState !== "active") return;
    clearLocalInboxUnread();
    void api.markRead(threadId).catch(() => {});
  }, [threadId, clearLocalInboxUnread]);

  const markReadTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const requestMarkRead = useCallback(() => {
    if (markReadTimer.current) return;
    markReadTimer.current = setTimeout(() => {
      markReadTimer.current = null;
      markRead();
    }, 800);
  }, [markRead]);

  // Clear any inbox badge right away even when opened via push tap or search.
  useEffect(() => {
    clearLocalInboxUnread();
  }, [clearLocalInboxUnread]);

  useEffect(() => {
    if (!loading && !error) markRead();
  }, [loading, error, markRead]);

  useEffect(() => {
    const sub = AppState.addEventListener("change", (state) => {
      if (state !== "active") return;
      markRead();
      void refreshLatest({ retryOnFail: true });
    });
    return () => {
      sub.remove();
      // Flush any debounced read before leaving the thread so unread badges do
      // not linger if the user swipes back within 800ms of a new arrival.
      if (markReadTimer.current) {
        clearTimeout(markReadTimer.current);
        markReadTimer.current = null;
        markRead();
      }
    };
  }, [markRead, refreshLatest]);

  const bumpInboxPreview = useCallback(
    (preview: string, author = "You", atIso?: string) => {
      noteLocalRead(threadId);
      patchInboxCache(queryClient, (prev) => {
        const nextAt = atIso ?? new Date().toISOString();
        return sortThreads(
          prev.map((t) => {
            if (t.id !== threadId) return t;
            const prevMs = t.lastAt ? new Date(t.lastAt).getTime() : 0;
            const nextMs = new Date(nextAt).getTime();
            const lastAt = Number.isFinite(nextMs) && nextMs >= prevMs ? nextAt : t.lastAt || nextAt;
            return {
              ...t,
              lastMessage: preview,
              lastAuthor: author,
              lastAt,
              unread: 0,
              markedUnread: false,
              mentionUnread: false,
            };
          }),
        );
      });
    },
    [queryClient, threadId],
  );

  // Replace an in-flight outbox bubble with the server's message in one batch,
  // keeping its FlatList key so the loader icon turns into a checkmark in place.
  const settleOutbox = useCallback(
    (m: Message, localId: string) => {
      if (!messagesRef.current.some((x) => x.id === m.id)) {
        messagesRef.current = [...messagesRef.current, m];
      }
      setRowKeys((prev) => (prev[m.id] === localId ? prev : { ...prev, [m.id]: localId }));
      setMessages((prev) => (prev.some((x) => x.id === m.id) ? prev : [...prev, m]));
      upsertThreadMessages(threadId, [m], m.updatedAt ?? m.createdAt);
      updateOutbox((prev) =>
        prev.some((o) => o.localId === localId) ? prev.filter((o) => o.localId !== localId) : prev,
      );
      const first = m.attachments[0];
      const preview =
        m.body.trim() ||
        (first
          ? first.durationMs != null
            ? first.durationMs > 0
              ? `🎤 Voice message (${formatVoiceClock(first.durationMs)})`
              : "🎤 Voice message"
            : first.isImage
              ? "📷 Photo"
              : `📎 ${first.name}`
          : "");
      if (preview) bumpInboxPreview(preview, "You", m.createdAt);
    },
    [threadId, updateOutbox, bumpInboxPreview],
  );

  // ── Live events ────────────────────────────────────────────────────────────
  useChannel(
    meta?.channel ?? null,
    (data) => {
      const ev = data as ThreadEvent | null;
      if (!ev || typeof ev !== "object") return;
      switch (ev.type) {
        case "message.new": {
          const m = fromSent(ev.message);
          if (anchoredRef.current) {
            if (m.authorId !== memberId) setNewBelow((n) => n + 1);
            break;
          }
          if (messagesRef.current.some((x) => x.id === m.id)) break;
          if (m.authorId !== memberId) {
            requestMarkRead();
            setNewBelow((n) => n + 1);
          } else {
            // Realtime often beats the HTTP send response; settle the outbox
            // bubble here so the thread never shows both at once.
            const match = findMatchingOutbox(outboxRef.current, m);
            if (match) {
              settleOutbox(m, match.localId);
              break;
            }
          }
          messagesRef.current = [...messagesRef.current, m];
          setMessages((prev) => (prev.some((x) => x.id === m.id) ? prev : [...prev, m]));
          upsertThreadMessages(threadId, [m], m.updatedAt ?? m.createdAt);
          break;
        }
        case "message.updated":
          setMessages((prev) =>
            prev.map((x) => {
              if (x.id !== ev.messageId) return x;
              const next = { ...x, body: ev.body, updatedAt: ev.updatedAt, edited: ev.edited };
              upsertThreadMessages(threadId, [next], ev.updatedAt);
              return next;
            }),
          );
          break;
        case "message.deleted":
          setMessages((prev) => prev.filter((x) => x.id !== ev.messageId));
          deleteThreadMessages(threadId, [ev.messageId]);
          break;
        case "reaction.updated":
          setMessages((prev) =>
            prev.map((x) => {
              if (x.id !== ev.messageId) return x;
              const next = { ...x, reactions: ev.reactions ?? [] };
              upsertThreadMessages(threadId, [next]);
              return next;
            }),
          );
          break;
        case "thread.read":
          if (ev.memberId && ev.memberId !== memberId && ev.lastReadAt) {
            setPeerReads((prev) => applyPeerRead(prev, ev.memberId, ev.lastReadAt));
            setPeerDeliveries((prev) => applyPeerDelivery(prev, ev.memberId, ev.lastReadAt));
          }
          break;
        case "thread.delivered":
          if (ev.memberId && ev.memberId !== memberId && ev.lastDeliveredAt) {
            setPeerDeliveries((prev) => applyPeerDelivery(prev, ev.memberId, ev.lastDeliveredAt));
          }
          break;
        default:
          break;
      }
    },
    ({ recovered }) => {
      if (!recovered) void refreshLatest();
    },
  );

  const sendTyping = useCallback(() => api.typing(threadId), [threadId]);
  const { typing, notifyTyping } = useTyping(meta?.channel ?? null, sendTyping);

  // ── Sending ────────────────────────────────────────────────────────────────
  const deliver = useCallback(
    async (item: OutboxItem) => {
      try {
        let attachments = item.uploadedAttachments;
        if (!attachments && item.files.length > 0) {
          const perFile = new Array<number>(item.files.length).fill(0);
          const emitProgress = () => {
            const sum = perFile.reduce((a, b) => a + b, 0);
            setUploadProgress(item.localId, sum / item.files.length);
          };
          emitProgress();
          attachments = await Promise.all(
            item.files.map(async (f, idx) => {
              const up = await uploadFile(
                { uri: f.uri, name: f.name, mimeType: f.mimeType, size: f.size },
                (ratio) => {
                  perFile[idx] = ratio;
                  emitProgress();
                },
              );
              return {
                filename: up.filename,
                url: up.url,
                fileSize: up.fileSize,
                mimeType: up.mimeType,
                ...(f.durationMs != null ? { durationMs: f.durationMs, waveform: f.waveform ?? null } : {}),
              };
            }),
          );
          if (attachments.length > 0) {
            const uploaded = attachments;
            updateOutbox((prev) =>
              prev.map((o) => (o.localId === item.localId ? { ...o, uploadedAttachments: uploaded } : o)),
            );
          }
        }
        const res = await api.send(threadId, {
          body: item.rawBody,
          clientMessageId: item.localId,
          replyToId: item.replyToId,
          attachments: attachments ?? [],
        });
        const m = fromSent(res.message);
        settleOutbox(m, item.localId);
        if (anchoredRef.current) {
          anchoredRef.current = false;
          setAnchored(false);
          load();
        }
      } catch (e) {
        const msg = e instanceof ApiError ? e.message : "Couldn't send";
        updateOutbox((prev) =>
          prev.map((o) => (o.localId === item.localId ? { ...o, status: "failed", error: msg } : o)),
        );
      } finally {
        setUploadProgress(item.localId, null);
      }
    },
    [threadId, load, settleOutbox, updateOutbox],
  );

  const send = useCallback(
    (input: { text: string; mentions: Mentionable[]; replyToId: string | null; files: LocalFile[] }) => {
      const text = input.text.trim();
      if (!text && input.files.length === 0) return;
      const item: OutboxItem = {
        localId: newLocalId(),
        body: text,
        rawBody: encodeMentions(text, input.mentions),
        replyToId: input.replyToId,
        files: input.files,
        createdAt: new Date().toISOString(),
        status: "sending",
      };
      updateOutbox((prev) => [...prev, item]);
      const first = input.files[0];
      bumpInboxPreview(
        text ||
          (first
            ? first.durationMs != null
              ? first.durationMs > 0
                ? `🎤 Voice message (${formatVoiceClock(first.durationMs)})`
                : "🎤 Voice message"
              : first.isImage
                ? "📷 Photo"
                : `📎 ${first.name}`
            : ""),
      );
      void deliver(item);
    },
    [deliver, bumpInboxPreview, updateOutbox],
  );

  const retry = useCallback(
    (localId: string) => {
      const item = outboxRef.current.find((o) => o.localId === localId);
      if (!item) return;
      const next = { ...item, status: "sending" as const, error: undefined };
      updateOutbox((prev) => prev.map((o) => (o.localId === localId ? next : o)));
      const first = item.files[0];
      bumpInboxPreview(
        item.body || (first ? (first.durationMs != null ? "🎤 Voice message" : `📎 ${first.name}`) : ""),
      );
      void deliver(next);
    },
    [deliver, bumpInboxPreview, updateOutbox],
  );

  const discard = useCallback(
    (localId: string) => {
      updateOutbox((prev) => prev.filter((o) => o.localId !== localId));
    },
    [updateOutbox],
  );

  // ── Edits, deletes, reactions, stars (optimistic) ──────────────────────────
  const edit = useCallback(async (messageId: string, body: string) => {
    const trimmed = body.trim();
    if (!trimmed) return;
    const before = messagesRef.current.find((m) => m.id === messageId);
    setMessages((prev) => prev.map((m) => (m.id === messageId ? { ...m, body: trimmed, edited: true } : m)));
    try {
      const res = await api.editMessage(messageId, trimmed);
      setMessages((prev) =>
        prev.map((m) => {
          if (m.id !== messageId) return m;
          const next = { ...m, body: res.body, updatedAt: res.updatedAt, edited: true };
          upsertThreadMessages(threadId, [next], res.updatedAt);
          return next;
        }),
      );
    } catch (e) {
      if (before) setMessages((prev) => prev.map((m) => (m.id === messageId ? before : m)));
      throw e;
    }
  }, [threadId]);

  const remove = useCallback(async (messageId: string, scope: "me" | "everyone") => {
    const removed = messagesRef.current.find((m) => m.id === messageId);
    setMessages((prev) => prev.filter((m) => m.id !== messageId));
    try {
      await api.deleteMessage(messageId, scope);
      deleteThreadMessages(threadId, [messageId]);
    } catch (e) {
      if (removed) setMessages((prev) => reinsertMessage(prev, removed));
      throw e;
    }
  }, [threadId]);

  const react = useCallback(
    async (messageId: string, emoji: string) => {
      const current = messagesRef.current.find((m) => m.id === messageId);
      const removing = current?.reactions.some(
        (r) => r.emoji === emoji && r.memberIds.includes(memberId),
      );
      if (current && !removing) {
        bumpInboxPreview(
          reactionPreviewLine({
            oneToOne: meta?.kind === "direct",
            actorIsViewer: true,
            actorName: "",
            emoji,
            excerpt: reactionExcerpt(current.body),
          }),
          "",
        );
      }
      const toggle = (list: ReactionSummary[]): ReactionSummary[] => {
        const mineOnThis = list.some((r) => r.emoji === emoji && r.memberIds.includes(memberId));
        const cleared = list
          .map((r) => ({ ...r, memberIds: r.memberIds.filter((id) => id !== memberId) }))
          .filter((r) => r.memberIds.length > 0);
        if (mineOnThis) return cleared;
        const idx = cleared.findIndex((r) => r.emoji === emoji);
        if (idx === -1) return [...cleared, { emoji, memberIds: [memberId] }];
        const next = [...cleared];
        next[idx] = { ...next[idx], memberIds: [...next[idx].memberIds, memberId] };
        return next;
      };
      setMessages((prev) => prev.map((m) => (m.id === messageId ? { ...m, reactions: toggle(m.reactions) } : m)));
      try {
        const res = await api.react(messageId, emoji);
        setMessages((prev) =>
          prev.map((m) => {
            if (m.id !== messageId) return m;
            const next = { ...m, reactions: res.reactions };
            upsertThreadMessages(threadId, [next]);
            return next;
          }),
        );
      } catch {
        setMessages((prev) => prev.map((m) => (m.id === messageId ? { ...m, reactions: toggle(m.reactions) } : m)));
      }
    },
    [threadId, memberId, bumpInboxPreview, meta],
  );

  const toggleImportant = useCallback(
    async (messageId: string) => {
      setMessages((prev) => prev.map((m) => (m.id === messageId ? { ...m, important: !m.important } : m)));
      try {
        const res = await api.toggleImportant(messageId);
        setMessages((prev) =>
          prev.map((m) => {
            if (m.id !== messageId) return m;
            const next = { ...m, important: res.important };
            upsertThreadMessages(threadId, [next]);
            return next;
          }),
        );
        void queryClient.invalidateQueries({ queryKey: ["important"] });
      } catch {
        setMessages((prev) => prev.map((m) => (m.id === messageId ? { ...m, important: !m.important } : m)));
      }
    },
    [threadId, queryClient],
  );

  const byId = useMemo(() => {
    const map = new Map<string, Message>();
    for (const m of messages) map.set(m.id, m);
    return map;
  }, [messages]);

  return {
    meta,
    messages,
    mentionIds,
    byId,
    outbox,
    rowKeys,
    hasMore,
    anchored,
    loading,
    loadingOlder,
    error,
    peerReads,
    peerDeliveries,
    unreadMarker,
    newBelow,
    clearNewBelow: () => setNewBelow(0),
    typing,
    notifyTyping,
    memberId,
    reload,
    jumpToLatest,
    openAround,
    loadOlder,
    send,
    retry,
    discard,
    edit,
    remove,
    react,
    toggleImportant,
    markRead,
  };
}

export type ThreadState = ReturnType<typeof useThread>;

/** Local preview of a file in a pending bubble, shaped like a server attachment. */
export function localAttachment(f: LocalFile, i: number): Attachment {
  return {
    id: `local-${i}-${f.uri}`,
    name: f.name,
    url: f.uri,
    contentType: f.mimeType,
    sizeBytes: f.size,
    isImage: f.isImage,
    durationMs: f.durationMs ?? null,
    waveform: f.waveform ?? null,
  };
}
