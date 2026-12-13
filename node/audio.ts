/**
 * Soundtrack analysis: decode with ffmpeg → per-frame amplitude (full/bass/mid/high),
 * onset detection (spectral-flux-style novelty on band energies), tempo by autocorrelation,
 * and beat tracking (tempo grid phase-aligned to the novelty curve, snapped to nearby onsets).
 */
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { CACHE } from './bundle.ts';
import { KinesisError } from '../src/core/errors.ts';
import type { AudioData } from '../src/core/audio.ts';

const SR = 22050;

function decode(file: string): Promise<Float32Array> {
  return new Promise((res, rej) => {
    const ff = spawn('ffmpeg', ['-v', 'error', '-i', file, '-ac', '1', '-ar', String(SR), '-f', 'f32le', '-']);
    const chunks: Buffer[] = [];
    let err = '';
    ff.stdout.on('data', (d) => chunks.push(d));
    ff.stderr.on('data', (d) => (err += d));
    ff.on('error', (e) => rej(new KinesisError('E_FFMPEG', `ffmpeg not found: ${e.message}`, { hint: 'brew install ffmpeg' })));
    ff.on('close', (code) => {
      if (code !== 0) return rej(new KinesisError('E_AUDIO', `Could not decode audio ${file}: ${err.trim()}`));
      const b = Buffer.concat(chunks);
      res(new Float32Array(b.buffer, b.byteOffset, Math.floor(b.length / 4)));
    });
  });
}

/** One-pole filters for crude band splitting (cheap and deterministic). */
function bands(x: Float32Array) {
  const lp = (fc: number) => {
    const a = Math.exp((-2 * Math.PI * fc) / SR);
    const y = new Float32Array(x.length);
    let s = 0;
    for (let i = 0; i < x.length; i++) { s = (1 - a) * x[i] + a * s; y[i] = s; }
    return y;
  };
  const low = lp(150);
  const lowMid = lp(4000);
  const bass = low;
  const mid = new Float32Array(x.length), high = new Float32Array(x.length);
  for (let i = 0; i < x.length; i++) { mid[i] = lowMid[i] - low[i]; high[i] = x[i] - lowMid[i]; }
  return { bass, mid, high };
}

function rmsPerFrame(x: Float32Array, fps: number, n: number): number[] {
  const hop = SR / fps;
  const out: number[] = [];
  for (let f = 0; f < n; f++) {
    const a = Math.floor(f * hop), b = Math.min(x.length, Math.floor((f + 1) * hop));
    let s = 0;
    for (let i = a; i < b; i++) s += x[i] * x[i];
    out.push(b > a ? Math.sqrt(s / (b - a)) : 0);
  }
  return out;
}

function normalize(a: number[]): number[] {
  const sorted = [...a].sort((p, q) => p - q);
  const p98 = sorted[Math.floor(sorted.length * 0.98)] || 1e-9;
  return a.map((v) => Math.min(1, v / p98));
}

function smooth(a: number[], k = 0.35): number[] {
  const out: number[] = [];
  let s = 0;
  for (const v of a) { s = v > s ? v : s + (v - s) * k; out.push(s); }
  return out;
}

export async function analyzeAudio(file: string, fps: number): Promise<AudioData> {
  if (!existsSync(file)) throw new KinesisError('E_ASSET', `Audio file not found: ${file}`, { hint: 'Audio paths are relative to the scene file.' });
  const key = createHash('sha1').update(`${file}|${statSync(file).mtimeMs}|${fps}|v2`).digest('hex').slice(0, 16);
  const dir = join(CACHE, 'audio');
  const cached = join(dir, `${key}.json`);
  if (existsSync(cached)) return JSON.parse(readFileSync(cached, 'utf8'));
  const x = await decode(file);
  const n = Math.ceil((x.length / SR) * fps);
  const { bass, mid, high } = bands(x);
  const amp = rmsPerFrame(x, fps, n), b = rmsPerFrame(bass, fps, n), m = rmsPerFrame(mid, fps, n), h = rmsPerFrame(high, fps, n);
  // novelty: half-wave rectified log-energy increase, weighted toward bass/mid (kicks & snares)
  const lg = (v: number) => Math.log(1e-4 + v);
  const nov: number[] = [0];
  for (let f = 1; f < n; f++) {
    const d = 1.4 * Math.max(0, lg(b[f]) - lg(b[f - 1])) + 1.0 * Math.max(0, lg(m[f]) - lg(m[f - 1])) + 0.5 * Math.max(0, lg(h[f]) - lg(h[f - 1]));
    nov.push(d);
  }
  // onsets: adaptive threshold peak picking
  const onsets: number[] = [];
  const win = Math.round(fps * 0.25);
  for (let f = 1; f < n - 1; f++) {
    let mean = 0, cnt = 0;
    for (let k = Math.max(0, f - win); k <= Math.min(n - 1, f + win); k++) { mean += nov[k]; cnt++; }
    mean /= cnt;
    if (nov[f] > nov[f - 1] && nov[f] >= nov[f + 1] && nov[f] > mean * 1.5 + 0.05 && (!onsets.length || f - onsets[onsets.length - 1] > fps * 0.08)) onsets.push(f);
  }
  // tempo via autocorrelation over 70..180 BPM
  let bestLag = 0, best = -Infinity;
  for (let bpm = 70; bpm <= 180; bpm += 0.5) {
    const lag = (60 / bpm) * fps;
    let s = 0;
    for (let f = 0; f + lag < n; f++) {
      const i = f + lag, a = Math.floor(i), t = i - a;
      s += nov[f] * (nov[a] * (1 - t) + (nov[a + 1] ?? 0) * t);
    }
    // mild preference for 90–140 bpm (perceptual tempo prior)
    s *= Math.exp(-0.5 * ((bpm - 118) / 40) ** 2);
    if (s > best) { best = s; bestLag = lag; }
  }
  const bpm = bestLag ? +(60 / (bestLag / fps)).toFixed(1) : 0;
  // beat phase: maximize novelty on the grid
  const beats: number[] = [];
  if (bestLag) {
    let bestPhase = 0, bestS = -Infinity;
    for (let ph = 0; ph < bestLag; ph += 0.5) {
      let s = 0;
      for (let f = ph; f < n; f += bestLag) s += nov[Math.round(f)] ?? 0;
      if (s > bestS) { bestS = s; bestPhase = ph; }
    }
    for (let f = bestPhase; f < n; f += bestLag) {
      // snap to a nearby onset (±70ms)
      const tol = fps * 0.07;
      const near = onsets.find((o) => Math.abs(o - f) <= tol);
      beats.push(near ?? Math.round(f));
    }
  }
  const data: AudioData = {
    fps, amp: smooth(normalize(amp)).map(r3), bass: smooth(normalize(b)).map(r3), mid: smooth(normalize(m)).map(r3), high: smooth(normalize(h)).map(r3),
    beats, onsets, bpm, duration: x.length / SR,
  };
  mkdirSync(dir, { recursive: true });
  writeFileSync(cached, JSON.stringify(data));
  return data;
}

const r3 = (v: number) => Math.round(v * 1000) / 1000;
