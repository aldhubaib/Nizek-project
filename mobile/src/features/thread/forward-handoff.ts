import type { ForwardPayload } from "./forward-payload";

let pending: ForwardPayload | null = null;

export function stageForwardPayload(payload: ForwardPayload): void {
  pending = payload;
}

export function consumeForwardPayload(): ForwardPayload | null {
  const next = pending;
  pending = null;
  return next;
}
