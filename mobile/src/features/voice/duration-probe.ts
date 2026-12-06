import { createAudioPlayer } from "expo-audio";
import { voiceMemory } from "./voice-memory";

/**
 * Older notes (and ones recorded on the web) arrive without a length. Load
 * them one at a time, without playing, just long enough to read the duration.
 * Loading does not touch the audio session, so music elsewhere keeps playing.
 */
const TIMEOUT_MS = 8000;

const queue: string[] = [];
const seen = new Set<string>();
let running = false;

export function probeDuration(url: string) {
  if (seen.has(url) || voiceMemory.duration(url) != null) return;
  seen.add(url);
  queue.push(url);
  pump();
}

function pump() {
  if (running) return;
  const url = queue.shift();
  if (!url) return;
  running = true;
  let done = false;
  const player = createAudioPlayer({ uri: url }, { updateInterval: 500 });
  const finish = (seconds: number | null) => {
    if (done) return;
    done = true;
    clearTimeout(timer);
    sub.remove();
    try {
      player.release();
    } catch {}
    if (seconds && seconds > 0) voiceMemory.setDuration(url, seconds * 1000);
    running = false;
    pump();
  };
  const sub = player.addListener("playbackStatusUpdate", (s) => {
    if (s.error) finish(null);
    else if (s.isLoaded && s.duration > 0 && Number.isFinite(s.duration)) finish(s.duration);
  });
  const timer = setTimeout(() => finish(null), TIMEOUT_MS);
}
