import { File, Paths } from "expo-file-system";
import type { OutboxItem } from "./useThread";

type OutboxMap = Record<string, OutboxItem[]>;

const STORE_FILENAME = "nizek-thread-outbox-v1.json";

let memoryCache: OutboxMap | null = null;
let writeQueue: Promise<void> = Promise.resolve();

function storeFile(): File {
  return new File(Paths.document, STORE_FILENAME);
}

async function readAll(): Promise<OutboxMap> {
  if (memoryCache) return memoryCache;
  try {
    const file = storeFile();
    if (!file.exists) {
      memoryCache = {};
      return memoryCache;
    }
    const raw = await file.text();
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      memoryCache = {};
      return memoryCache;
    }
    const clean: OutboxMap = {};
    for (const [threadId, items] of Object.entries(parsed as Record<string, unknown>)) {
      if (!Array.isArray(items)) continue;
      const valid = items
        .filter((x): x is OutboxItem => Boolean(x && typeof x === "object" && typeof (x as OutboxItem).localId === "string"))
        .map((x) =>
          x.status === "sending"
            ? { ...x, status: "failed" as const, error: x.error ?? "Not sent. Tap to retry." }
            : x,
        );
      if (valid.length > 0) clean[threadId] = valid;
    }
    memoryCache = clean;
    return memoryCache;
  } catch {
    memoryCache = {};
    return memoryCache;
  }
}

function flushToDisk(snapshot: OutboxMap): Promise<void> {
  writeQueue = writeQueue
    .then(() => {
      const file = storeFile();
      if (Object.keys(snapshot).length === 0) {
        if (file.exists) file.delete();
        return;
      }
      if (!file.exists) file.create({ overwrite: true });
      file.write(JSON.stringify(snapshot));
    })
    .catch(() => {});
  return writeQueue;
}

export async function loadThreadOutbox(threadId: string): Promise<OutboxItem[]> {
  const all = await readAll();
  return all[threadId] ?? [];
}

export function saveThreadOutbox(threadId: string, items: OutboxItem[]): void {
  const next: OutboxMap = { ...(memoryCache ?? {}) };
  if (items.length === 0) {
    delete next[threadId];
  } else {
    next[threadId] = items;
  }
  memoryCache = next;
  void flushToDisk(next);
}

export function clearAllOutboxes(): void {
  memoryCache = {};
  void flushToDisk({});
}
