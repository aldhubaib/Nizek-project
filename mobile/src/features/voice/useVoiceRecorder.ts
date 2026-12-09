import { useCallback, useEffect, useRef, useState } from "react";
import { Alert, AppState, Linking } from "react-native";
import {
  RecordingPresets,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioRecorder,
} from "expo-audio";
import { File } from "expo-file-system";
import * as Haptics from "expo-haptics";
import type { LocalFile } from "@/features/thread/useThread";
import { meteringToLevel, summarizeLevels } from "./waveform";

/** Same cap as the web panel (10 minutes). */
export const MAX_VOICE_MS = 10 * 60 * 1000;
/** Shorter than this is a slip of the finger, not a message. */
const MIN_VOICE_MS = 1000;
/** One level sample per tick: drives the live bars and the stored waveform. */
const TICK_MS = 80;
/** Live bars kept for the recording strip. */
export const LIVE_BARS = 64;

/** Voice notes: mono, 32 kbps AAC — small files, clear speech. */
const VOICE_PRESET = {
  ...RecordingPresets.HIGH_QUALITY,
  numberOfChannels: 1,
  bitRate: 32_000,
  sampleRate: 44_100,
  isMeteringEnabled: true,
};

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

/**
 * File name the web panel recognises as a voice note (it checks for the
 * "Voice message" prefix and an audio type) so it shows its own player.
 */
function voiceFileName(d: Date): string {
  return `Voice message ${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}.${pad(d.getMinutes())}.${pad(d.getSeconds())}.m4a`;
}

async function restorePlaybackMode() {
  try {
    await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true });
  } catch {}
}

export type RecorderPhase = "idle" | "starting" | "recording" | "paused";

export type LiveSnapshot = { elapsedMs: number; levels: number[] };

/** Ticks for the recording strip, read outside React state so the Composer never re-renders per tick. */
export type LiveFeed = {
  subscribe: (listener: () => void) => () => void;
  get: () => LiveSnapshot;
};

export type VoiceRecorder = {
  phase: RecorderPhase;
  /** Tapped the mic: ask permission, prepare, record. Resolves false if it could not start. */
  start: () => Promise<boolean>;
  pause: () => void;
  resume: () => void;
  /** Send: stop and hand back the file (null if too short or failed). */
  finish: () => Promise<LocalFile | null>;
  /** Trash: stop and throw the recording away. */
  cancel: () => Promise<void>;
  live: LiveFeed;
};

const EMPTY: LiveSnapshot = { elapsedMs: 0, levels: [] };

/**
 * Tap-to-record voice notes (Telegram's locked mode as the only mode): tap the
 * mic, talk, pause and resume as needed, then send or trash. `onLimit` fires at
 * the 10-minute cap so the Composer sends what was recorded.
 */
export function useVoiceRecorder(opts: { onLimit?: () => void } = {}): VoiceRecorder {
  const recorder = useAudioRecorder(VOICE_PRESET);
  const [phase, setPhase] = useState<RecorderPhase>("idle");
  const phaseRef = useRef<RecorderPhase>("idle");
  // Each start is a session; trash or send during "starting" ends it before it records.
  const sessionRef = useRef(0);
  const segmentStartRef = useRef<number | null>(null);
  const accumulatedRef = useRef(0);
  const samplesRef = useRef<number[]>([]);
  const tickRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const liveRef = useRef<LiveSnapshot>(EMPTY);
  const listenersRef = useRef(new Set<() => void>());
  const onLimitRef = useRef(opts.onLimit);
  useEffect(() => {
    onLimitRef.current = opts.onLimit;
  });

  const go = useCallback((next: RecorderPhase) => {
    phaseRef.current = next;
    setPhase(next);
  }, []);

  const elapsed = useCallback(
    () => accumulatedRef.current + (segmentStartRef.current != null ? Date.now() - segmentStartRef.current : 0),
    [],
  );

  const publish = useCallback((snap: LiveSnapshot) => {
    liveRef.current = snap;
    for (const l of listenersRef.current) l();
  }, []);

  const stopTicking = useCallback(() => {
    if (tickRef.current) {
      clearInterval(tickRef.current);
      tickRef.current = null;
    }
  }, []);

  const startTicking = useCallback(() => {
    stopTicking();
    tickRef.current = setInterval(() => {
      if (phaseRef.current !== "recording") return;
      let level = 0;
      try {
        level = meteringToLevel(recorder.getStatus().metering);
      } catch {}
      samplesRef.current.push(level);
      const ms = elapsed();
      const prev = liveRef.current.levels;
      const levels = prev.length >= LIVE_BARS ? [...prev.slice(prev.length - LIVE_BARS + 1), level] : [...prev, level];
      publish({ elapsedMs: ms, levels });
      if (ms >= MAX_VOICE_MS) onLimitRef.current?.();
    }, TICK_MS);
  }, [recorder, publish, elapsed, stopTicking]);

  useEffect(() => stopTicking, [stopTicking]);

  const reset = useCallback(() => {
    stopTicking();
    segmentStartRef.current = null;
    accumulatedRef.current = 0;
    samplesRef.current = [];
    publish(EMPTY);
    go("idle");
  }, [go, publish, stopTicking]);

  const start = useCallback(async (): Promise<boolean> => {
    if (phaseRef.current !== "idle") return false;
    const session = ++sessionRef.current;
    go("starting");
    publish(EMPTY);
    const stale = () => sessionRef.current !== session;
    try {
      const perm = await requestRecordingPermissionsAsync();
      if (stale()) return false;
      if (!perm.granted) {
        go("idle");
        Alert.alert("Microphone is off", "Allow microphone access to record voice messages.", [
          { text: "Not now", style: "cancel" },
          { text: "Open Settings", onPress: () => void Linking.openSettings().catch(() => {}) },
        ]);
        return false;
      }
      await setAudioModeAsync({
        allowsRecording: true,
        playsInSilentMode: true,
        shouldRouteThroughEarpiece: false,
      });
      await recorder.prepareToRecordAsync();
      if (stale()) {
        await restorePlaybackMode();
        return false;
      }
      recorder.record();
      samplesRef.current = [];
      accumulatedRef.current = 0;
      segmentStartRef.current = Date.now();
      go("recording");
      startTicking();
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
      return true;
    } catch (err) {
      console.warn("[voice] could not start recording:", err instanceof Error ? err.message : err);
      if (!stale()) reset();
      await restorePlaybackMode();
      return false;
    }
  }, [recorder, go, publish, reset, startTicking]);

  const pause = useCallback(() => {
    if (phaseRef.current !== "recording") return;
    try {
      recorder.pause();
    } catch {}
    if (segmentStartRef.current != null) accumulatedRef.current += Date.now() - segmentStartRef.current;
    segmentStartRef.current = null;
    go("paused");
    publish({ ...liveRef.current, elapsedMs: accumulatedRef.current });
    void Haptics.selectionAsync().catch(() => {});
  }, [recorder, go, publish]);

  const resume = useCallback(() => {
    if (phaseRef.current !== "paused") return;
    try {
      recorder.record();
    } catch {
      return;
    }
    segmentStartRef.current = Date.now();
    go("recording");
    void Haptics.selectionAsync().catch(() => {});
  }, [recorder, go]);

  // Leaving the chat mid-recording throws it away and gives the speaker back.
  useEffect(
    () => () => {
      if (phaseRef.current === "idle") return;
      sessionRef.current += 1;
      phaseRef.current = "idle";
      try {
        void recorder.stop().catch(() => {});
      } catch {}
      void restorePlaybackMode();
    },
    [recorder],
  );

  // iOS cuts the mic when the app leaves the screen; pause so the note survives.
  useEffect(() => {
    const sub = AppState.addEventListener("change", (s) => {
      if (s !== "active") pause();
    });
    return () => sub.remove();
  }, [pause]);

  const stopInternal = useCallback(async (): Promise<{ uri: string | null; ms: number; levels: number[] }> => {
    sessionRef.current += 1;
    const ms = elapsed();
    const levels = samplesRef.current;
    const wasStarting = phaseRef.current === "starting";
    reset();
    if (wasStarting) return { uri: null, ms: 0, levels };
    try {
      await recorder.stop();
    } catch {
      // Already stopped (interrupted by a phone call, etc.) — fall through.
    }
    await restorePlaybackMode();
    return { uri: recorder.uri, ms, levels };
  }, [recorder, reset, elapsed]);

  const finish = useCallback(async (): Promise<LocalFile | null> => {
    if (phaseRef.current === "idle") return null;
    const { uri, ms, levels } = await stopInternal();
    if (!uri || ms < MIN_VOICE_MS) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
      return null;
    }
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    let size: number | null = null;
    try {
      const s = new File(uri).size;
      if (s > 0) size = s;
    } catch {}
    return {
      uri,
      name: voiceFileName(new Date()),
      mimeType: "audio/mp4",
      size,
      isImage: false,
      durationMs: Math.round(ms),
      waveform: summarizeLevels(levels),
    };
  }, [stopInternal]);

  const cancel = useCallback(async () => {
    if (phaseRef.current === "idle") return;
    await stopInternal();
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
  }, [stopInternal]);

  const [live] = useState<LiveFeed>(() => ({
    subscribe: (listener) => {
      listenersRef.current.add(listener);
      return () => {
        listenersRef.current.delete(listener);
      };
    },
    get: () => liveRef.current,
  }));

  return { phase, start, pause, resume, finish, cancel, live };
}
