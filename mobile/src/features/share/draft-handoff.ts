import { useEffect, useState } from "react";
import type { ShareDraft } from "./incoming";

export type StagedShareDraft = {
  id: number;
  threadId: string;
  draft: ShareDraft;
};

let seq = 0;
let pending: StagedShareDraft | null = null;
const listeners = new Set<() => void>();

/**
 * Stages an incoming share draft for a specific thread so `/share` can hand
 * text + local files to `Composer` without serializing file URIs into the URL.
 */
export function stageShareDraft(threadId: string, draft: ShareDraft): number {
  const id = ++seq;
  pending = { id, threadId, draft };
  for (const listener of listeners) listener();
  return id;
}

/** Reads and clears any pending share draft targeted at `threadId`. */
export function consumeShareDraft(threadId: string): StagedShareDraft | null {
  if (!pending || pending.threadId !== threadId) return null;
  const entry = pending;
  pending = null;
  return entry;
}

/**
 * Consumes a staged share draft on initial mount and whenever a new share
 * targets an already-open thread.
 */
export function useStagedShareDraft(threadId: string): StagedShareDraft | null {
  const [entry, setEntry] = useState<StagedShareDraft | null>(() => consumeShareDraft(threadId));

  useEffect(() => {
    const check = () => {
      const next = consumeShareDraft(threadId);
      if (next) setEntry(next);
    };
    const unsubscribe = subscribeShareDraft(check);
    // Re-check asynchronously in case a draft was staged between render and effect.
    const timer = setTimeout(check, 0);
    return () => {
      clearTimeout(timer);
      unsubscribe();
    };
  }, [threadId]);

  return entry && entry.threadId === threadId ? entry : null;
}

function subscribeShareDraft(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
