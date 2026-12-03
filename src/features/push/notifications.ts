import { Platform } from "react-native";
import * as Notifications from "expo-notifications";
// The enums are re-exported through `export *`, which the import linter cannot
// follow; pull them from their own modules.
import {
  AndroidImportance,
  AndroidNotificationVisibility,
} from "expo-notifications/build/NotificationChannelManager.types";
import { IosAuthorizationStatus } from "expo-notifications/build/NotificationPermissions.types";
import * as Device from "expo-device";
import Constants from "expo-constants";
import { getActiveThread } from "@/features/thread/active-thread";
import { colors } from "@/theme";

/** Must match the server (`MOBILE_PUSH_CHANNEL_ID`) and app.json `defaultChannel`. */
export const CHANNEL_ID = "messages";

/** What the server puts in `data` (see server `mobile-push-core.ts`). */
export type PushData = {
  kind?: "notification" | "badge";
  url?: string;
  threadId?: string;
  tag?: string;
  type?: string;
};

export function pushDataOf(n: Notifications.Notification | null | undefined): PushData {
  const raw = n?.request.content.data;
  if (!raw || typeof raw !== "object") return {};
  const d = raw as Record<string, unknown>;
  // Android background pushes arrive with `dataString` (JSON) instead.
  if (typeof d.dataString === "string") {
    try {
      return JSON.parse(d.dataString) as PushData;
    } catch {
      return {};
    }
  }
  return d as PushData;
}

/** "thread-conv-abc" → "conv-abc" (the tag the server groups pushes under). */
export function threadKeyFromTag(tag: unknown): string | null {
  if (typeof tag !== "string" || !tag.startsWith("thread-")) return null;
  const key = tag.slice("thread-".length);
  return key || null;
}

/**
 * Where a tap should go. Chat pushes carry the thread key directly; other
 * kinds (deadlines, task comments) only have the panel URL, which maps onto a
 * chat where the app has one. Anything else lands on the Chats tab.
 */
export function threadIdForPush(data: PushData): string | null {
  if (data.threadId && /^(conv|project|task)-[\w-]{1,64}$/.test(data.threadId)) {
    return data.threadId;
  }
  const url = typeof data.url === "string" ? data.url : "";
  const messages = /\/dashboard\/messages\/((?:conv|project|task)-[\w-]+)/.exec(url);
  if (messages) return messages[1];
  const task = /\/dashboard\/projects\/[\w-]+\/tasks\/([\w-]+)/.exec(url);
  if (task) return `task-${task[1]}`;
  return null;
}

/**
 * Foreground policy (the OS asks the app what to do while it is open):
 *  - the chat on screen → nothing; the message is already in view.
 *  - badge-only sync → just the badge.
 *  - anything else → banner + sound, like a message from another chat in
 *    WhatsApp while you are inside a different one.
 */
export function installForegroundHandler(): void {
  Notifications.setNotificationHandler({
    handleNotification: async (notification) => {
      const data = pushDataOf(notification);
      if (data.kind === "badge") {
        return { shouldShowBanner: false, shouldShowList: false, shouldPlaySound: false, shouldSetBadge: true };
      }
      const threadId = threadIdForPush(data);
      const viewing = threadId !== null && getActiveThread() === threadId;
      if (viewing) {
        return { shouldShowBanner: false, shouldShowList: false, shouldPlaySound: false, shouldSetBadge: false };
      }
      return { shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: true };
    },
  });
}

export async function ensureAndroidChannel(): Promise<void> {
  if (Platform.OS !== "android") return;
  await Notifications.setNotificationChannelAsync(CHANNEL_ID, {
    name: "Messages",
    description: "New chat messages and mentions",
    importance: AndroidImportance.MAX,
    vibrationPattern: [0, 250, 250, 250],
    lightColor: colors.primary,
    lockscreenVisibility: AndroidNotificationVisibility.PRIVATE,
    sound: "default",
    enableVibrate: true,
    showBadge: true,
  });
}

export type PushStatus =
  | "granted"
  | "denied"
  | "undetermined"
  /** Simulator / emulator: real push tokens are impossible there. */
  | "unsupported"
  /** `eas init` has not been run, so there is no Expo project to get a token from. */
  | "not-configured"
  | "error";

export function projectId(): string | null {
  // The installed dev build bakes Constants at compile time. A project id added
  // later is invisible there until the next native build, so the bundle also
  // carries EXPO_PUBLIC_EAS_PROJECT_ID.
  const fromBundle = process.env.EXPO_PUBLIC_EAS_PROJECT_ID?.trim();
  if (fromBundle) return fromBundle;
  return (
    Constants.easConfig?.projectId ??
    (Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined)?.eas?.projectId ??
    null
  );
}

/** A real phone can register an Expo push token. Emulators can still show the permission dialog. */
export function isPushSupportedHere(): boolean {
  return Device.isDevice && Platform.OS !== "web";
}

export async function currentPermission(): Promise<"granted" | "denied" | "undetermined"> {
  const s = await Notifications.getPermissionsAsync();
  return summarize(s);
}

export async function askPermission(): Promise<"granted" | "denied" | "undetermined"> {
  const s = await Notifications.requestPermissionsAsync({
    ios: { allowAlert: true, allowBadge: true, allowSound: true },
  });
  return summarize(s);
}

function summarize(s: Notifications.NotificationPermissionsStatus): "granted" | "denied" | "undetermined" {
  if (s.granted || s.ios?.status === IosAuthorizationStatus.PROVISIONAL) return "granted";
  if (s.status === "undetermined" || s.ios?.status === IosAuthorizationStatus.NOT_DETERMINED) {
    return "undetermined";
  }
  return s.canAskAgain && s.status !== "denied" ? "undetermined" : "denied";
}

export async function fetchExpoToken(devicePushToken?: Notifications.DevicePushToken): Promise<string> {
  const id = projectId();
  if (!id) throw new NotConfiguredError();
  // Passing the token we already have skips registerForRemoteNotifications.
  // Calling that from the token listener makes APNs emit the listener again.
  const t = await Notifications.getExpoPushTokenAsync({
    projectId: id,
    ...(devicePushToken ? { devicePushToken } : {}),
  });
  return t.data;
}

export class NotConfiguredError extends Error {
  constructor() {
    super("Push is not set up for this build (no EAS project id).");
    this.name = "NotConfiguredError";
  }
}

/** Removes delivered banners that belong to one chat (it was just opened/read). */
export async function dismissThreadNotifications(threadIds: Iterable<string>): Promise<void> {
  const wanted = new Set(threadIds);
  if (wanted.size === 0) return;
  try {
    const presented = await Notifications.getPresentedNotificationsAsync();
    await Promise.all(
      presented
        .filter((n) => {
          const id = threadIdForPush(pushDataOf(n));
          return id !== null && wanted.has(id);
        })
        .map((n) => Notifications.dismissNotificationAsync(n.request.identifier).catch(() => {})),
    );
  } catch {
    // Not fatal — the OS clears them when the user taps or swipes.
  }
}

export async function dismissAllNotifications(): Promise<void> {
  try {
    await Notifications.dismissAllNotificationsAsync();
  } catch {}
}

let lastBadge: number | null = null;
/**
 * Pushes change the icon number while the app is asleep, so the cache below
 * must be dropped on every return to the foreground.
 */
export function forgetBadge(): void {
  lastBadge = null;
}
/** App-icon number. Cached so inbox re-renders do not spam the OS. */
export async function setBadge(count: number): Promise<void> {
  const n = Math.max(0, Math.floor(count));
  if (lastBadge === n) return;
  lastBadge = n;
  try {
    await Notifications.setBadgeCountAsync(n);
  } catch {
    lastBadge = null;
  }
}
