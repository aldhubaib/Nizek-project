import { useCallback, useSyncExternalStore } from "react";
import { File, Paths } from "expo-file-system";

/**
 * What this phone remembers about voice notes across launches: which ones were
 * listened to (the unplayed dot), lengths learned by playing or probing, and
 * the chosen speed. One small JSON file; keys are attachment URLs.
 */
type Saved = {
  v: 1;
  /** Notes sent before this moment count as heard, so an upgrade does not dot every old note. */
  since: number;
  played: string[];
  durations: Record<string, number>;
  rate: number;
};

const MAX_KEYS = 3000;
export const VOICE_RATES = [1, 1.5, 2] as const;

const file = new File(Paths.document, "voice-notes.json");

function load(): Saved {
  try {
    if (file.exists) {
      const raw = JSON.parse(file.textSync()) as Partial<Saved>;
      if (raw && raw.v === 1) {
        return {
          v: 1,
          since: typeof raw.since === "number" ? raw.since : Date.now(),
          played: Array.isArray(raw.played) ? raw.played : [],
          durations: raw.durations && typeof raw.durations === "object" ? raw.durations : {},
          rate: VOICE_RATES.includes(raw.rate as (typeof VOICE_RATES)[number]) ? (raw.rate as number) : 1,
        };
      }
    }
  } catch {
    // Unreadable file: start over.
  }
  return { v: 1, since: Date.now(), played: [], durations: {}, rate: 1 };
}

let state: Saved | null = null;
let playedSet = new Set<string>();
const listeners = new Set<() => void>();
let saveTimer: ReturnType<typeof setTimeout> | null = null;

function current(): Saved {
  if (!state) {
    state = load();
    playedSet = new Set(state.played);
    scheduleSave();
  }
  return state;
}

function scheduleSave() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    const s = current();
    const played = [...playedSet].slice(-MAX_KEYS);
    const durationKeys = Object.keys(s.durations);
    const durations =
      durationKeys.length > MAX_KEYS
        ? Object.fromEntries(durationKeys.slice(-MAX_KEYS).map((k) => [k, s.durations[k]]))
        : s.durations;
    state = { ...s, played, durations };
    try {
      file.write(JSON.stringify(state)).catch(() => {});
    } catch {}
  }, 1000);
}

function emit() {
  for (const l of listeners) l();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export const voiceMemory = {
  isPlayed(url: string, sentAt?: string | null): boolean {
    const s = current();
    if (playedSet.has(url)) return true;
    if (sentAt) {
      const t = Date.parse(sentAt);
      if (Number.isFinite(t) && t < s.since) return true;
    }
    return false;
  },
  markPlayed(url: string) {
    current();
    if (playedSet.has(url)) return;
    playedSet.add(url);
    scheduleSave();
    emit();
  },
  duration(url: string): number | null {
    return current().durations[url] ?? null;
  },
  setDuration(url: string, ms: number) {
    const s = current();
    if (!(ms > 0) || s.durations[url] === Math.round(ms)) return;
    state = { ...s, durations: { ...s.durations, [url]: Math.round(ms) } };
    scheduleSave();
    emit();
  },
  rate(): number {
    return current().rate;
  },
  setRate(rate: number) {
    const s = current();
    if (s.rate === rate) return;
    state = { ...s, rate };
    scheduleSave();
    emit();
  },
};

export function usePlayed(url: string, sentAt?: string | null): boolean {
  const get = useCallback(() => voiceMemory.isPlayed(url, sentAt), [url, sentAt]);
  return useSyncExternalStore(subscribe, get, get);
}

export function useKnownDuration(url: string): number | null {
  const get = useCallback(() => voiceMemory.duration(url), [url]);
  return useSyncExternalStore(subscribe, get, get);
}

export function useVoiceRate(): number {
  return useSyncExternalStore(subscribe, voiceMemory.rate, voiceMemory.rate);
}
