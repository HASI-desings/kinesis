/**
 * Deterministic randomness. Math.random is banned in scenes: use rng(seed) instead.
 * Every function here is a pure function of its inputs.
 */

/** 32-bit string/number hash (FNV-1a + avalanche). */
export function hash32(...parts: (number | string)[]): number {
  let h = 2166136261 >>> 0;
  for (const p of parts) {
    const s = typeof p === 'number' ? (Number.isInteger(p) ? `${p}` : p.toFixed(6)) : p;
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    h ^= 0x9e3779b9;
  }
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

/** Hash to float in [0,1). */
export const hashFloat = (...parts: (number | string)[]) => hash32(...parts) / 4294967296;

export interface RNG {
  /** float in [0,1) */
  (): number;
  next(): number;
  range(min: number, max: number): number;
  int(min: number, maxInclusive: number): number;
  pick<T>(arr: readonly T[]): T;
  bool(p?: number): boolean;
  gaussian(mean?: number, sd?: number): number;
  shuffle<T>(arr: T[]): T[];
  /** a new independent stream derived from this seed + key */
  fork(key: string | number): RNG;
}

/** Seeded PRNG (sfc32). `rng(42)` always produces the same sequence. */
export function rng(seed: number | string = 1): RNG {
  let a = hash32(seed, 'a'), b = hash32(seed, 'b'), c = hash32(seed, 'c'), d = hash32(seed, 'd');
  const next = () => {
    a >>>= 0; b >>>= 0; c >>>= 0; d >>>= 0;
    let t = (a + b) | 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) | 0;
    c = (c << 21) | (c >>> 11);
    d = (d + 1) | 0;
    t = (t + d) | 0;
    c = (c + t) | 0;
    return (t >>> 0) / 4294967296;
  };
  const r = (() => next()) as RNG;
  r.next = next;
  r.range = (min, max) => min + (max - min) * next();
  r.int = (min, max) => Math.floor(min + (max - min + 1) * next());
  r.pick = (arr) => arr[Math.floor(next() * arr.length)];
  r.bool = (p = 0.5) => next() < p;
  r.gaussian = (mean = 0, sd = 1) => {
    const u = Math.max(next(), 1e-12), v = next();
    return mean + sd * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  };
  r.shuffle = (arr) => {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(next() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  };
  r.fork = (key) => rng(`${seed}/${key}`);
  for (let i = 0; i < 4; i++) next();
  return r;
}

const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);

/** 1D gradient noise in roughly [-1,1]. */
export function noise1(x: number, seed: number | string = 0): number {
  const i = Math.floor(x), f = x - i;
  const g0 = hashFloat(seed, i) * 2 - 1, g1 = hashFloat(seed, i + 1) * 2 - 1;
  const n0 = g0 * f, n1 = g1 * (f - 1);
  return 2 * (n0 + (n1 - n0) * fade(f));
}

/** 2D gradient noise in roughly [-1,1]. */
export function noise2(x: number, y: number, seed: number | string = 0): number {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const grad = (ix: number, iy: number, dx: number, dy: number) => {
    const a = hashFloat(seed, ix, iy) * Math.PI * 2;
    return Math.cos(a) * dx + Math.sin(a) * dy;
  };
  const u = fade(xf), v = fade(yf);
  const n00 = grad(xi, yi, xf, yf), n10 = grad(xi + 1, yi, xf - 1, yf);
  const n01 = grad(xi, yi + 1, xf, yf - 1), n11 = grad(xi + 1, yi + 1, xf - 1, yf - 1);
  const nx0 = n00 + (n10 - n00) * u, nx1 = n01 + (n11 - n01) * u;
  return 1.4142 * (nx0 + (nx1 - nx0) * v);
}

/** Fractal (fBm) 1D noise, like AE's wiggle octaves. */
export function fbm1(x: number, seed: number | string = 0, octaves = 1, ampMult = 0.5): number {
  let sum = 0, amp = 1, freq = 1, norm = 0;
  for (let o = 0; o < octaves; o++) {
    sum += amp * noise1(x * freq, `${seed}:${o}`);
    norm += amp;
    amp *= ampMult;
    freq *= 2;
  }
  return sum / norm;
}
