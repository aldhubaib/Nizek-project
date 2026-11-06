import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { setAudioModeAsync, useAudioPlayer, useAudioPlayerStatus } from "expo-audio";

/**
 * One audio player for the whole app. Voice notes behave like WhatsApp's:
 * starting one stops whatever was playing, and a long chat with many notes
 * costs one native player, not one per bubble.
 */
export type VoicePlayback = {
  /** The note that is loaded right now (playing or paused), by URL. */
  currentUri: string | null;
  playing: boolean;
  /** Seconds. Zero while nothing is loaded. */
  position: number;
  duration: number;
  error: string | null;
  toggle: (uri: string) => void;
  seek: (uri: string, seconds: number) => void;
};

const Ctx = createContext<VoicePlayback | null>(null);

export function VoicePlaybackProvider({ children }: { children: ReactNode }) {
  const player = useAudioPlayer(null, { updateInterval: 250 });
  const status = useAudioPlayerStatus(player);
  const [currentUri, setCurrentUri] = useState<string | null>(null);

  useEffect(() => {
    // Silent switch must not mute a voice note the person asked to hear.
    void setAudioModeAsync({ playsInSilentMode: true, allowsRecording: false }).catch(() => {});
  }, []);

  const toggle = useCallback(
    (uri: string) => {
      if (currentUri !== uri) {
        setCurrentUri(uri);
        player.replace({ uri });
        player.play();
        return;
      }
      if (status.playing) {
        player.pause();
        return;
      }
      const atEnd =
        status.didJustFinish || (status.duration > 0 && status.currentTime >= status.duration - 0.05);
      if (atEnd) {
        void player.seekTo(0).then(() => player.play());
      } else {
        player.play();
      }
    },
    [player, currentUri, status.playing, status.didJustFinish, status.duration, status.currentTime],
  );

  const seek = useCallback(
    (uri: string, seconds: number) => {
      if (currentUri !== uri) {
        setCurrentUri(uri);
        player.replace({ uri });
      }
      void player.seekTo(Math.max(0, seconds));
    },
    [player, currentUri],
  );

  const value = useMemo<VoicePlayback>(
    () => ({
      currentUri,
      playing: status.playing,
      position: status.didJustFinish ? 0 : status.currentTime || 0,
      duration: Number.isFinite(status.duration) ? status.duration : 0,
      error: status.error ?? null,
      toggle,
      seek,
    }),
    [currentUri, status.playing, status.currentTime, status.duration, status.didJustFinish, status.error, toggle, seek],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useVoicePlayback(): VoicePlayback | null {
  return useContext(Ctx);
}
