/**
 * Editing helpers: speed ramps, beat grids and subtitle parsing. Pure functions, isomorphic.
 */
import { toEase, type EaseLike } from './easing.ts';
import { KinesisError } from './errors.ts';
import type { ExprCtx } from './property.ts';

// ------------------------------------------------------------------ speed ramps
export type RampKey = [time: number | string, speed: number, ease?: EaseLike];

const secs = (t: number | string): number => {
  if (typeof t === 'number') return t;
  const m = /^(-?\d*\.?\d+)\s*(ms|s)?$/.exec(t.trim());
  if (!m) throw new KinesisError('E_TIME', `speedRamp times must be seconds ('1.2s', '300ms' or a number of seconds), got "${t}"`);
  return parseFloat(m[1]) / (m[2] === 'ms' ? 1000 : 1);
};

/**
 * Speed ramp → source time. Each key says "at this (layer) time, play at this speed"; the speed
 * eases between keys with the arriving key's ease. The result is the integral of speed, so the
 * footage never jumps: it slows into slow-mo and accelerates out, like AE's time remapping.
 *
 *   c.video('skate.mp4', { timeRemap: speedRamp([[0, 1], ['0.8s', 1], ['1.1s', 0.15, 'easeInOut'], ['2s', 0.15], ['2.2s', 2.5]]) })
 */
export function speedRamp(keys: RampKey[], opts: { startAt?: number } = {}) {
  if (!keys.length) throw new KinesisError('E_RAMP', 'speedRamp needs at least one [time, speed] key');
  const K = keys.map(([t, v, e]) => ({ t: secs(t), v, e: toEase(e ?? 'easeInOut') })).sort((a, b) => a.t - b.t);
  const speedAt = (t: number) => {
    if (t <= K[0].t) return K[0].v;
    for (let i = 1; i < K.length; i++) {
      if (t <= K[i].t) { const a = K[i - 1], b = K[i]; const p = (t - a.t) / Math.max(1e-9, b.t - a.t); return a.v + (b.v - a.v) * b.e(p); }
    }
    return K[K.length - 1].v;
  };
  // cumulative table at 1/960 s: deterministic, and fine enough for sub-frame motion blur
  const STEP = 1 / 960;
  const table: number[] = [0];
  const sourceAt = (t: number): number => {
    if (t <= 0) return (opts.startAt ?? 0) + t * K[0].v;
    const n = Math.floor(t / STEP);
    while (table.length <= n + 1) {
      const i = table.length - 1;
      const a = i * STEP;
      table.push(table[i] + ((speedAt(a) + 4 * speedAt(a + STEP / 2) + speedAt(a + STEP)) / 6) * STEP); // Simpson
    }
    const f = (t - n * STEP) / STEP;
    return (opts.startAt ?? 0) + table[n] + (table[n + 1] - table[n]) * f;
  };
  const fn = (ctx: ExprCtx) => sourceAt(ctx.time);
  return Object.assign(fn, { sourceAt, speedAt, /** layer time at which `sourceSeconds` of footage has played */ durationFor: (sourceSeconds: number) => {
    let lo = 0, hi = 3600;
    for (let i = 0; i < 60; i++) { const m = (lo + hi) / 2; if (sourceAt(m) - (opts.startAt ?? 0) < sourceSeconds) lo = m; else hi = m; }
    return hi;
  } });
}

// ------------------------------------------------------------------ beats
/** Regular beat grid in seconds (for when you know the tempo): bpmGrid(128, { from: 0.2, count: 32 }) */
export function bpmGrid(bpm: number, o: { from?: number; count?: number; to?: number; every?: number } = {}) {
  const step = (60 / bpm) * (o.every ?? 1), out: number[] = [];
  const n = o.count ?? Math.floor(((o.to ?? 60) - (o.from ?? 0)) / step) + 1;
  for (let i = 0; i < n; i++) out.push(+((o.from ?? 0) + i * step).toFixed(6));
  return out;
}

/** Keep every nth beat (downbeats of 4/4: every(beats, 4)), optionally offset. */
export const everyNth = (beats: number[], n: number, offset = 0) => beats.filter((_, i) => (i - offset) % n === 0 && i >= offset);

// ------------------------------------------------------------------ subtitles
export interface CueWord { text: string; start: number; end: number }
export interface Cue { start: number; end: number; text: string; /** per-word timing (from transcription); makes karaoke highlight exact */ words?: CueWord[] }

/**
 * Group timed words into caption cues: at most `maxWords` per cue, breaking early after
 * sentence punctuation or a pause longer than `maxGap` seconds. Keeps per-word timing.
 */
export function wordCues(words: CueWord[], o: { maxWords?: number; maxGap?: number; minDuration?: number } = {}): Cue[] {
  const max = o.maxWords ?? 3, gap = o.maxGap ?? 0.45, minD = o.minDuration ?? 0.3;
  const out: Cue[] = [];
  let cur: CueWord[] = [];
  const flush = () => { if (!cur.length) return; out.push({ start: cur[0].start, end: Math.max(cur[cur.length - 1].end, cur[0].start + minD), text: cur.map((w) => w.text.trim()).join(' '), words: cur }); cur = []; };
  words.forEach((w, i) => {
    if (cur.length && (cur.length >= max || w.start - cur[cur.length - 1].end > gap)) flush();
    cur.push(w);
    if (/[.!?,;:]$/.test(w.text.trim()) && (/[.!?]$/.test(w.text.trim()) || cur.length >= 2)) flush();
  });
  flush();
  // a cue stays up until the next starts (no flicker between cues), but never longer than 1.2 s past its last word
  for (let i = 0; i < out.length - 1; i++) out[i].end = Math.min(out[i + 1].start, out[i].end + 1.2);
  return out;
}

const tc = (s: string) => {
  const m = /(?:(\d+):)?(\d+):(\d+)[.,](\d+)/.exec(s.trim());
  if (!m) throw new KinesisError('E_CAPTIONS', `Bad subtitle timestamp "${s}"`);
  return (+(m[1] ?? 0)) * 3600 + +m[2] * 60 + +m[3] + +m[4] / 10 ** m[4].length;
};

/** Parse SRT or WebVTT text into cues (seconds). */
export function parseSubtitles(text: string): Cue[] {
  const blocks = text.replace(/\r/g, '').replace(/^WEBVTT[^\n]*\n/, '').split(/\n{2,}/);
  const cues: Cue[] = [];
  for (const b of blocks) {
    const lines = b.split('\n').filter((l) => l.trim() !== '');
    const i = lines.findIndex((l) => l.includes('-->'));
    if (i < 0) continue;
    const [a, z] = lines[i].split('-->');
    const text = lines.slice(i + 1).join('\n').replace(/<[^>]+>/g, '').trim();
    if (text) cues.push({ start: tc(a), end: tc(z.trim().split(/\s+/)[0]), text });
  }
  return cues;
}

/** Split long cues into short, punchy captions of at most `words` words (timed by character count). */
export function chunkCues(cues: Cue[], words = 3): Cue[] {
  const out: Cue[] = [];
  for (const c of cues) {
    const w = c.text.split(/\s+/);
    if (w.length <= words) { out.push(c); continue; }
    const groups: string[] = [];
    for (let i = 0; i < w.length; i += words) groups.push(w.slice(i, i + words).join(' '));
    const total = groups.reduce((s, g) => s + g.length, 0);
    let t = c.start;
    for (const g of groups) { const d = ((c.end - c.start) * g.length) / total; out.push({ start: t, end: t + d, text: g }); t += d; }
  }
  return out;
}
