import * as WebBrowser from "expo-web-browser";
import { Linking } from "react-native";
import { api } from "./api";
import { API_URL } from "./config";
import { colors } from "@/theme";

/**
 * Where a card or task reference leads. The app has no task, note or sprint
 * screens of its own — those live on the panel — so a tap opens the same page
 * the panel's card opens, inside an in-app browser sheet. Paths mirror the
 * panel's helpers (`taskCommentUrl`, `projectNoteUrl`, `proofBypassTaskUrl`).
 */
export function taskPath(projectId: string, taskId: string, threadId?: string | null): string {
  const base = `/dashboard/projects/${encodeURIComponent(projectId)}/tasks/${encodeURIComponent(taskId)}`;
  return threadId ? `${base}?threadId=${encodeURIComponent(threadId)}` : base;
}

export function notePath(projectId: string, noteId: string, threadId?: string | null): string {
  const params = new URLSearchParams({ tab: "notes", noteId });
  if (threadId) params.set("threadId", threadId);
  return `/dashboard/projects/${encodeURIComponent(projectId)}?${params.toString()}`;
}

export function panelUrl(path: string): string {
  return `${API_URL}${path}`;
}

/**
 * Opens a panel page in the in-app browser (Safari sheet / Custom Tab).
 * The sheet does not share the app's keychain cookie, so we trade the
 * session for a one-time URL first. If that fails, the page still opens.
 */
export async function openPanel(path: string): Promise<void> {
  try {
    const { url } = await api.panelHandoff(path);
    await openUrl(url);
    return;
  } catch {
    await openUrl(panelUrl(path));
  }
}

/** Any http(s) link from a message: in-app browser, with the system as fallback. */
export async function openUrl(url: string): Promise<void> {
  if (!/^https?:\/\//i.test(url)) {
    await Linking.openURL(url).catch(() => {});
    return;
  }
  try {
    await WebBrowser.openBrowserAsync(url, {
      presentationStyle: WebBrowser.WebBrowserPresentationStyle.PAGE_SHEET,
      dismissButtonStyle: "close",
      controlsColor: colors.primary,
      toolbarColor: colors.surface,
      enableBarCollapsing: true,
    });
  } catch {
    await Linking.openURL(url).catch(() => {});
  }
}

// Same matcher as the panel's `extractUrls`, so both sides link the same text.
const URL_RE = /(https?:\/\/[^\s<]+)/gi;

function trimTrailing(url: string): string {
  return url.replace(/[)\].,;:!?'"]+$/, "");
}

export function extractUrls(text: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  URL_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = URL_RE.exec(text)) !== null) {
    const u = trimTrailing(m[1]);
    if (u.length > 8 && !seen.has(u)) {
      seen.add(u);
      out.push(u);
    }
  }
  return out;
}

export function firstUrl(text: string): string | null {
  return extractUrls(text)[0] ?? null;
}

export type LinkSegment = { text: string; url: string | null };

/** Splits text into plain runs and tappable links. */
export function splitLinks(text: string): LinkSegment[] {
  const parts: LinkSegment[] = [];
  URL_RE.lastIndex = 0;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = URL_RE.exec(text)) !== null) {
    const raw = m[1];
    const url = trimTrailing(raw);
    const start = m.index;
    if (start > last) parts.push({ text: text.slice(last, start), url: null });
    parts.push({ text: url, url });
    last = start + url.length;
  }
  if (last < text.length) parts.push({ text: text.slice(last), url: null });
  return parts;
}
