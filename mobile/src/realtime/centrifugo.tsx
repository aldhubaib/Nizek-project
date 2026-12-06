import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { AppState, type AppStateStatus } from "react-native";
import { Centrifuge, type Subscription } from "centrifuge";
import { API_URL } from "@/lib/config";
import { notifyUnauthorized, sessionCookie } from "@/lib/auth-client";

/**
 * One WebSocket to Centrifugo for the whole app (same server + channels the
 * panel uses). Screens subscribe to channels through `useChannel`; the
 * provider shares a single Subscription per channel and tears it down when the
 * last listener leaves.
 *
 * Backgrounding: after a short grace the socket is dropped to save battery,
 * and reconnected the moment the app is active again. Each screen then runs
 * its own "changes since" catch-up (see `onReconnect`).
 */

const BACKGROUND_GRACE_MS = 30_000;

type MessageHandler = (data: unknown) => void;
type ReconnectHandler = (ctx: { recovered: boolean }) => void;

type Entry = {
  sub: Subscription | null;
  handlers: Set<MessageHandler>;
  reconnectHandlers: Set<ReconnectHandler>;
};

export type RealtimeContextValue = {
  enabled: boolean;
  connected: boolean;
  memberId: string;
  subscribe: (channel: string, onMessage: MessageHandler, onReconnect?: ReconnectHandler) => () => void;
};

const RealtimeContext = createContext<RealtimeContextValue | null>(null);

/**
 * iOS's WebSocket (SocketRocket) sends an `Origin` header equal to the socket
 * address itself (e.g. `http://localhost:8010`), and Android sends none.
 * Centrifugo only admits the origins in its `allowed_origins`, which is the
 * panel's address in every environment — so the app presents that one. React
 * Native's WebSocket takes custom headers as a third constructor argument.
 */
const PANEL_ORIGIN = /^https?:\/\/[^/]+/i.exec(API_URL)?.[0] ?? API_URL;

type RNWebSocketCtor = new (
  url: string,
  protocols?: string | string[] | null,
  options?: { headers?: Record<string, string> },
) => WebSocket;

function PanelOriginWebSocket(url: string, protocols?: string | string[]): WebSocket {
  return new (WebSocket as unknown as RNWebSocketCtor)(url, protocols ?? null, {
    headers: { Origin: PANEL_ORIGIN },
  });
}

async function fetchToken(channel?: string): Promise<string> {
  const cookie = await sessionCookie();
  const res = await fetch(`${API_URL}/api/centrifugo/token`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(cookie ? { Cookie: cookie } : {}),
    },
    body: JSON.stringify(channel ? { channel } : {}),
    credentials: "omit",
  });
  if (res.status === 401) {
    void notifyUnauthorized(res.status);
    throw new Error(`token ${res.status}`);
  }
  if (res.status === 403) {
    throw new Error(`token ${res.status}`);
  }
  if (!res.ok) throw new Error(`token ${res.status}`);
  const data = (await res.json()) as { token: string };
  return data.token;
}

export function RealtimeProvider({
  wsUrl,
  memberId,
  children,
}: {
  wsUrl: string | null;
  memberId: string;
  children: ReactNode;
}) {
  const [connected, setConnected] = useState(false);
  const clientRef = useRef<Centrifuge | null>(null);
  const subsRef = useRef<Map<string, Entry>>(new Map());
  const connectedRef = useRef(false);

  const attachSub = useCallback((client: Centrifuge, channel: string, entry: Entry) => {
    if (entry.sub) return;
    let sub = client.getSubscription(channel);
    if (!sub) {
      sub = client.newSubscription(channel, { getToken: () => fetchToken(channel) });
    }
    entry.sub = sub;
    sub.on("publication", (ctx) => {
      entry.handlers.forEach((h) => {
        try {
          h(ctx.data);
        } catch {}
      });
    });
    // Only fire catch-up on reconnects (not the initial subscribe, which runs
    // right alongside the screen's initial load). Centrifugo sets `recovered`
    // when it already replayed every missed publication on the socket.
    let subscribedOnce = false;
    sub.on("subscribed", (ctx) => {
      if (!subscribedOnce) {
        subscribedOnce = true;
        return;
      }
      entry.reconnectHandlers.forEach((h) => {
        try {
          h({ recovered: Boolean(ctx.recovered) });
        } catch {}
      });
    });
    sub.on("error", (ctx) => {
      console.warn(`[realtime] subscription error (${channel}):`, ctx.error?.message ?? ctx);
      setTimeout(() => {
        const current = subsRef.current.get(channel);
        if (!current || current.sub !== sub) return;
        if (sub.state === "subscribed") return;
        try {
          sub.subscribe();
        } catch {}
      }, 2000);
    });
    sub.subscribe();
  }, []);

  useEffect(() => {
    if (!wsUrl) {
      console.warn("[realtime] disabled: no Centrifugo URL (server did not report one)");
      return;
    }
    const client = new Centrifuge(wsUrl, {
      getToken: () => fetchToken(),
      websocket: PanelOriginWebSocket,
    });
    clientRef.current = client;
    const subs = subsRef.current;
    client.on("connected", () => {
      connectedRef.current = true;
      setConnected(true);
    });
    client.on("disconnected", () => {
      connectedRef.current = false;
      setConnected(false);
    });
    client.on("error", (ctx) => {
      console.warn("[realtime] client error:", ctx.error?.message ?? ctx);
    });
    // Child effects (PushProvider, inbox sync, typing) register subscriptions
    // before this parent effect runs. Attach every queued channel now so they
    // subscribe as soon as the socket connects.
    subs.forEach((entry, channel) => {
      attachSub(client, channel, entry);
    });
    client.connect();

    return () => {
      subs.forEach((entry) => {
        if (!entry.sub) return;
        try {
          entry.sub.unsubscribe();
          client.removeSubscription(entry.sub);
        } catch {}
        entry.sub = null;
      });
      client.disconnect();
      clientRef.current = null;
    };
  }, [wsUrl, memberId, attachSub]);

  // Background grace + foreground reconnect.
  useEffect(() => {
    if (!wsUrl) return;
    let hideTimer: ReturnType<typeof setTimeout> | null = null;
    const clearHideTimer = () => {
      if (hideTimer) {
        clearTimeout(hideTimer);
        hideTimer = null;
      }
    };
    const onChange = (state: AppStateStatus) => {
      const client = clientRef.current;
      if (state === "active") {
        clearHideTimer();
        if (client && !connectedRef.current) {
          try {
            client.connect();
          } catch {}
        }
        return;
      }
      clearHideTimer();
      hideTimer = setTimeout(() => {
        if (AppState.currentState !== "active" && clientRef.current && connectedRef.current) {
          try {
            clientRef.current.disconnect();
          } catch {}
        }
      }, BACKGROUND_GRACE_MS);
    };
    const sub = AppState.addEventListener("change", onChange);
    return () => {
      sub.remove();
      clearHideTimer();
    };
  }, [wsUrl]);

  const ensureSub = useCallback(
    (channel: string): Entry => {
      const existing = subsRef.current.get(channel);
      if (existing) {
        if (!existing.sub && clientRef.current) {
          attachSub(clientRef.current, channel, existing);
        }
        return existing;
      }

      const entry: Entry = {
        sub: null,
        handlers: new Set<MessageHandler>(),
        reconnectHandlers: new Set<ReconnectHandler>(),
      };
      subsRef.current.set(channel, entry);
      if (clientRef.current) {
        attachSub(clientRef.current, channel, entry);
      }
      return entry;
    },
    [attachSub],
  );

  const subscribe = useCallback(
    (channel: string, onMessage: MessageHandler, onReconnect?: ReconnectHandler) => {
      const entry = ensureSub(channel);
      entry.handlers.add(onMessage);
      if (onReconnect) entry.reconnectHandlers.add(onReconnect);
      return () => {
        entry.handlers.delete(onMessage);
        if (onReconnect) entry.reconnectHandlers.delete(onReconnect);
        if (entry.handlers.size === 0) {
          if (entry.sub) {
            try {
              entry.sub.unsubscribe();
              clientRef.current?.removeSubscription(entry.sub);
            } catch {}
            entry.sub = null;
          }
          subsRef.current.delete(channel);
        }
      };
    },
    [ensureSub],
  );

  const value = useMemo<RealtimeContextValue>(
    () => ({ enabled: Boolean(wsUrl), connected, memberId, subscribe }),
    [wsUrl, connected, memberId, subscribe],
  );

  return <RealtimeContext.Provider value={value}>{children}</RealtimeContext.Provider>;
}

export function useRealtime(): RealtimeContextValue | null {
  return useContext(RealtimeContext);
}

/** Subscribe to a channel for the life of the component. */
export function useChannel(
  channel: string | null,
  onMessage: (data: unknown) => void,
  onReconnect?: (ctx: { recovered: boolean }) => void,
) {
  const rt = useRealtime();
  // Latest callbacks without re-subscribing on every render.
  const handlerRef = useRef(onMessage);
  const reconnectRef = useRef(onReconnect);
  useEffect(() => {
    handlerRef.current = onMessage;
    reconnectRef.current = onReconnect;
  });

  const subscribe = rt?.subscribe;
  const enabled = rt?.enabled;
  useEffect(() => {
    if (!subscribe || !enabled || !channel) return;
    return subscribe(
      channel,
      (data) => handlerRef.current(data),
      (ctx) => reconnectRef.current?.(ctx),
    );
    // `connected` must stay out of this identity so background disconnect does
    // not tear down subscriptions and lose Centrifugo stream recovery.
  }, [subscribe, enabled, channel]);
}

export function userChannel(memberId: string): string {
  return `user:${memberId}#${memberId}`;
}

const TYPING_TTL = 4000;

/**
 * Who is typing on a channel (never the viewer) + `notifyTyping()` to tell the
 * others. Typing is published on the channel directly and, through the
 * server, on each participant's own channel so the chat list can show it too.
 */
export function useTyping(
  channel: string | null,
  sendTyping: () => Promise<unknown>,
): { typing: string[]; notifyTyping: () => void } {
  const rt = useRealtime();
  const [typingMap, setTypingMap] = useState<Record<string, number>>({});
  const lastSentRef = useRef(0);
  const personal = rt ? userChannel(rt.memberId) : null;

  const onEvent = useCallback(
    (data: unknown) => {
      const d = data as { type?: string; memberId?: string; channel?: string } | null;
      if (!rt || !d || d.type !== "typing" || !d.memberId) return;
      if (d.memberId === rt.memberId) return;
      if (d.channel && channel && d.channel !== channel) return;
      setTypingMap((prev) => ({ ...prev, [d.memberId!]: Date.now() }));
    },
    [rt, channel],
  );

  useChannel(channel, onEvent);
  useChannel(personal, onEvent);

  useEffect(() => {
    const interval = setInterval(() => {
      const cutoff = Date.now() - TYPING_TTL;
      setTypingMap((prev) => {
        let changed = false;
        const next: Record<string, number> = {};
        for (const [id, ts] of Object.entries(prev)) {
          if (ts >= cutoff) next[id] = ts;
          else changed = true;
        }
        return changed ? next : prev;
      });
    }, 1000);
    return () => clearInterval(interval);
  }, []);

  const notifyTyping = useCallback(() => {
    if (!channel) return;
    const now = Date.now();
    if (now - lastSentRef.current < 1500) return;
    lastSentRef.current = now;
    void sendTyping().catch(() => {});
  }, [channel, sendTyping]);

  return { typing: Object.keys(typingMap), notifyTyping };
}
