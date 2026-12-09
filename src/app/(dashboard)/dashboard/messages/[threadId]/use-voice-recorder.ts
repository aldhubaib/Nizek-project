"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { MAX_VOICE_NOTE_MS, VOICE_NOTE_BITS_PER_SECOND } from "@/lib/message-limits";
import type { VoiceMeta } from "@/lib/message-outbox";
import { summarizeVoiceLevels } from "@/lib/voice-note-meta";

// AAC first: iPhones cannot decode WebM/Opus, so a note recorded in Chrome or
// Safari as AAC plays everywhere. Firefox has no AAC encoder and falls back.
const VOICE_MIME_TYPES = ["audio/mp4;codecs=mp4a.40.2", "audio/webm;codecs=opus", "audio/webm", "audio/mp4"];

function peakLevel(analyser: AnalyserNode, buf: Uint8Array<ArrayBuffer>): number {
  analyser.getByteTimeDomainData(buf);
  let peak = 0;
  for (let i = 0; i < buf.length; i++) {
    const v = Math.abs(buf[i] - 128) / 128;
    if (v > peak) peak = v;
  }
  return Math.min(1, peak * 2.5);
}

/**
 * WhatsApp-style hold-to-record voice notes. Owns the MediaRecorder, the
 * elapsed timer, the AnalyserNode that feeds the live waveform, and the
 * pointer tracking for hold + slide-to-cancel.
 *
 * `onSend` receives the finished audio File; the caller decides how to deliver
 * it (normally by enqueuing it on the outbox as an attachment).
 */
export function useVoiceRecorder({ onSend }: { onSend: (file: File, voice?: VoiceMeta) => void }) {
  const [recording, setRecording] = useState(false);
  const [recordPaused, setRecordPaused] = useState(false);
  const [recordSecs, setRecordSecs] = useState(0);
  const [recordError, setRecordError] = useState<string | null>(null);
  const [holdRecording, setHoldRecording] = useState(false);
  const [slideCancelArmed, setSlideCancelArmed] = useState(false);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const recordChunksRef = useRef<Blob[]>([]);
  const recordTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const discardRecordingRef = useRef(false);
  const recordStartedAtRef = useRef(0);
  const recordAccumulatedRef = useRef(0);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const recordPausedRef = useRef(false);
  const levelsRef = useRef<number[]>([]);
  const holdStartXRef = useRef<number | null>(null);
  /** Set when pointer-up happens before MediaRecorder is ready. */
  const holdEndedRef = useRef<{ ended: boolean; cancel: boolean }>({
    ended: false,
    cancel: false,
  });

  const onSendRef = useRef(onSend);
  onSendRef.current = onSend;

  const cleanupRecordingResources = useCallback(() => {
    if (recordTimerRef.current) {
      clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    audioCtxRef.current?.close().catch(() => {});
    audioCtxRef.current = null;
    analyserRef.current = null;
  }, []);

  const stopRecording = useCallback((sendIt: boolean) => {
    discardRecordingRef.current = !sendIt;
    try {
      if (recorderRef.current?.state === "paused") recorderRef.current.resume();
      recorderRef.current?.stop();
    } catch {}
    recorderRef.current = null;
    setRecording(false);
    setRecordPaused(false);
    recordPausedRef.current = false;
  }, []);

  const startRecording = useCallback(async () => {
    if (recorderRef.current) return;
    if (typeof MediaRecorder === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setRecordError("Voice recording is not supported in this browser.");
      setTimeout(() => setRecordError(null), 4000);
      return;
    }
    holdEndedRef.current = { ended: false, cancel: false };
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      // Pointer already released while waiting for mic permission.
      if (holdEndedRef.current.ended) {
        stream.getTracks().forEach((t) => t.stop());
        setHoldRecording(false);
        return;
      }
      const mimeType = VOICE_MIME_TYPES.find((t) => MediaRecorder.isTypeSupported(t));
      // Speech-grade bitrate: a 10-minute note stays a few MB instead of the
      // browser default (often 128 kbps+), which made long notes fail upload.
      const recOptions: MediaRecorderOptions = {
        audioBitsPerSecond: VOICE_NOTE_BITS_PER_SECOND,
      };
      const rec = mimeType
        ? new MediaRecorder(stream, { ...recOptions, mimeType })
        : new MediaRecorder(stream, recOptions);
      recordChunksRef.current = [];
      discardRecordingRef.current = false;
      recordAccumulatedRef.current = 0;
      recordPausedRef.current = false;
      levelsRef.current = [];
      setRecordPaused(false);
      rec.ondataavailable = (e) => {
        if (e.data.size > 0) recordChunksRef.current.push(e.data);
      };
      rec.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const durationMs =
          recordAccumulatedRef.current +
          (recordStartedAtRef.current ? Date.now() - recordStartedAtRef.current : 0);
        const voice: VoiceMeta = { durationMs, waveform: summarizeVoiceLevels(levelsRef.current) };
        cleanupRecordingResources();
        if (!discardRecordingRef.current && durationMs >= 1000 && recordChunksRef.current.length > 0) {
          const type = rec.mimeType || mimeType || "audio/webm";
          const ext = type.includes("mp4") ? "m4a" : type.includes("ogg") ? "ogg" : "webm";
          const stamp = new Date();
          const name = `Voice message ${stamp.toLocaleDateString()} ${stamp
            .toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
            .replace(/:/g, ".")}.${ext}`;
          const file = new File([new Blob(recordChunksRef.current, { type })], name, { type });
          onSendRef.current(file, voice);
        }
        recordChunksRef.current = [];
      };
      try {
        const AC =
          window.AudioContext ??
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        const ctx = new AC();
        const src = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        src.connect(analyser);
        audioCtxRef.current = ctx;
        analyserRef.current = analyser;
      } catch {}
      recorderRef.current = rec;
      rec.start(250);
      recordStartedAtRef.current = Date.now();
      setRecordSecs(0);
      setRecording(true);
      const levelBuf = analyserRef.current ? new Uint8Array(analyserRef.current.fftSize) : null;
      recordTimerRef.current = setInterval(() => {
        if (analyserRef.current && levelBuf && !recordPausedRef.current) {
          levelsRef.current.push(peakLevel(analyserRef.current, levelBuf));
        }
        const running = recordStartedAtRef.current
          ? Date.now() - recordStartedAtRef.current
          : 0;
        const elapsedMs = recordAccumulatedRef.current + running;
        setRecordSecs(Math.floor(elapsedMs / 1000));
        // Hard cap: stop and SEND what was recorded rather than let a note grow
        // past what the upload path can reliably carry from a phone.
        if (elapsedMs >= MAX_VOICE_NOTE_MS && recorderRef.current === rec) {
          stopRecording(true);
          setRecordError(
            `Voice messages stop at ${Math.round(MAX_VOICE_NOTE_MS / 60_000)} minutes — this one was sent.`,
          );
          setTimeout(() => setRecordError(null), 5000);
        }
      }, 250);
      if (holdEndedRef.current.ended) {
        stopRecording(!holdEndedRef.current.cancel);
      }
    } catch {
      setHoldRecording(false);
      setRecordError(
        "Microphone access was denied. Allow it in your browser settings to send voice messages.",
      );
      setTimeout(() => setRecordError(null), 5000);
    }
  }, [cleanupRecordingResources, stopRecording]);

  const togglePauseRecording = useCallback(() => {
    const rec = recorderRef.current;
    if (!rec) return;
    if (rec.state === "recording") {
      rec.pause();
      recordAccumulatedRef.current += Date.now() - recordStartedAtRef.current;
      recordStartedAtRef.current = 0;
      recordPausedRef.current = true;
      setRecordPaused(true);
    } else if (rec.state === "paused") {
      rec.resume();
      recordStartedAtRef.current = Date.now();
      recordPausedRef.current = false;
      setRecordPaused(false);
    }
  }, []);

  // Hold-to-record: track pointer on window so the composer UI can swap to the
  // recording bar without losing pointerup / slide-to-cancel.
  const onMicPointerDown = useCallback(
    (e: React.PointerEvent) => {
      if (e.button !== 0) return;
      e.preventDefault();
      holdStartXRef.current = e.clientX;
      setSlideCancelArmed(false);
      setHoldRecording(true);
      let cancelled = false;
      const onMove = (ev: PointerEvent) => {
        if (holdStartXRef.current == null) return;
        const dx = ev.clientX - holdStartXRef.current;
        cancelled = dx < -80;
        setSlideCancelArmed(cancelled);
      };
      const onUp = () => {
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        window.removeEventListener("pointercancel", onUp);
        setHoldRecording(false);
        setSlideCancelArmed(false);
        holdStartXRef.current = null;
        if (recorderRef.current) {
          stopRecording(!cancelled);
        } else {
          // Mic permission / recorder still starting — finish when ready.
          holdEndedRef.current = { ended: true, cancel: cancelled };
        }
      };
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
      window.addEventListener("pointercancel", onUp);
      void startRecording();
    },
    [startRecording, stopRecording],
  );

  useEffect(() => {
    return () => {
      discardRecordingRef.current = true;
      if (recordTimerRef.current) clearInterval(recordTimerRef.current);
      audioCtxRef.current?.close().catch(() => {});
      try {
        recorderRef.current?.stop();
      } catch {}
    };
  }, []);

  return {
    recording,
    recordPaused,
    recordSecs,
    recordError,
    holdRecording,
    slideCancelArmed,
    analyserRef,
    recordPausedRef,
    startRecording,
    stopRecording,
    togglePauseRecording,
    onMicPointerDown,
  };
}
