import { Platform, Share } from "react-native";
import * as Clipboard from "expo-clipboard";
import { Directory, File, Paths } from "expo-file-system";
import * as MediaLibrary from "expo-media-library";
import * as Sharing from "expo-sharing";
import type { Attachment, Message } from "@/lib/types";
import { panelUrl } from "@/lib/panel-links";
import { isVideoAttachment, type Card } from "@/features/thread/cards";
import { isVoiceAttachment } from "@/features/voice/VoiceMessage";

const SHARE_CACHE_DIR = "share";
const MAX_CACHED_DIRS = 24;

const MIME_TO_EXT: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/heic": "heic",
  "image/heif": "heif",
  "video/mp4": "mp4",
  "video/quicktime": "mov",
  "video/webm": "webm",
  "audio/mp4": "m4a",
  "audio/x-m4a": "m4a",
  "audio/m4a": "m4a",
  "audio/mpeg": "mp3",
  "audio/ogg": "ogg",
  "audio/wav": "wav",
  "audio/aac": "aac",
  "audio/webm": "webm",
  "application/pdf": "pdf",
  "text/plain": "txt",
  "text/csv": "csv",
  "application/zip": "zip",
  "application/json": "json",
  "application/msword": "doc",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
  "application/vnd.ms-excel": "xls",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "xlsx",
  "application/vnd.ms-powerpoint": "ppt",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation": "pptx",
};

function sanitizeSegment(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9._-]+/g, "_").replace(/^_+|_+$/g, "") || "item";
}

function hasExtension(name: string): boolean {
  return /\.[a-z0-9]{1,6}$/i.test(name);
}

function extFromMime(mime: string | null | undefined): string | null {
  if (!mime) return null;
  const clean = mime.split(";")[0].trim().toLowerCase();
  return MIME_TO_EXT[clean] ?? null;
}

function extFromUrl(url: string): string | null {
  try {
    const pathname = new URL(url).pathname;
    const match = /\.([a-z0-9]{1,6})$/i.exec(pathname);
    return match ? match[1].toLowerCase() : null;
  } catch {
    return null;
  }
}

/**
 * Picks a clean local filename with an accurate extension so iOS's share sheet
 * and Quick Look identify the file type without double-appending extensions.
 */
export function resolveExportFilename(attachment: Attachment): string {
  const raw = (attachment.name || "").trim();
  const base = raw
    .replace(/[/\\?%*:|"<>]/g, "_")
    .replace(/\s+/g, " ")
    .trim();
  const fallbackName = attachment.isImage
    ? "photo"
    : isVideoAttachment(attachment)
      ? "video"
      : isVoiceAttachment(attachment)
        ? "voice-note"
        : "file";
  const name = base || fallbackName;
  if (hasExtension(name)) return name;
  const ext = extFromMime(attachment.contentType) ?? extFromUrl(attachment.url);
  return ext ? `${name}.${ext}` : name;
}

function shareRootDir(): Directory {
  const root = new Directory(Paths.cache, SHARE_CACHE_DIR);
  if (!root.exists) {
    root.create({ intermediates: true, idempotent: true });
  }
  return root;
}

function pruneShareCache(root: Directory, keepName: string): void {
  try {
    const entries = root.list();
    if (entries.length <= MAX_CACHED_DIRS) return;
    const dated = entries
      .filter((entry) => {
        const segment = entry.uri.replace(/\/+$/, "").split("/").pop();
        return segment !== keepName;
      })
      .map((entry) => {
        let modified = 0;
        try {
          const info = entry.info();
          modified = info.modificationTime ?? info.creationTime ?? 0;
        } catch {
          modified = 0;
        }
        return { entry, modified };
      })
      .sort((a, b) => a.modified - b.modified);

    const excess = entries.length - MAX_CACHED_DIRS;
    for (let i = 0; i < excess && i < dated.length; i++) {
      try {
        dated[i].entry.delete();
      } catch {
        // Best-effort cleanup.
      }
    }
  } catch {
    // Ignore cache inspection errors.
  }
}

/**
 * Resolves an attachment to a local cache `File`, downloading once per
 * attachment ID. Local `file://` URIs (pending outbox items) are used directly.
 */
export async function downloadAttachmentToCache(attachment: Attachment): Promise<File> {
  if (attachment.url.startsWith("file://")) {
    const local = new File(attachment.url);
    if (local.exists) return local;
    throw new Error("This file is no longer available on the device.");
  }

  const root = shareRootDir();
  const bucketName = sanitizeSegment(attachment.id);
  const bucket = new Directory(root, bucketName);
  if (!bucket.exists) {
    bucket.create({ intermediates: true, idempotent: true });
  }

  const filename = resolveExportFilename(attachment);
  const target = new File(bucket, filename);
  if (target.exists && target.size > 0) {
    return target;
  }

  const downloaded = await File.downloadFileAsync(attachment.url, target, { idempotent: true });
  pruneShareCache(root, bucketName);
  return downloaded;
}

/**
 * Downloads the attachment to cache and opens the native OS Share Sheet with
 * the actual file (so WhatsApp, AirDrop, Mail, and Files receive real media).
 */
export async function shareAttachment(attachment: Attachment): Promise<void> {
  const available = await Sharing.isAvailableAsync();
  if (!available) {
    throw new Error("Sharing is not available on this device.");
  }
  const file = await downloadAttachmentToCache(attachment);
  const options: Sharing.SharingOptions = {
    dialogTitle: attachment.name || "Share",
  };
  // On iOS, setting `mimeType` appends a second extension if the filename
  // already has one (e.g. `doc.pdf.pdf`). Pass it on Android, and on iOS only
  // when the filename has no recognizable extension.
  if (attachment.contentType) {
    if (Platform.OS === "android" || !hasExtension(file.name)) {
      options.mimeType = attachment.contentType;
    }
  }
  await Sharing.shareAsync(file.uri, options);
}

/**
 * Downloads a document to cache and opens the platform's native file preview
 * (Quick Look on iOS, ACTION_VIEW on Android). Returns false if the platform
 * cannot preview the file type so the caller can fall back.
 */
export async function previewAttachment(attachment: Attachment): Promise<boolean> {
  const file = await downloadAttachmentToCache(attachment);
  const opts = attachment.contentType ? { mimeType: attachment.contentType } : undefined;
  const can = await file.canPreview(opts).catch(() => false);
  if (!can) return false;
  await file.preview({
    title: attachment.name || undefined,
    mimeType: attachment.contentType ?? undefined,
  });
  return true;
}

/**
 * Saves an image or video attachment to the user's Photos library using
 * write-only permissions.
 */
export async function saveAttachmentToPhotos(attachment: Attachment): Promise<void> {
  const perm = await MediaLibrary.requestPermissionsAsync(true);
  if (perm.status !== "granted") {
    throw new Error("Allow Photos access in Settings to save media.");
  }
  const file = await downloadAttachmentToCache(attachment);
  await MediaLibrary.Asset.create(file.uri);
}

/** Downloads an image attachment and copies the image data to the system clipboard. */
export async function copyImageAttachment(attachment: Attachment): Promise<void> {
  const file = await downloadAttachmentToCache(attachment);
  const base64 = await file.base64();
  await Clipboard.setImageAsync(base64);
}

/** Opens the OS Share Sheet for plain text or links. */
export async function shareText(text: string, title?: string): Promise<void> {
  const trimmed = text.trim();
  if (!trimmed) return;
  await Share.share(
    Platform.OS === "ios" ? { message: trimmed } : { message: trimmed, title },
    title ? { dialogTitle: title } : undefined,
  );
}

/** Builds clean plain-text export for a system card message. */
export function formatCardShareText(message: Message, card: Card): string {
  const lines: string[] = [];
  const header = card.projectName ? `${card.title} (${card.projectName})` : card.title;
  if (header) lines.push(header);
  if (card.status) lines.push(card.status);
  if (card.scopeLine) lines.push(card.scopeLine);
  if (card.quote) lines.push(`"${card.quote}"`);
  for (const line of card.lines) {
    if (line.trim()) lines.push(line.trim());
  }
  if (card.path) {
    lines.push(panelUrl(card.path));
  }
  return lines.join("\n").trim() || message.body.trim();
}
