import { Directory, File, Paths } from "expo-file-system";
import type { ResolvedSharePayload, SharePayload } from "expo-sharing";
import type { LocalFile } from "@/features/thread/useThread";

export const SHARE_MAX_FILES = 6;
export const SHARE_MAX_FILE_BYTES = 100 * 1024 * 1024;

export type ShareDraft = {
  text: string;
  files: LocalFile[];
  warnings: string[];
};

const INCOMING_DIR = "incoming-share";

function sanitizeFilename(raw: string, fallback: string): string {
  const clean = raw
    .replace(/[/\\?%*:|"<>]/g, "_")
    .replace(/\s+/g, " ")
    .trim();
  return clean || fallback;
}

function extFromMime(mime: string | null | undefined): string {
  if (!mime) return "";
  const clean = mime.split(";")[0].trim().toLowerCase();
  switch (clean) {
    case "image/jpeg":
    case "image/jpg":
      return "jpg";
    case "image/png":
      return "png";
    case "image/webp":
      return "webp";
    case "image/gif":
      return "gif";
    case "image/heic":
      return "heic";
    case "video/mp4":
      return "mp4";
    case "video/quicktime":
      return "mov";
    case "audio/mp4":
    case "audio/x-m4a":
    case "audio/m4a":
      return "m4a";
    case "audio/mpeg":
      return "mp3";
    case "audio/ogg":
      return "ogg";
    case "audio/wav":
      return "wav";
    case "application/pdf":
      return "pdf";
    default:
      return "";
  }
}

function payloadKind(p: ResolvedSharePayload): string {
  return p.contentType ?? (p as SharePayload).shareType ?? "text";
}

function inferFilename(payload: ResolvedSharePayload, index: number): string {
  const rawName = payload.originalName?.trim();
  if (rawName) return sanitizeFilename(rawName, `shared-${index + 1}`);

  const uri = payload.contentUri ?? payload.value;
  if (uri) {
    const last = decodeURIComponent(uri.split("?")[0].split("/").pop() ?? "").trim();
    if (last && last.includes(".")) return sanitizeFilename(last, `shared-${index + 1}`);
  }

  const ext = extFromMime(payload.contentMimeType ?? payload.mimeType);
  const kind = payloadKind(payload);
  const stem =
    kind === "image"
      ? `photo-${index + 1}`
      : kind === "video"
        ? `video-${index + 1}`
        : kind === "audio"
          ? `audio-${index + 1}`
          : `file-${index + 1}`;
  return ext ? `${stem}.${ext}` : stem;
}

function isFileLikePayload(p: ResolvedSharePayload): boolean {
  const kind = payloadKind(p);
  return kind === "image" || kind === "video" || kind === "audio" || kind === "file";
}

function uniqueFilename(dir: Directory, desired: string): string {
  const candidate = new File(dir, desired);
  if (!candidate.exists) return desired;
  const dot = desired.lastIndexOf(".");
  const stem = dot > 0 ? desired.slice(0, dot) : desired;
  const ext = dot > 0 ? desired.slice(dot) : "";
  for (let n = 2; n < 100; n++) {
    const next = `${stem}-${n}${ext}`;
    if (!new File(dir, next).exists) return next;
  }
  return `${Date.now()}-${desired}`;
}

/**
 * Copies incoming shared files out of the ephemeral `expo-sharing` cache/App Group
 * directory into `Paths.cache/incoming-share/<batchId>/` so they remain readable
 * after `clearSharedPayloads()` is called, and enforces Nizek's upload limits.
 */
export async function normalizeIncomingPayloads(
  resolved: ResolvedSharePayload[],
  rawFallback: SharePayload[] = [],
): Promise<ShareDraft> {
  const textParts: string[] = [];
  const seenText = new Set<string>();
  const files: LocalFile[] = [];
  const warnings: string[] = [];

  const addText = (value: string | null | undefined) => {
    const trimmed = (value ?? "").trim();
    if (!trimmed) return;
    if (seenText.has(trimmed)) return;
    // Avoid duplicating a URL when iOS sends both a text string containing it and a separate URL payload.
    for (const existing of seenText) {
      if (existing.includes(trimmed)) return;
    }
    seenText.add(trimmed);
    textParts.push(trimmed);
  };

  const items: ResolvedSharePayload[] =
    resolved.length > 0
      ? resolved
      : rawFallback.map((p) => {
          const isText = p.shareType === "text";
          if (isText) {
            return {
              ...p,
              contentType: "text" as const,
              contentUri: null,
              contentMimeType: p.mimeType ?? "text/plain",
              originalName: null,
              contentSize: null,
            };
          }
          const contentType = p.shareType === "url" ? ("website" as const) : p.shareType;
          return {
            ...p,
            contentType,
            contentUri: p.value,
            contentMimeType: p.mimeType ?? null,
            originalName: null,
            contentSize: null,
          };
        });

  let batchDir: Directory | null = null;
  let skippedTooMany = 0;

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const kind = payloadKind(item);

    if (kind === "text") {
      addText(item.value);
      continue;
    }

    if (kind === "website" || (item as SharePayload).shareType === "url") {
      addText(item.contentUri ?? item.value);
      continue;
    }

    if (!isFileLikePayload(item)) {
      addText(item.value);
      continue;
    }

    if (files.length >= SHARE_MAX_FILES) {
      skippedTooMany += 1;
      continue;
    }

    const sourceUri = item.contentUri ?? item.value;
    if (!sourceUri) continue;

    const name = inferFilename(item, i);
    const reportedSize = item.contentSize ?? null;
    if (reportedSize && reportedSize > SHARE_MAX_FILE_BYTES) {
      warnings.push(`${name} is over 100 MB and was skipped.`);
      continue;
    }

    try {
      if (!batchDir) {
        batchDir = new Directory(Paths.cache, INCOMING_DIR, `batch-${Date.now()}`);
        batchDir.create({ intermediates: true, idempotent: true });
      }
      const source = new File(sourceUri);
      const safeName = uniqueFilename(batchDir, name);
      const dest = new File(batchDir, safeName);
      await source.copy(dest, { overwrite: true });

      const size = dest.size || reportedSize;
      if (size && size > SHARE_MAX_FILE_BYTES) {
        try {
          dest.delete();
        } catch {
          // Best-effort cleanup.
        }
        warnings.push(`${safeName} is over 100 MB and was skipped.`);
        continue;
      }

      const mimeType = item.contentMimeType ?? item.mimeType ?? (dest.type || null);
      const isImage = kind === "image" || Boolean(mimeType?.startsWith("image/"));

      files.push({
        uri: dest.uri,
        name: safeName,
        mimeType,
        size: size || null,
        isImage,
      });
    } catch {
      warnings.push(`Couldn't read ${name}.`);
    }
  }

  if (skippedTooMany > 0) {
    warnings.push(
      `Only the first ${SHARE_MAX_FILES} files were attached (${skippedTooMany} skipped).`,
    );
  }

  return {
    text: textParts.join("\n"),
    files,
    warnings,
  };
}
