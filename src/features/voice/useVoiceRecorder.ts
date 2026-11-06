import { useCallback, useEffect, useRef, useState } from "react";
import { Alert, Linking } from "react-native";
import {
  RecordingPresets,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioRecorder,
  useAudioRecorderState,
} from "expo-audio";
import * as Haptics from "expo-haptics";
import type { LocalFile } from "@/features/thread/useThread";

/** Same cap as the web panel (10 minutes). */
export const MAX_VOICE_MS = 10 * 60 * 1000;
/** Shorter than this is a slip of the finger, not a message. */
const MIN_VOICE_MS = 800;

/** Voice notes: mono, 32 kbps AAC — small files, clear speech. */
const VOICE_PRESET = {
  ...RecordingPresets.HIGH_QUALITY,
  numberOfChannels: 1,
  bitRate: 32_000,
  sampleRate: 44_100,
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

export type VoiceRecorder = {
  recording: boolean;
  /** Milliseconds recorded so far (live while recording). */
  elapsedMs: number;
  /** Hold started: ask permission, prepare, record. Resolves false if it could not start. */
  start: () => Promise<boolean>;
  /** Finger lifted: stop and hand back the file (null if too short or failed). */
  finish: () => Promise<LocalFile | null>;
  /** Slid to cancel: stop and throw the recording away. */
  cancel: () => Promise<void>;
};

/**
 * Hold-to-record voice notes. `onLimit` fires when the 10-minute cap is hit so
 * the Composer can send what was recorded, exactly as if the finger lifted.
 */
export function useVoiceRecorder(opts: { onLimit?: () => void } = {}): VoiceRecorder {
  const recorder = useAudioRecorder(VOICE_PRESET);
  const state = useAudioRecorderState(recorder, 200);
  const [recording, setRecording] = useState(false);
  const startedAtRef = useRef<number | null>(null);
  const busyRef = useRef(false);
  const limitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onLimitRef = useRef(opts.onLimit);
  useEffect(() => {
    onLimitRef.current = opts.onLimit;
  });

  const clearLimitTimer = () => {
    if (limitTimerRef.current) {
      clearTimeout(limitTimerRef.current);
      limitTimerRef.current = null;
    }
  };
  useEffect(() => clearLimitTimer, []);

  const start = useCallback(async (): Promise<boolean> => {
    if (busyRef.current || startedAtRef.current) return false;
    busyRef.current = true;
    try {
      const perm = await requestRecordingPermissionsAsync();
      if (!perm.granted) {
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
      recorder.record();
      startedAtRef.current = Date.now();
      setRecording(true);
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
      clearLimitTimer();
      limitTimerRef.current = setTimeout(() => onLimitRef.current?.(), MAX_VOICE_MS);
      return true;
    } catch (err) {
      console.warn("[voice] could not start recording:", err instanceof Error ? err.message : err);
      await restorePlaybackMode();
      return false;
    } finally {
      busyRef.current = false;
    }
  }, [recorder]);

  const stopInternal = useCallback(async (): Promise<{ uri: string | null; ms: number }> => {
    clearLimitTimer();
    const ms = startedAtRef.current ? Date.now() - startedAtRef.current : 0;
    startedAtRef.current = null;
    setRecording(false);
    try {
      await recorder.stop();
    } catch {
      // Already stopped (interrupted by a phone call, etc.) — fall through.
    }
    await restorePlaybackMode();
    return { uri: recorder.uri, ms };
  }, [recorder]);

  const finish = useCallback(async (): Promise<LocalFile | null> => {
    if (!startedAtRef.current) return null;
    const { uri, ms } = await stopInternal();
    if (!uri || ms < MIN_VOICE_MS) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
      return null;
    }
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    return {
      uri,
      name: voiceFileName(new Date()),
      mimeType: "audio/mp4",
      size: null,
      isImage: false,
    };
  }, [stopInternal]);

  const cancel = useCallback(async () => {
    if (!startedAtRef.current) return;
    await stopInternal();
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
  }, [stopInternal]);

  return {
    recording,
    elapsedMs: recording ? state.durationMillis : 0,
    start,
    finish,
    cancel,
  };
}
