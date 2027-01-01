/**
 * Audio analysis data (computed once in Node by ffmpeg + DSP, injected into evaluation) and the
 * query API scenes use to sync motion to music:
 *
 *   const music = c.audio('track.mp3');
 *   scale: ({ frame }) => 1 + music.beatPulse(frame) * 0.08
 *   opacity: ({ frame }) => 0.3 + music.amp(frame, 'bass')
 */
import type { AudioQuery } from './property.ts';

export interface AudioData {
  fps: number;
  /** per-frame normalized RMS 0..1 */
  amp: number[];
  bass: number[];
  mid: number[];
  high: number[];
  /** beat frames */
  beats: number[];
  /** onset frames */
  onsets: number[];
  bpm: number;
  duration: number;
}

export function makeAudioQuery(d: AudioData): AudioQuery {
  const sample = (arr: number[], f: number) => {
    if (!arr.length) return 0;
    const i = Math.max(0, Math.min(arr.length - 1, f));
    const a = Math.floor(i), b = Math.min(arr.length - 1, a + 1);
    return arr[a] + (arr[b] - arr[a]) * (i - a);
  };
  return {
    amp: (f, band = 'all') => sample(band === 'bass' ? d.bass : band === 'mid' ? d.mid : band === 'high' ? d.high : d.amp, f),
    beatPulse: (f, decay = 0.25) => {
      // most recent beat at or before f
      let lo = 0, hi = d.beats.length - 1, last = -1;
      while (lo <= hi) {
        const m = (lo + hi) >> 1;
        if (d.beats[m] <= f) { last = d.beats[m]; lo = m + 1; } else hi = m - 1;
      }
      if (last < 0) return 0;
      const dt = (f - last) / d.fps;
      return Math.exp(-dt / Math.max(1e-3, decay));
    },
    beats: d.beats,
    beatTimes: d.beats.map((f) => f / d.fps),
    beatIndex: (f) => {
      let lo = 0, hi = d.beats.length - 1, k = -1;
      while (lo <= hi) { const m = (lo + hi) >> 1; if (d.beats[m] <= f) { k = m; lo = m + 1; } else hi = m - 1; }
      return k;
    },
    onsets: d.onsets,
    bpm: d.bpm,
  };
}
