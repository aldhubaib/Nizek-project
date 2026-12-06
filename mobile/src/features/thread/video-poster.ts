import { useEffect, useState } from "react";
import { createVideoPlayer, type VideoThumbnail } from "expo-video";

export type VideoPoster = { image: VideoThumbnail | null; duration: number | null };

const MAX_CONCURRENT = 2;
const READY_TIMEOUT_MS = 8000;
const POSTER_MAX_WIDTH = 480;

const cache = new Map<string, VideoPoster>();
const inflight = new Map<string, Promise<VideoPoster>>();
const waiting: (() => void)[] = [];
let running = 0;

function acquire(): Promise<void> {
  if (running < MAX_CONCURRENT) {
    running += 1;
    return Promise.resolve();
  }
  return new Promise((resolve) => waiting.push(resolve));
}

function release() {
  const next = waiting.shift();
  if (next) next();
  else running -= 1;
}

async function generate(url: string): Promise<VideoPoster> {
  await acquire();
  const player = createVideoPlayer(url);
  player.muted = true;
  try {
    if (player.status !== "readyToPlay") {
      await new Promise<void>((resolve) => {
        const timer = setTimeout(done, READY_TIMEOUT_MS);
        const sub = player.addListener("statusChange", ({ status }) => {
          if (status === "readyToPlay" || status === "error") done();
        });
        function done() {
          clearTimeout(timer);
          sub.remove();
          resolve();
        }
      });
    }
    const duration = player.duration > 0 ? player.duration : null;
    const [image] = await player.generateThumbnailsAsync(0, { maxWidth: POSTER_MAX_WIDTH }).catch(() => []);
    return { image: image ?? null, duration };
  } finally {
    player.release();
    release();
  }
}

function load(url: string): Promise<VideoPoster> {
  const pending = inflight.get(url);
  if (pending) return pending;
  const p = generate(url)
    .catch(() => ({ image: null, duration: null }))
    .then((poster) => {
      cache.set(url, poster);
      inflight.delete(url);
      return poster;
    });
  inflight.set(url, p);
  return p;
}

/** First frame and length of a video, generated once per URL and shared by every tile that shows it. */
export function useVideoPoster(url: string): VideoPoster {
  const [loaded, setLoaded] = useState<{ url: string; poster: VideoPoster } | null>(null);
  useEffect(() => {
    if (cache.has(url)) return;
    let live = true;
    void load(url).then((poster) => {
      if (live) setLoaded({ url, poster });
    });
    return () => {
      live = false;
    };
  }, [url]);
  return cache.get(url) ?? (loaded?.url === url ? loaded.poster : EMPTY);
}

const EMPTY: VideoPoster = { image: null, duration: null };

/** `4s`, `1:05`, `1:02:09`, like Slack's video badge. */
export function formatDuration(seconds: number): string {
  const total = Math.max(0, Math.round(seconds));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  if (m > 0) return `${m}:${String(s).padStart(2, "0")}`;
  return `${s}s`;
}
