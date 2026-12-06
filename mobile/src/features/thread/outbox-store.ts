import { clearLocalStore, loadOutboxSync, saveOutboxSync } from "@/lib/local-store";
import type { OutboxItem } from "./useThread";

export function loadThreadOutboxSync(threadId: string): OutboxItem[] {
  return loadOutboxSync(threadId);
}

export async function loadThreadOutbox(threadId: string): Promise<OutboxItem[]> {
  return loadOutboxSync(threadId);
}

export function saveThreadOutbox(threadId: string, items: OutboxItem[]): void {
  saveOutboxSync(threadId, items);
}

export function clearAllOutboxes(): void {
  clearLocalStore();
}
