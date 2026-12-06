import { useEffect } from "react";
import { AppState } from "react-native";
import { api } from "@/lib/api";
import { setActiveThread } from "@/features/thread/active-thread";
import { dismissThreadNotifications } from "./notifications";
import { getDeviceId } from "./device-id";

/** Server TTL is 45s; beat well inside it. Same cadence as the web panel. */
const HEARTBEAT_MS = 20_000;

/**
 * Beats are sent strictly in order (one chain for the whole app), so
 * "clear chat A" can never arrive after "now reading chat B" when the person
 * jumps straight from one chat to the next.
 */
let chain: Promise<void> = Promise.resolve();
function sendBeat(threadKey: string | null): void {
  chain = chain
    .then(async () => {
      const deviceId = await getDeviceId();
      await api.activeThread(deviceId, threadKey);
    })
    .catch(() => {
      // Best effort: worst case is one extra banner on this phone.
    });
}

/**
 * While a chat is on screen (and the app is in front), tell the server every
 * 20s "this phone is reading <thread>". The push worker then skips this one
 * device for that chat, so the message you are looking at never buzzes in
 * your hand — your other devices still get it. Leaving the chat or sending
 * the app to the background clears it immediately.
 */
export function useActiveThreadHeartbeat(threadId: string | null) {
  useEffect(() => {
    setActiveThread(threadId);
    if (!threadId) return;

    let timer: ReturnType<typeof setInterval> | null = null;

    const start = () => {
      if (timer) return;
      sendBeat(threadId);
      timer = setInterval(() => sendBeat(threadId), HEARTBEAT_MS);
    };
    const stop = () => {
      if (timer) {
        clearInterval(timer);
        timer = null;
      }
      sendBeat(null);
    };

    void dismissThreadNotifications([threadId]);
    if (AppState.currentState === "active") start();

    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") {
        start();
        void dismissThreadNotifications([threadId]);
      } else {
        stop();
      }
    });

    return () => {
      sub.remove();
      stop();
      setActiveThread(null);
    };
  }, [threadId]);
}
