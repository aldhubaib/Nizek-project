import type { Message, ReplyPreview } from "@/lib/types";
import type { ReceiptState } from "@/lib/read-receipts";
import type { Card } from "./cards";

export type WindowFrame = { x: number; y: number; width: number; height: number };

export type HeldBubble = {
  kind: "bubble";
  message: Message;
  frame: WindowFrame;
  outgoing: boolean;
  showAuthor: boolean;
  tail: boolean;
  gutter: boolean;
  replyTo: Message | ReplyPreview | null;
  receipt: ReceiptState | "pending" | "failed" | null;
  showTaskRef: boolean;
  /** The bubble was already opened with Read more, so the preview must stay open. */
  expanded: boolean;
};

export type HeldCard = {
  kind: "card";
  message: Message;
  frame: WindowFrame;
  card: Card;
};

export type HeldMessage = HeldBubble | HeldCard;
