import * as SQLite from "expo-sqlite";
import type { InboxThread, Me, Message, ThreadMeta } from "./types";
import type { OutboxItem } from "@/features/thread/useThread";

const DB_NAME = "nizek-chat-v1.db";
const MAX_CACHED_MESSAGES_PER_THREAD = 200;

export type ThreadSnapshot = {
  meta: ThreadMeta;
  messages: Message[];
  hasMore: boolean;
  syncCursor: string | null;
  mentionIds: string[];
};

let dbInstance: SQLite.SQLiteDatabase | null = null;
let dbFailed = false;
/** First boot in this process marks any leftover "sending" outbox rows as failed. */
let outboxRecoveredForProcess = false;

function getDb(): SQLite.SQLiteDatabase | null {
  if (dbFailed) return null;
  if (dbInstance) return dbInstance;
  try {
    const db = SQLite.openDatabaseSync(DB_NAME);
    db.execSync(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS app_state (
        key TEXT PRIMARY KEY NOT NULL,
        value TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS inbox_threads (
        id TEXT PRIMARY KEY NOT NULL,
        last_at TEXT NOT NULL,
        data TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS thread_meta (
        thread_id TEXT PRIMARY KEY NOT NULL,
        meta TEXT NOT NULL,
        has_more INTEGER NOT NULL DEFAULT 0,
        sync_cursor TEXT,
        mention_ids TEXT,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS messages (
        id TEXT PRIMARY KEY NOT NULL,
        thread_id TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        data TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_messages_thread_time
        ON messages(thread_id, created_at ASC, id ASC);
      CREATE TABLE IF NOT EXISTS outbox (
        local_id TEXT PRIMARY KEY NOT NULL,
        thread_id TEXT NOT NULL,
        created_at TEXT NOT NULL,
        data TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_outbox_thread
        ON outbox(thread_id, created_at ASC);
    `);
    dbInstance = db;
    return db;
  } catch (err) {
    dbFailed = true;
    console.warn("[local-store] SQLite unavailable:", err instanceof Error ? err.message : err);
    return null;
  }
}

function safeJsonParse<T>(raw: string | null | undefined): T | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

// ─── App state (cached Me + sync cursor) ────────────────────────────────────

export function loadCachedMe(): Me | null {
  const db = getDb();
  if (!db) return null;
  try {
    const row = db.getFirstSync<{ value: string }>(
      "SELECT value FROM app_state WHERE key = 'me'",
    );
    return safeJsonParse<Me>(row?.value);
  } catch {
    return null;
  }
}

export function saveCachedMe(me: Me): void {
  const db = getDb();
  if (!db) return;
  try {
    db.runSync(
      "INSERT OR REPLACE INTO app_state (key, value) VALUES ('me', ?)",
      JSON.stringify(me),
    );
  } catch {}
}

export function loadInboxSyncCursor(): string | null {
  const db = getDb();
  if (!db) return null;
  try {
    const row = db.getFirstSync<{ value: string }>(
      "SELECT value FROM app_state WHERE key = 'inbox_sync_cursor'",
    );
    return row?.value ?? null;
  } catch {
    return null;
  }
}

export function saveInboxSyncCursor(cursor: string): void {
  const db = getDb();
  if (!db) return;
  try {
    db.runSync(
      "INSERT OR REPLACE INTO app_state (key, value) VALUES ('inbox_sync_cursor', ?)",
      cursor,
    );
  } catch {}
}

// ─── Inbox projection ───────────────────────────────────────────────────────

export function loadInboxThreads(): InboxThread[] {
  const db = getDb();
  if (!db) return [];
  try {
    const rows = db.getAllSync<{ data: string }>(
      "SELECT data FROM inbox_threads ORDER BY last_at DESC",
    );
    const out: InboxThread[] = [];
    for (const r of rows) {
      const parsed = safeJsonParse<InboxThread>(r.data);
      if (parsed && typeof parsed.id === "string") out.push(parsed);
    }
    return out;
  } catch {
    return [];
  }
}

export function saveInboxThreads(threads: InboxThread[]): void {
  const db = getDb();
  if (!db) return;
  try {
    db.withTransactionSync(() => {
      db.runSync("DELETE FROM inbox_threads");
      for (const t of threads) {
        db.runSync(
          "INSERT OR REPLACE INTO inbox_threads (id, last_at, data) VALUES (?, ?, ?)",
          t.id,
          t.lastAt ?? "",
          JSON.stringify(t),
        );
      }
    });
  } catch {}
}

export function upsertInboxThread(thread: InboxThread): void {
  const db = getDb();
  if (!db) return;
  try {
    db.runSync(
      "INSERT OR REPLACE INTO inbox_threads (id, last_at, data) VALUES (?, ?, ?)",
      thread.id,
      thread.lastAt ?? "",
      JSON.stringify(thread),
    );
  } catch {}
}

// ─── Thread snapshots & messages ────────────────────────────────────────────

export function loadThreadSnapshot(threadId: string): ThreadSnapshot | null {
  const db = getDb();
  if (!db) return null;
  try {
    const metaRow = db.getFirstSync<{
      meta: string;
      has_more: number;
      sync_cursor: string | null;
      mention_ids: string | null;
    }>(
      "SELECT meta, has_more, sync_cursor, mention_ids FROM thread_meta WHERE thread_id = ?",
      threadId,
    );
    const meta = safeJsonParse<ThreadMeta>(metaRow?.meta);
    if (!meta) return null;

    const msgRows = db.getAllSync<{ data: string }>(
      "SELECT data FROM messages WHERE thread_id = ? ORDER BY created_at ASC, id ASC",
      threadId,
    );
    const messages: Message[] = [];
    for (const r of msgRows) {
      const m = safeJsonParse<Message>(r.data);
      if (m && typeof m.id === "string") messages.push(m);
    }
    const mentionIds = safeJsonParse<string[]>(metaRow?.mention_ids) ?? [];
    return {
      meta,
      messages,
      hasMore: Boolean(metaRow?.has_more),
      syncCursor: metaRow?.sync_cursor ?? null,
      mentionIds,
    };
  } catch {
    return null;
  }
}

export function saveThreadSnapshot(
  threadId: string,
  snapshot: {
    meta: ThreadMeta;
    messages: Message[];
    hasMore: boolean;
    syncCursor?: string | null;
    mentionIds?: string[];
  },
): void {
  const db = getDb();
  if (!db) return;
  const trimmed =
    snapshot.messages.length > MAX_CACHED_MESSAGES_PER_THREAD
      ? snapshot.messages.slice(-MAX_CACHED_MESSAGES_PER_THREAD)
      : snapshot.messages;
  try {
    db.withTransactionSync(() => {
      db.runSync(
        `INSERT OR REPLACE INTO thread_meta
         (thread_id, meta, has_more, sync_cursor, mention_ids, updated_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
        threadId,
        JSON.stringify(snapshot.meta),
        snapshot.hasMore ? 1 : 0,
        snapshot.syncCursor ?? null,
        JSON.stringify(snapshot.mentionIds ?? []),
        new Date().toISOString(),
      );
      db.runSync("DELETE FROM messages WHERE thread_id = ?", threadId);
      for (const m of trimmed) {
        db.runSync(
          "INSERT OR REPLACE INTO messages (id, thread_id, created_at, updated_at, data) VALUES (?, ?, ?, ?, ?)",
          m.id,
          threadId,
          m.createdAt,
          m.updatedAt ?? m.createdAt,
          JSON.stringify(m),
        );
      }
    });
  } catch {}
}

export function updateThreadMeta(
  threadId: string,
  meta: ThreadMeta,
  opts?: { hasMore?: boolean; syncCursor?: string | null; mentionIds?: string[] },
): void {
  const db = getDb();
  if (!db) return;
  try {
    const existing = db.getFirstSync<{
      has_more: number;
      sync_cursor: string | null;
      mention_ids: string | null;
    }>(
      "SELECT has_more, sync_cursor, mention_ids FROM thread_meta WHERE thread_id = ?",
      threadId,
    );
    db.runSync(
      `INSERT OR REPLACE INTO thread_meta
       (thread_id, meta, has_more, sync_cursor, mention_ids, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      threadId,
      JSON.stringify(meta),
      opts?.hasMore !== undefined ? (opts.hasMore ? 1 : 0) : (existing?.has_more ?? 0),
      opts?.syncCursor !== undefined ? opts.syncCursor : (existing?.sync_cursor ?? null),
      opts?.mentionIds !== undefined ? JSON.stringify(opts.mentionIds) : (existing?.mention_ids ?? "[]"),
      new Date().toISOString(),
    );
  } catch {}
}

export function upsertThreadMessages(
  threadId: string,
  messages: Message[],
  syncCursor?: string | null,
): void {
  const db = getDb();
  if (!db) return;
  if (messages.length === 0 && !syncCursor) return;
  try {
    db.withTransactionSync(() => {
      for (const m of messages) {
        db.runSync(
          "INSERT OR REPLACE INTO messages (id, thread_id, created_at, updated_at, data) VALUES (?, ?, ?, ?, ?)",
          m.id,
          threadId,
          m.createdAt,
          m.updatedAt ?? m.createdAt,
          JSON.stringify(m),
        );
      }
      if (syncCursor) {
        db.runSync(
          "UPDATE thread_meta SET sync_cursor = ?, updated_at = ? WHERE thread_id = ?",
          syncCursor,
          new Date().toISOString(),
          threadId,
        );
      }
    });
  } catch {}
}

export function deleteThreadMessages(threadId: string, ids: string[]): void {
  const db = getDb();
  if (!db || ids.length === 0) return;
  try {
    db.withTransactionSync(() => {
      for (const id of ids) {
        db.runSync("DELETE FROM messages WHERE thread_id = ? AND id = ?", threadId, id);
      }
    });
  } catch {}
}

// ─── Outbox ─────────────────────────────────────────────────────────────────

export function loadOutboxSync(threadId: string): OutboxItem[] {
  const db = getDb();
  if (!db) return [];
  try {
    if (!outboxRecoveredForProcess) {
      outboxRecoveredForProcess = true;
      const all = db.getAllSync<{ local_id: string; data: string }>(
        "SELECT local_id, data FROM outbox",
      );
      db.withTransactionSync(() => {
        for (const row of all) {
          const item = safeJsonParse<OutboxItem>(row.data);
          if (item && item.status === "sending") {
            const fixed: OutboxItem = {
              ...item,
              status: "failed",
              error: item.error ?? "Not sent. Tap to retry.",
            };
            db.runSync(
              "UPDATE outbox SET data = ? WHERE local_id = ?",
              JSON.stringify(fixed),
              row.local_id,
            );
          }
        }
      });
    }
    const rows = db.getAllSync<{ data: string }>(
      "SELECT data FROM outbox WHERE thread_id = ? ORDER BY created_at ASC",
      threadId,
    );
    const out: OutboxItem[] = [];
    for (const r of rows) {
      const parsed = safeJsonParse<OutboxItem>(r.data);
      if (parsed && typeof parsed.localId === "string") out.push(parsed);
    }
    return out;
  } catch {
    return [];
  }
}

export function saveOutboxSync(threadId: string, items: OutboxItem[]): void {
  const db = getDb();
  if (!db) return;
  try {
    db.withTransactionSync(() => {
      db.runSync("DELETE FROM outbox WHERE thread_id = ?", threadId);
      for (const item of items) {
        db.runSync(
          "INSERT OR REPLACE INTO outbox (local_id, thread_id, created_at, data) VALUES (?, ?, ?, ?)",
          item.localId,
          threadId,
          item.createdAt,
          JSON.stringify(item),
        );
      }
    });
  } catch {}
}

// ─── Full wipe on sign-out ──────────────────────────────────────────────────

export function clearLocalStore(): void {
  const db = getDb();
  if (!db) return;
  try {
    db.withTransactionSync(() => {
      db.runSync("DELETE FROM app_state");
      db.runSync("DELETE FROM inbox_threads");
      db.runSync("DELETE FROM thread_meta");
      db.runSync("DELETE FROM messages");
      db.runSync("DELETE FROM outbox");
    });
  } catch {}
}
