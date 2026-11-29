import { extractUrls } from "@/lib/link-preview";

/** Extensions checked when a file has no useful mime type. */
export const IMAGE_EXTENSIONS = ["png", "jpg", "jpeg", "gif", "webp", "heic", "heif"] as const;
export const VIDEO_EXTENSIONS = ["mp4", "mov", "m4v", "webm"] as const;
export const AUDIO_EXTENSIONS = ["m4a", "mp3", "aac", "wav", "caf", "ogg", "opus"] as const;

export const FILE_GROUPS = {
  image: { mimePrefix: "image/", extensions: IMAGE_EXTENSIONS },
  video: { mimePrefix: "video/", extensions: VIDEO_EXTENSIONS },
  audio: { mimePrefix: "audio/", extensions: AUDIO_EXTENSIONS },
} as const;

export type FileGroup = (typeof FILE_GROUPS)[keyof typeof FILE_GROUPS];

/** Photos and videos share one tab. Audio, including voice notes, is neither tab. */
export type SharedBucket = "media" | "audio" | "docs";

export type FileFacts = { mimeType: string | null | undefined; filename: string };

export function matchesGroup(file: FileFacts, group: FileGroup): boolean {
  const mime = (file.mimeType ?? "").toLowerCase().split(";")[0].trim();
  if (mime.startsWith(group.mimePrefix)) return true;
  const dot = file.filename.lastIndexOf(".");
  if (dot < 0) return false;
  const ext = file.filename.slice(dot + 1).toLowerCase();
  return (group.extensions as readonly string[]).includes(ext);
}

export function sharedFileKind(file: FileFacts): SharedBucket {
  if (matchesGroup(file, FILE_GROUPS.image) || matchesGroup(file, FILE_GROUPS.video)) return "media";
  if (matchesGroup(file, FILE_GROUPS.audio)) return "audio";
  return "docs";
}

export function isSharedImage(file: FileFacts): boolean {
  return matchesGroup(file, FILE_GROUPS.image);
}

export function isSharedVideo(file: FileFacts): boolean {
  return matchesGroup(file, FILE_GROUPS.video) && !matchesGroup(file, FILE_GROUPS.image);
}

export type SharedLink = {
  id: string;
  messageId: string;
  url: string;
  host: string;
  createdAt: string;
};

/** Every http(s) URL in these messages, in the order the messages are given. */
export function linksFromMessages(
  messages: { id: string; body: string; createdAt: Date | string }[],
): SharedLink[] {
  const items: SharedLink[] = [];
  for (const message of messages) {
    const createdAt =
      typeof message.createdAt === "string" ? message.createdAt : message.createdAt.toISOString();
    for (const url of extractUrls(message.body)) {
      items.push({
        id: `${message.id}:${url}`,
        messageId: message.id,
        url,
        host: hostOf(url),
        createdAt,
      });
    }
  }
  return items;
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}
