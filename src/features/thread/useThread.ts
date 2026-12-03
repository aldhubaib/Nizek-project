import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AppState } from "react-native";
import * as Crypto from "expo-crypto";
import { useQueryClient } from "@tanstack/react-query";
import { api, ApiError, uploadFile } from "@/lib/api";
import { loadThreadOutbox, saveThreadOutbox } from "./outbox-store";
import type {
  Attachment,
  AttachmentInput,
  InboxThread,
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
import { INBOX_QUERY_KEY, sortThreads } from "@/features/inbox/useInbox";
import { reactionExcerpt, reactionPreviewLine } from "@/lib/reaction-preview";
import { useActiveThreadHeartbeat } from "@/features/push/useActiveThreadHeartbeat";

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

  const [meta, setMeta] = useState<ThreadMeta | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  // Latest messages for callbacks that must not re-subscribe on every change.
  const messagesRef = useRef<Message[]>([]);
  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);
  const [hasMore, setHasMore] = useState(false);
  const anchoredRef = useRef(false);
  const [anchored, setAnchored] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [peerReads, setPeerReads] = useState<PeerReads>({});
  const [peerDeliveries, setPeerDeliveries] = useState<PeerReads>({});
  const [outbox, setOutbox] = useState<OutboxItem[]>([]);
  const outboxRef = useRef<OutboxItem[]>([]);
  const updateOutbox = useCallback(
    (updater: (prev: OutboxItem[]) => OutboxItem[]) => {
      const next = updater(outboxRef.current);
      outboxRef.current = next;
      setOutbox(next);
      saveThreadOutbox(threadId, next);
    },
    [threadId],
  );
  useEffect(() => {
    let cancelled = false;
    void loadThreadOutbox(threadId).then((saved) => {
      if (cancelled || saved.length === 0) return;
      const merged = [
        ...saved.filter((s) => !outboxRef.current.some((o) => o.localId === s.localId)),
        ...outboxRef.current,
      ];
      outboxRef.current = merged;
      setOutbox(merged);
    });
    return () => {
      cancelled = true;
    };
  }, [threadId]);
  // Maps a confirmed server message id back to the outbox localId it started
  // as, so the list updates that bubble in place instead of unmounting it.
  const [rowKeys, setRowKeys] = useState<Record<string, string>>({});
  /** Frozen at open so the "N unread messages" chip does not jump around. */
  const [unreadMarker, setUnreadMarker] = useState<{ firstId: string; count: number } | null>(null);
  const [newBelow, setNewBelow] = useState(0);
  const [mentionIds, setMentionIds] = useState<string[]>([]);

  // ── Initial load ───────────────────────────────────────────────────────────
  // Only touches state after the network round-trip, so it is safe to kick off
  // from an effect. A newer load (thread changed) wins over an older one.
  const loadSeq = useRef(0);
  const load = useCallback((around?: string) => {
    const seq = ++loadSeq.current;
    api.thread(threadId, around).then(
      (res) => {
        if (seq !== loadSeq.current) return;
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
      },
      (e: unknown) => {
        if (seq !== loadSeq.current) return;
        setError(e instanceof Error ? e.message : "Couldn't open this chat");
        setLoading(false);
      },
    );
  }, [threadId, memberId]);

  useEffect(() => {
    load(focusMessageId);
  }, [load, focusMessageId]);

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
    } catch {
      // Keep hasMore so a later scroll retries.
    } finally {
      setLoadingOlder(false);
    }
  }, [threadId, hasMore, loadingOlder]);

  // ── Catch-up after a gap ───────────────────────────────────────────────────
  const refreshingRef = useRef(false);
  const pendingRefreshRef = useRef(false);
  const applyPeerMeta = useCallback((meta: ThreadMeta) => {
    setPeerReads(meta.peerReads ?? {});
    setPeerDeliveries(meta.peerDeliveries ?? meta.peerReads ?? {});
  }, []);
  const refreshLatest = useCallback(async () => {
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
            if (!changes.truncated) {
              setMessages((prev) => applyThreadChanges(prev, changes));
            }
            replace = changes.truncated;
          }
          // Truncated/empty → replace the window. Always refresh peer receipts
          // from thread meta so ticks stay fresh after a background gap.
          const res = await api.thread(threadId);
          setMeta(res.meta);
          applyPeerMeta(res.meta);
          if (replace) {
            setMessages(replaceThreadMessages(res.page.messages));
            setHasMore(res.page.hasMore);
          }
        } catch {
          // Best effort — the next event or foreground resumes it.
        }
      } while (pendingRefreshRef.current);
    } finally {
      refreshingRef.current = false;
    }
  }, [threadId, applyPeerMeta]);

  // ── Read state ─────────────────────────────────────────────────────────────
  const markRead = useCallback(() => {
    if (AppState.currentState !== "active") return;
    queryClient.setQueryData<InboxThread[]>(INBOX_QUERY_KEY, (prev) =>
      prev
        ? prev.map((t) =>
            t.id === threadId && (t.unread > 0 || t.mentionUnread)
              ? { ...t, unread: 0, mentionUnread: false }
              : t,
          )
        : prev,
    );
    void api.markRead(threadId).catch(() => {});
  }, [threadId, queryClient]);

  const markReadTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const requestMarkRead = useCallback(() => {
    if (markReadTimer.current) return;
    markReadTimer.current = setTimeout(() => {
      markReadTimer.current = null;
      markRead();
    }, 800);
  }, [markRead]);

  useEffect(() => {
    if (!loading && !error) markRead();
  }, [loading, error, markRead]);

  useEffect(() => {
    let hiddenAt: number | null = null;
    const sub = AppState.addEventListener("change", (state) => {
      if (state !== "active") {
        hiddenAt = hiddenAt ?? Date.now();
        return;
      }
      markRead();
      if (hiddenAt && Date.now() - hiddenAt > 10_000) void refreshLatest();
      hiddenAt = null;
    });
    return () => {
      sub.remove();
      if (markReadTimer.current) clearTimeout(markReadTimer.current);
    };
  }, [markRead, refreshLatest]);

  // Replace an in-flight outbox bubble with the server's message in one batch,
  // keeping its FlatList key so the loader icon turns into a checkmark in place.
  const settleOutbox = useCallback(
    (m: Message, localId: string) => {
      if (!messagesRef.current.some((x) => x.id === m.id)) {
        messagesRef.current = [...messagesRef.current, m];
      }
      setRowKeys((prev) => (prev[m.id] === localId ? prev : { ...prev, [m.id]: localId }));
      setMessages((prev) => (prev.some((x) => x.id === m.id) ? prev : [...prev, m]));
      updateOutbox((prev) =>
        prev.some((o) => o.localId === localId) ? prev.filter((o) => o.localId !== localId) : prev,
      );
    },
    [updateOutbox],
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
          break;
        }
        case "message.updated":
          setMessages((prev) =>
            prev.map((x) =>
              x.id === ev.messageId ? { ...x, body: ev.body, updatedAt: ev.updatedAt, edited: ev.edited } : x,
            ),
          );
          break;
        case "message.deleted":
          setMessages((prev) => prev.filter((x) => x.id !== ev.messageId));
          break;
        case "reaction.updated":
          setMessages((prev) =>
            prev.map((x) => (x.id === ev.messageId ? { ...x, reactions: ev.reactions ?? [] } : x)),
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
    () => void refreshLatest(),
  );

  const sendTyping = useCallback(() => api.typing(threadId), [threadId]);
  const { typing, notifyTyping } = useTyping(meta?.channel ?? null, sendTyping);

  // ── Sending ────────────────────────────────────────────────────────────────
  const bumpInboxPreview = useCallback(
    (preview: string, author = "You") => {
      queryClient.setQueryData<InboxThread[]>(INBOX_QUERY_KEY, (prev) => {
        if (!prev) return prev;
        const now = new Date().toISOString();
        return sortThreads(
          prev.map((t) =>
            t.id === threadId
              ? { ...t, lastMessage: preview, lastAuthor: author, lastAt: now }
              : t,
          ),
        );
      });
    },
    [queryClient, threadId],
  );

  const deliver = useCallback(
    async (item: OutboxItem) => {
      try {
        let attachments = item.uploadedAttachments;
        if (!attachments) {
          attachments = [];
          for (const f of item.files) {
            const up = await uploadFile({ uri: f.uri, name: f.name, mimeType: f.mimeType });
            attachments.push({
              filename: up.filename,
              url: up.url,
              fileSize: up.fileSize,
              mimeType: up.mimeType,
              ...(f.durationMs != null ? { durationMs: f.durationMs, waveform: f.waveform ?? null } : {}),
            });
          }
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
          attachments,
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
        text || (first ? (first.durationMs != null ? "🎤 Voice message" : `📎 ${first.name}`) : ""),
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
      void deliver(next);
    },
    [deliver, updateOutbox],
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
        prev.map((m) => (m.id === messageId ? { ...m, body: res.body, updatedAt: res.updatedAt, edited: true } : m)),
      );
    } catch (e) {
      if (before) setMessages((prev) => prev.map((m) => (m.id === messageId ? before : m)));
      throw e;
    }
  }, []);

  const remove = useCallback(async (messageId: string, scope: "me" | "everyone") => {
    const removed = messagesRef.current.find((m) => m.id === messageId);
    setMessages((prev) => prev.filter((m) => m.id !== messageId));
    try {
      await api.deleteMessage(messageId, scope);
    } catch (e) {
      if (removed) setMessages((prev) => reinsertMessage(prev, removed));
      throw e;
    }
  }, []);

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
        setMessages((prev) => prev.map((m) => (m.id === messageId ? { ...m, reactions: res.reactions } : m)));
      } catch {
        setMessages((prev) => prev.map((m) => (m.id === messageId ? { ...m, reactions: toggle(m.reactions) } : m)));
      }
    },
    [memberId, bumpInboxPreview, meta],
  );

  const toggleImportant = useCallback(
    async (messageId: string) => {
      setMessages((prev) => prev.map((m) => (m.id === messageId ? { ...m, important: !m.important } : m)));
      try {
        const res = await api.toggleImportant(messageId);
        setMessages((prev) => prev.map((m) => (m.id === messageId ? { ...m, important: res.important } : m)));
        void queryClient.invalidateQueries({ queryKey: ["important"] });
      } catch {
        setMessages((prev) => prev.map((m) => (m.id === messageId ? { ...m, important: !m.important } : m)));
      }
    },
    [queryClient],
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
