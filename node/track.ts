/**
 * Point tracker for c.track(): normalised cross-correlation template matching.
 *
 *  1. ffmpeg decodes the clip to grayscale frames at the comp frame rate (deterministic).
 *  2. Per frame, a coarse search on a 2× downsampled pyramid level finds the match near the
 *     position predicted from the last velocity; a fine ±3 px search refines it at full res.
 *  3. A parabola through the NCC peak gives sub-pixel precision.
 *  4. The template adapts slowly (only on confident matches) and is always anchored to the
 *     first frame's template, so lighting changes are tolerated without drifting off the feature.
 * Results are cached by file + parameters.
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { KinesisError } from '../src/core/errors.ts';
import type { TrackData, TrackRequest } from '../src/core/tracking.ts';
import { CACHE } from './bundle.ts';

type Gray = { w: number; h: number; px: Float32Array };

function probe(abs: string) {
  const r = spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', abs], { encoding: 'utf8' });
  const [w, h] = r.stdout.trim().split(',').map(Number);
  if (!(w > 0 && h > 0)) throw new KinesisError('E_TRACK', `Could not read video ${abs}`);
  return { w, h };
}

function decodeGray(abs: string, req: TrackRequest, w: number, h: number): Gray[] {
  const r = spawnSync('ffmpeg', ['-v', 'error', '-ss', String(req.startAt), '-i', abs, '-t', String(req.duration + 1 / req.fps), '-vf', `fps=${req.fps},format=gray`, '-f', 'rawvideo', '-'], { maxBuffer: 2 ** 31 });
  if (r.status !== 0) throw new KinesisError('E_TRACK', `ffmpeg could not decode ${abs}: ${r.stderr}`);
  const buf = r.stdout as Buffer, n = Math.floor(buf.length / (w * h));
  const frames: Gray[] = [];
  for (let k = 0; k < n; k++) {
    const px = new Float32Array(w * h);
    for (let i = 0; i < w * h; i++) px[i] = buf[k * w * h + i] / 255;
    frames.push({ w, h, px });
  }
  return frames;
}

function down(g: Gray): Gray {
  const w = g.w >> 1, h = g.h >> 1, px = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = 2 * y * g.w + 2 * x;
    px[y * w + x] = (g.px[i] + g.px[i + 1] + g.px[i + g.w] + g.px[i + g.w + 1]) / 4;
  }
  return { w, h, px };
}

const sample = (g: Gray, x: number, y: number) => {
  x = Math.max(0, Math.min(g.w - 1.001, x)); y = Math.max(0, Math.min(g.h - 1.001, y));
  const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0, i = y0 * g.w + x0;
  return (g.px[i] * (1 - fx) + g.px[i + 1] * fx) * (1 - fy) + (g.px[i + g.w] * (1 - fx) + g.px[i + g.w + 1] * fx) * fy;
};

/** Zero-mean, unit-norm template cut from g around (cx, cy). */
function cut(g: Gray, cx: number, cy: number, r: number): Float32Array {
  const n = 2 * r + 1, t = new Float32Array(n * n);
  let m = 0;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const v = sample(g, cx - r + x, cy - r + y); t[y * n + x] = v; m += v; }
  m /= n * n;
  let s = 0;
  for (let i = 0; i < t.length; i++) { t[i] -= m; s += t[i] * t[i]; }
  s = Math.sqrt(s) || 1;
  for (let i = 0; i < t.length; i++) t[i] /= s;
  return t;
}

/** NCC of template T (radius r) at integer centre (cx, cy). */
function ncc(g: Gray, T: Float32Array, r: number, cx: number, cy: number): number {
  const n = 2 * r + 1;
  if (cx - r < 0 || cy - r < 0 || cx + r >= g.w || cy + r >= g.h) return -1;
  let sum = 0, sum2 = 0, dot = 0;
  for (let y = 0; y < n; y++) {
    const row = (cy - r + y) * g.w + (cx - r);
    for (let x = 0; x < n; x++) { const v = g.px[row + x]; sum += v; sum2 += v * v; dot += v * T[y * n + x]; }
  }
  const N = n * n, varr = sum2 - (sum * sum) / N;
  return varr <= 1e-9 ? -1 : dot / Math.sqrt(varr); // T is zero-mean, unit-norm
}

function best(g: Gray, T: Float32Array, r: number, px: number, py: number, rad: number) {
  let bx = Math.round(px), by = Math.round(py), bv = -2;
  const x0 = Math.round(px), y0 = Math.round(py);
  for (let dy = -rad; dy <= rad; dy++) for (let dx = -rad; dx <= rad; dx++) {
    const v = ncc(g, T, r, x0 + dx, y0 + dy);
    if (v > bv) { bv = v; bx = x0 + dx; by = y0 + dy; }
  }
  return { x: bx, y: by, v: bv };
}

/** NCC at a fractional centre (bilinear resampling). */
function nccSub(g: Gray, T: Float32Array, r: number, cx: number, cy: number): number {
  const n = 2 * r + 1;
  let sum = 0, sum2 = 0, dot = 0;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const v = sample(g, cx - r + x, cy - r + y); sum += v; sum2 += v * v; dot += v * T[y * n + x]; }
  const varr = sum2 - (sum * sum) / (n * n);
  return varr <= 1e-9 ? -1 : dot / Math.sqrt(varr);
}

/** Refine an integer match to ~1/50 px: shrinking 3×3 searches on the bilinear NCC surface. */
function refine(g: Gray, T: Float32Array, r: number, x: number, y: number) {
  let bx = x, by = y, bv = nccSub(g, T, r, x, y);
  for (let step = 0.5; step >= 0.02; step /= 2) {
    let moved = true;
    while (moved) {
      moved = false;
      for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, 1], [-1, 1], [1, -1]]) {
        const v = nccSub(g, T, r, bx + dx * step, by + dy * step);
        if (v > bv + 1e-9) { bv = v; bx += dx * step; by += dy * step; moved = true; }
      }
    }
  }
  return { x: bx, y: by, v: bv };
}


export function trackPoints(frames: Gray[], req: TrackRequest): number[][][] {
  const r = Math.max(4, Math.floor(req.size / 2)), rH = Math.max(3, r >> 1);
  const pyr = frames.map(down);
  return req.points.map(([sx, sy]) => {
    const T0 = cut(frames[0], sx, sy, r), T0h = cut(pyr[0], sx / 2, sy / 2, rH);
    let T = T0, Th = T0h;
    let x = sx, y = sy, vx = 0, vy = 0;
    const out: number[][] = [[x, y, 1]];
    for (let k = 1; k < frames.length; k++) {
      const g = frames[k], gh = pyr[k];
      const px = x + vx, py = y + vy;
      const coarse = best(gh, Th, rH, px / 2, py / 2, Math.ceil(req.search / 2));
      const fine = best(g, T, r, coarse.x * 2, coarse.y * 2, 3);
      let nx = fine.x, ny = fine.y, conf = fine.v;
      if (conf > 0) { const sub = refine(g, T, r, fine.x, fine.y); nx = sub.x; ny = sub.y; conf = Math.max(conf, sub.v); }
      if (conf < 0.35) { nx = px; ny = py; } // lost: coast on velocity instead of jumping to noise
      vx = 0.6 * (nx - x) + 0.4 * vx; vy = 0.6 * (ny - y) + 0.4 * vy;
      x = nx; y = ny;
      out.push([+x.toFixed(3), +y.toFixed(3), +Math.max(0, conf).toFixed(3)]);
      if (conf > 0.8) {
        // adapt: 85% first-frame template + 15% current appearance (no drift, tolerant of change)
        const Tc = cut(g, x, y, r), Tch = cut(gh, x / 2, y / 2, rH);
        T = blend(T0, Tc, 0.15); Th = blend(T0h, Tch, 0.15);
      }
    }
    return out;
  });
}

function blend(a: Float32Array, b: Float32Array, t: number) {
  const o = new Float32Array(a.length);
  let s = 0;
  for (let i = 0; i < a.length; i++) { o[i] = a[i] * (1 - t) + b[i] * t; s += o[i] * o[i]; }
  s = Math.sqrt(s) || 1;
  for (let i = 0; i < o.length; i++) o[i] /= s;
  return o;
}

export function runTrack(dir: string, req: TrackRequest): TrackData {
  const abs = resolve(dir, req.src);
  if (!existsSync(abs)) throw new KinesisError('E_TRACK', `Missing video "${req.src}" for c.track() (resolved to ${abs})`);
  const key = createHash('sha1').update(`${abs}|${statSync(abs).mtimeMs}|${req.key}|v2`).digest('hex').slice(0, 16);
  const cacheDir = join(CACHE, 'track');
  mkdirSync(cacheDir, { recursive: true });
  const file = join(cacheDir, `${key}.json`);
  if (existsSync(file)) return JSON.parse(readFileSync(file, 'utf8'));
  const { w, h } = probe(abs);
  for (const p of req.points) if (p[0] < 0 || p[1] < 0 || p[0] >= w || p[1] >= h) throw new KinesisError('E_TRACK', `Track point [${p}] is outside the ${w}×${h} video`, { hint: 'Track points are in video pixels (not comp pixels).' });
  const frames = decodeGray(abs, req, w, h);
  if (frames.length < 2) throw new KinesisError('E_TRACK', `Not enough frames to track in ${req.src}`);
  const data: TrackData = { width: w, height: h, fps: req.fps, startAt: req.startAt, points: trackPoints(frames, req) };
  writeFileSync(file, JSON.stringify(data));
  return data;
}
