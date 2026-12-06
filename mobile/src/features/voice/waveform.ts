/** Bars stored with a voice note. The bubble resamples them to fit its width. */
export const WAVE_BARS = 48;

/** Quietest level (dBFS) that still draws above the floor. Speech sits around -35…-10. */
const FLOOR_DB = -55;

/** Recorder metering (dBFS, -160…0) to a 0–1 level that reads well as a bar. */
export function meteringToLevel(db: number | undefined): number {
  if (db == null || !Number.isFinite(db)) return 0;
  const linear = Math.min(1, Math.max(0, (db - FLOOR_DB) / -FLOOR_DB));
  return linear ** 1.4;
}

/**
 * The levels sampled while recording, folded into `WAVE_BARS` peaks and scaled
 * to the loudest one, so a quiet note still has a visible shape. 0–100 ints.
 */
export function summarizeLevels(levels: number[], bars = WAVE_BARS): number[] {
  if (levels.length === 0) return new Array<number>(bars).fill(0);
  const peaks: number[] = [];
  for (let i = 0; i < bars; i++) {
    const from = Math.floor((i * levels.length) / bars);
    const to = Math.max(from + 1, Math.floor(((i + 1) * levels.length) / bars));
    let peak = 0;
    for (let j = from; j < to && j < levels.length; j++) peak = Math.max(peak, levels[j]);
    peaks.push(peak);
  }
  const loudest = Math.max(0.35, ...peaks);
  return peaks.map((p) => Math.round(Math.min(1, p / loudest) * 100));
}

/** Stretch or squeeze stored bars (0–100) to `count` bars (0–1). */
export function resampleWaveform(wave: number[], count: number): number[] {
  if (count <= 0) return [];
  if (wave.length === 0) return new Array<number>(count).fill(0);
  const out: number[] = [];
  for (let i = 0; i < count; i++) {
    const from = (i * wave.length) / count;
    const to = ((i + 1) * wave.length) / count;
    let peak = 0;
    for (let j = Math.floor(from); j < Math.max(Math.floor(from) + 1, Math.ceil(to)) && j < wave.length; j++) {
      peak = Math.max(peak, wave[j]);
    }
    out.push(Math.min(1, Math.max(0, peak / 100)));
  }
  return out;
}

/**
 * A stable, speech-like shape for notes that carry no waveform (older notes,
 * web recordings). Same seed, same bars, so a bubble never reshuffles.
 */
export function placeholderWaveform(seed: string, bars = WAVE_BARS): number[] {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const rand = () => {
    h ^= h << 13;
    h ^= h >>> 17;
    h ^= h << 5;
    return ((h >>> 0) % 1000) / 1000;
  };
  const out: number[] = [];
  let prev = 0.4;
  for (let i = 0; i < bars; i++) {
    const next = prev * 0.45 + rand() * 0.55;
    out.push(Math.round((0.18 + next * 0.72) * 100));
    prev = next;
  }
  return out;
}

export function formatVoiceClock(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}
