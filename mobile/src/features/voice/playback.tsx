import { createContext, useCallback, useContext, useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import {
  clearPreloadedSource,
  preload,
  setAudioModeAsync,
  useAudioPlayer,
  type AudioPlayer,
  type AudioStatus,
} from "expo-audio";
import { voiceMemory } from "./voice-memory";

/**
 * One audio player for the whole app, WhatsApp/Telegram style: starting a note
 * stops the last one, a finished note rolls into the next one in the chat, and
 * a long chat with many notes costs one native player, not one per bubble.
 *
 * Progress lives in a small external store. A bubble subscribes to its own URL
 * and gets a constant "idle" snapshot unless it is the loaded note, so a tick
 * re-renders exactly one bubble, never the thread.
 */
export type TrackState = {
  /** This note is the loaded one (playing or paused). */
  current: boolean;
  /** The person asked for sound (stays true while it buffers). */
  playing: boolean;
  /** Asked to play but no sound yet. */
  loading: boolean;
  /** Seconds. */
  position: number;
  duration: number;
  error: string | null;
};

const IDLE: TrackState = { current: false, playing: false, loading: false, position: 0, duration: 0, error: null };

export type VoiceMeta = {
  threadId: string;
  threadTitle: string;
  isGroup: boolean;
  messageId: string;
  senderName: string;
};

export type ActiveTrack = TrackState & {
  url: string;
  ended: boolean;
  meta: VoiceMeta | null;
};

export type QueueItem = { url: string; durationMs?: number | null; meta?: VoiceMeta };

type Queue = { items: () => QueueItem[] };

export type VoiceActions = {
  /** Play, pause, or replay from the start. */
  toggle: (url: string, durationMs?: number | null) => void;
  /** Jump to a fraction (0–1) of the note. Loads it paused if it is not the current one. */
  seek: (url: string, fraction: number, durationMs?: number | null) => void;
  setRate: (rate: number) => void;
  /** Silence and unload (recording starts, mini-player closed). */
  stop: () => void;
  /** The chat on screen hands over its notes, oldest first, so one can roll into the next. */
  registerQueue: (queue: Queue) => () => void;
};

class Engine {
  player: AudioPlayer | null = null;
  url: string | null = null;
  snap: TrackState = IDLE;
  activeSnap: ActiveTrack | null = null;
  private meta: VoiceMeta | null = null;
  private activeQueue: QueueItem[] = [];
  private want = false;
  private ended = false;
  private loaded = false;
  private pendingFraction: number | null = null;
  private queues: Queue[] = [];
  private preloaded: string | null = null;
  private listeners = new Set<() => void>();

  attach = (player: AudioPlayer) => {
    this.player = player;
    const sub = player.addListener("playbackStatusUpdate", this.onStatus);
    return () => {
      sub.remove();
      if (this.player === player) this.player = null;
    };
  };

  subscribe = (l: () => void) => {
    this.listeners.add(l);
    return () => {
      this.listeners.delete(l);
    };
  };

  private syncActive() {
    this.activeSnap = this.url ? { ...this.snap, url: this.url, ended: this.ended, meta: this.meta } : null;
  }

  private set(next: Partial<TrackState>) {
    const merged = { ...this.snap, ...next };
    const s = this.snap;
    const activeEndedChanged = this.activeSnap ? this.activeSnap.ended !== this.ended : false;
    if (
      !activeEndedChanged &&
      merged.playing === s.playing &&
      merged.loading === s.loading &&
      merged.position === s.position &&
      merged.duration === s.duration &&
      merged.error === s.error
    ) {
      return;
    }
    this.snap = merged;
    this.syncActive();
    for (const l of this.listeners) l();
  }

  private findInQueues(url: string): { items: QueueItem[]; item: QueueItem } | null {
    for (let i = this.queues.length - 1; i >= 0; i--) {
      const items = this.queues[i].items();
      const item = items.find((it) => it.url === url);
      if (item) return { items, item };
    }
    const fallback = this.activeQueue.find((it) => it.url === url);
    return fallback ? { items: this.activeQueue, item: fallback } : null;
  }

  private load(url: string, durationMs?: number | null) {
    const player = this.player;
    if (!player) return;
    const found = this.findInQueues(url);
    if (found) {
      this.activeQueue = found.items;
      this.meta = found.item.meta ?? null;
    } else {
      this.activeQueue = [];
      this.meta = null;
    }
    this.url = url;
    this.want = false;
    this.ended = false;
    this.loaded = false;
    this.pendingFraction = null;
    const known = durationMs ?? found?.item.durationMs ?? voiceMemory.duration(url);
    this.snap = { ...IDLE, current: true, duration: known ? known / 1000 : 0 };
    this.syncActive();
    if (this.preloaded === url) this.preloaded = null;
    player.replace({ uri: url });
    player.setPlaybackRate(voiceMemory.rate(), "high");
    for (const l of this.listeners) l();
  }

  private start() {
    const player = this.player;
    const url = this.url;
    if (!player || !url) return;
    this.want = true;
    voiceMemory.markPlayed(url);
    if (this.ended) {
      this.ended = false;
      void player.seekTo(0, 0, 0).then(() => {
        if (this.want && this.url === url) player.play();
      });
    } else {
      player.play();
    }
    this.set({ playing: true, loading: !this.loaded, error: null });
    this.preloadNext();
  }

  private nextOf(url: string): QueueItem | null {
    const found = this.findInQueues(url);
    if (!found) return null;
    const at = found.items.findIndex((it) => it.url === url);
    return at >= 0 ? (found.items[at + 1] ?? null) : null;
  }

  private preloadNext() {
    if (!this.url) return;
    const next = this.nextOf(this.url);
    if (!next || !/^https?:/i.test(next.url) || this.preloaded === next.url) return;
    if (this.preloaded) void clearPreloadedSource({ uri: this.preloaded }).catch(() => {});
    this.preloaded = next.url;
    void preload({ uri: next.url }).catch(() => {});
  }

  onStatus = (s: AudioStatus) => {
    const player = this.player;
    if (!player || !this.url) return;
    const duration = Number.isFinite(s.duration) && s.duration > 0 ? s.duration : this.snap.duration;
    if (s.duration > 0 && Number.isFinite(s.duration)) voiceMemory.setDuration(this.url, s.duration * 1000);
    if (s.isLoaded) this.loaded = true;

    if (s.didJustFinish) {
      this.want = false;
      this.ended = true;
      this.set({ playing: false, loading: false, position: 0, duration });
      const next = this.nextOf(this.url);
      if (next) {
        this.load(next.url, next.durationMs);
        this.start();
      }
      return;
    }

    if (this.loaded && this.pendingFraction != null && duration > 0) {
      const at = this.pendingFraction * duration;
      this.pendingFraction = null;
      void player.seekTo(at, 0, 0);
      this.set({ position: at, duration });
      return;
    }

    const error = s.error ?? null;
    if (error) this.want = false;
    this.set({
      playing: this.want,
      loading: this.want && (!this.loaded || s.isBuffering),
      position: this.ended ? 0 : Math.min(duration || Infinity, s.currentTime || 0),
      duration,
      error,
    });
  };

  toggle = (url: string, durationMs?: number | null) => {
    if (!this.player) return;
    if (this.url !== url || this.snap.error) {
      this.load(url, durationMs);
      this.start();
      return;
    }
    if (this.want) {
      this.want = false;
      this.player.pause();
      this.set({ playing: false, loading: false });
      return;
    }
    this.start();
  };

  seek = (url: string, fraction: number, durationMs?: number | null) => {
    const player = this.player;
    if (!player) return;
    const f = Math.min(1, Math.max(0, fraction));
    if (this.url !== url) {
      this.load(url, durationMs);
      this.pendingFraction = f;
      this.set({ position: f * this.snap.duration });
      return;
    }
    this.ended = false;
    if (this.loaded && this.snap.duration > 0) {
      const at = f * this.snap.duration;
      void player.seekTo(at, 0, 0);
      this.set({ position: at });
    } else {
      this.pendingFraction = f;
    }
  };

  setRate = (rate: number) => {
    voiceMemory.setRate(rate);
    this.player?.setPlaybackRate(rate, "high");
  };

  stop = () => {
    this.want = false;
    this.ended = false;
    this.pendingFraction = null;
    if (this.url) this.player?.pause();
    this.url = null;
    this.meta = null;
    this.activeQueue = [];
    this.snap = IDLE;
    this.activeSnap = null;
    for (const l of this.listeners) l();
  };

  registerQueue = (queue: Queue) => {
    this.queues.push(queue);
    return () => {
      // Keep a snapshot of the chat's remaining voice notes so playback and
      // auto-advance continue smoothly after leaving the chat.
      if (this.url) {
        const items = queue.items();
        if (items.some((it) => it.url === this.url)) this.activeQueue = items;
      }
      this.queues = this.queues.filter((q) => q !== queue);
    };
  };
}

const ActionsCtx = createContext<VoiceActions | null>(null);
const EngineCtx = createContext<Engine | null>(null);

export function VoicePlaybackProvider({ children }: { children: ReactNode }) {
  const player = useAudioPlayer(null, { updateInterval: 100 });
  const [engine] = useState(() => new Engine());
  const [actions] = useState<VoiceActions>(() => ({
    toggle: engine.toggle,
    seek: engine.seek,
    setRate: engine.setRate,
    stop: engine.stop,
    registerQueue: engine.registerQueue,
  }));

  useEffect(() => engine.attach(player), [engine, player]);

  useEffect(() => {
    // Silent switch must not mute a voice note the person asked to hear.
    void setAudioModeAsync({ playsInSilentMode: true, allowsRecording: false }).catch(() => {});
  }, []);

  return (
    <EngineCtx.Provider value={engine}>
      <ActionsCtx.Provider value={actions}>{children}</ActionsCtx.Provider>
    </EngineCtx.Provider>
  );
}

const noopSubscribe = () => () => {};
const idle = () => IDLE;
const noActive = () => null;
const alwaysFalse = () => false;

/** Live state of one note. Constant (no re-render) while another note plays. */
export function useVoiceTrack(url: string): TrackState {
  const engine = useContext(EngineCtx);
  const get = useCallback(() => (engine && engine.url === url ? engine.snap : IDLE), [engine, url]);
  return useSyncExternalStore(engine ? engine.subscribe : noopSubscribe, engine ? get : idle, engine ? get : idle);
}

/** Currently loaded voice note across the whole app (used by the top mini-player). */
export function useActiveVoiceTrack(): ActiveTrack | null {
  const engine = useContext(EngineCtx);
  const get = useCallback(() => (engine ? engine.activeSnap : null), [engine]);
  return useSyncExternalStore(engine ? engine.subscribe : noopSubscribe, engine ? get : noActive, engine ? get : noActive);
}

/**
 * Boolean-only subscription for whether the global mini-player bar is visible
 * on the current screen. Only re-renders when visibility flips, never on ticks.
 */
export function useVoiceBarVisible(currentThreadId?: string | null): boolean {
  const engine = useContext(EngineCtx);
  const get = useCallback(() => {
    const active = engine?.activeSnap;
    if (!active || active.ended) return false;
    if (currentThreadId && active.meta?.threadId === currentThreadId) return false;
    return true;
  }, [engine, currentThreadId]);
  return useSyncExternalStore(engine ? engine.subscribe : noopSubscribe, engine ? get : alwaysFalse, engine ? get : alwaysFalse);
}

export function useVoiceActions(): VoiceActions | null {
  return useContext(ActionsCtx);
}
