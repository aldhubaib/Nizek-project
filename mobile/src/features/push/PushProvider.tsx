import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { AppState, Platform } from "react-native";
import * as Notifications from "expo-notifications";
import * as Device from "expo-device";
import { router, usePathname } from "expo-router";
import { skipToken, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { onBeforeSignOut } from "@/lib/auth-client";
import { APP_VERSION } from "@/lib/config";
import type { InboxThread, UserEvent } from "@/lib/types";
import { INBOX_QUERY_KEY, unreadAppBadgeCount } from "@/features/inbox/useInbox";
import { getActiveThread, requestThreadRefresh } from "@/features/thread/active-thread";
import { useChannel, useRealtime, userChannel } from "@/realtime/centrifugo";
import { getDeviceId } from "./device-id";
import {
  askPermission,
  currentPermission,
  dismissAllNotifications,
  dismissThreadNotifications,
  ensureAndroidChannel,
  fetchExpoToken,
  forgetBadge,
  installForegroundHandler,
  isPushSupportedHere,
  NotConfiguredError,
  pushDataOf,
  setBadge,
  setThreadNotificationLevels,
  threadIdForPush,
  threadKeyFromTag,
  type PushStatus,
} from "./notifications";

// Decide foreground behaviour before any push can arrive (module load).
installForegroundHandler();

type PushContextValue = {
  status: PushStatus;
  /** Ask again (after the user enabled notifications in iOS Settings, or on retry). */
  refresh: () => Promise<void>;
  /** Prompt the OS permission dialog (only does anything while undetermined). */
  request: () => Promise<void>;
};

const PushContext = createContext<PushContextValue>({
  status: "undetermined",
  refresh: async () => {},
  request: async () => {},
});

export function usePush(): PushContextValue {
  return useContext(PushContext);
}

/**
 * Mounted once the person is signed in and `/api/mobile/me` succeeded.
 *
 * Registration: Android channel → permission → Expo token → server. Re-run on
 * every launch, on token rotation and when the app returns to the foreground
 * (the person may have flipped the switch in Settings meanwhile).
 *
 * Taps: the notification's `threadId` opens that chat — both when the app was
 * already running and when the tap launched it.
 *
 * Hygiene: the app-icon badge follows the Chats tab total; banners for a chat
 * disappear when it is opened here or read anywhere else.
 */
export function PushProvider({ children }: { children: ReactNode }) {
  const rt = useRealtime();
  const memberId = rt?.memberId ?? "";
  const [status, setStatus] = useState<PushStatus>("undetermined");
  const registeredTokenRef = useRef<string | null>(null);
  // getExpoPushTokenAsync asks APNs, and APNs answers by emitting the token
  // listener below. That listener must not start another registration, or each
  // answer asks again and every ask posts to the server.
  const registeringRef = useRef(false);

  const registerToken = useCallback(async (token: string) => {
    if (registeredTokenRef.current === token) return;
    const deviceId = await getDeviceId();
    await api.registerPushToken({
      token,
      deviceId,
      platform: Platform.OS === "ios" ? "ios" : "android",
      deviceName: Device.modelName ?? Device.deviceName ?? null,
      appVersion: APP_VERSION,
    });
    registeredTokenRef.current = token;
  }, []);

  const sync = useCallback(
    async (ask: boolean, devicePushToken?: Notifications.DevicePushToken) => {
      if (registeringRef.current) return;
      registeringRef.current = true;
      try {
        await ensureAndroidChannel();
        let perm = await currentPermission();
        if (perm === "undetermined" && ask) perm = await askPermission();
        if (perm !== "granted") {
          setStatus(perm);
          return;
        }
        // The OS dialog is separate from a deliverable token. Emulators and
        // simulators can allow notifications, then stop here.
        if (!isPushSupportedHere()) {
          setStatus("granted");
          return;
        }
        const token = await fetchExpoToken(devicePushToken);
        await registerToken(token);
        setStatus("granted");
      } catch (err) {
        if (err instanceof NotConfiguredError) {
          setStatus("not-configured");
          console.warn("[push]", err.message, "Run `npx eas init` in mobile/ (see README).");
          return;
        }
        setStatus("error");
        console.warn("[push] registration failed:", err instanceof Error ? err.message : err);
      } finally {
        registeringRef.current = false;
      }
    },
    [registerToken],
  );

  // First run after sign-in: ask for permission right away (the whole point of
  // the app is being reachable), then whenever the app becomes active again.
  useEffect(() => {
    if (!memberId) return;
    registeredTokenRef.current = null;
    // Let the first screen paint before the permission sheet comes up.
    const kickoff = setTimeout(() => void sync(true), 400);
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") void sync(false);
    });
    return () => {
      clearTimeout(kickoff);
      sub.remove();
    };
  }, [memberId, sync]);

  // APNs/FCM can rotate the token underneath us.
  useEffect(() => {
    if (!memberId || !isPushSupportedHere()) return;
    const sub = Notifications.addPushTokenListener((devicePushToken) => {
      if (registeringRef.current) return;
      registeredTokenRef.current = null;
      void sync(false, devicePushToken);
    });
    return () => sub.remove();
  }, [memberId, sync]);

  // Log out → this phone must stop getting this person's pushes, and the
  // app-icon number must not linger for the next person who signs in.
  useEffect(() => {
    if (!memberId) return;
    onBeforeSignOut(async () => {
      const deviceId = await getDeviceId();
      await Promise.all([
        api.unregisterPushToken({ deviceId, token: registeredTokenRef.current ?? undefined }),
        dismissAllNotifications(),
        setBadge(0),
      ]);
      registeredTokenRef.current = null;
    });
    return () => onBeforeSignOut(null);
  }, [memberId]);

  useNotificationTaps();
  useBadgeAndDismissal(memberId);

  const refresh = useCallback(() => sync(false), [sync]);
  const request = useCallback(() => sync(true), [sync]);

  return (
    <PushContext.Provider value={{ status, refresh, request }}>{children}</PushContext.Provider>
  );
}

/**
 * Tapping a banner opens its chat. `useLastNotificationResponse` covers both
 * the cold start (the tap launched the app) and taps while running; the id
 * guard stops a re-render from opening the same chat twice.
 */
function useNotificationTaps() {
  const response = Notifications.useLastNotificationResponse();
  const pathname = usePathname();
  const queryClient = useQueryClient();
  const handledRef = useRef<string | null>(null);

  useEffect(() => {
    if (!response) return;
    const id = response.notification.request.identifier;
    if (handledRef.current === id) return;
    handledRef.current = id;

    const data = pushDataOf(response.notification);
    if (data.kind === "badge") return;
    const threadId = threadIdForPush(data);
    void Notifications.clearLastNotificationResponseAsync().catch(() => {});

    if (threadId) {
      // Refresh in place even if this chat is already open, so the message
      // from the push notification appears immediately without manual reload.
      requestThreadRefresh(threadId);
      void queryClient.invalidateQueries({ queryKey: INBOX_QUERY_KEY });
      if (pathname === `/chat/${threadId}`) return;
      // Already inside another chat → swap it, so Back returns to the list.
      const href = { pathname: "/chat/[threadId]", params: { threadId } } as const;
      if (pathname.startsWith("/chat/")) router.replace(href);
      else router.push(href);
    } else {
      router.navigate("/");
    }
  }, [response, pathname, queryClient]);
}

/**
 * - App-icon badge = unread chats (note-comment threads excluded), same number
 *   as the Chats tab and as Expo push badges from the worker. A chat with
 *   several new messages counts once. This keeps it right while the app is open.
 * - Banners for chats that are now read (here or on another device) go away.
 */
function useBadgeAndDismissal(memberId: string) {
  const queryClient = useQueryClient();
  // Read-only view of the inbox cache; the Chats tab owns the fetching.
  const { data: threads } = useQuery<InboxThread[]>({
    queryKey: INBOX_QUERY_KEY,
    queryFn: skipToken,
  });

  useEffect(() => {
    if (!threads) return;
    setThreadNotificationLevels(threads);
    const total = unreadAppBadgeCount(threads);
    void setBadge(total);
    const read = threads.filter((t) => (t.unread ?? 0) === 0).map((t) => t.id);
    void dismissThreadNotifications(read);
  }, [threads]);

  // Read on another device while this app is open: close the banner at once.
  useChannel(memberId ? userChannel(memberId) : null, (data) => {
    const ev = data as UserEvent | null;
    if (!ev || typeof ev !== "object") return;
    if (ev.type === "notification.read-all") {
      void dismissAllNotifications();
      return;
    }
    if (ev.type === "notification.read") {
      const keys = (ev.tags ?? []).map(threadKeyFromTag).filter((k): k is string => k !== null);
      if (keys.length > 0) void dismissThreadNotifications(keys);
    }
  });

  // Back to the foreground: the chat on screen (if any) is read by definition.
  useEffect(() => {
    const sub = AppState.addEventListener("change", (state) => {
      if (state !== "active") return;
      const active = getActiveThread();
      if (active) void dismissThreadNotifications([active]);
      // Pushes changed the icon number while we slept: write it fresh from
      // the cache now, and again when the inbox refetch lands.
      forgetBadge();
      const cached = queryClient.getQueryData<InboxThread[]>(INBOX_QUERY_KEY);
      if (cached) void setBadge(unreadAppBadgeCount(cached));
    });
    return () => sub.remove();
  }, [queryClient]);
}
