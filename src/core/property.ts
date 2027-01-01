/**
 * Animatable properties: static values, keyframe tracks, and expressions.
 *
 *   opacity: 1                                   // static
 *   opacity: key([[0, 0], ['0.6s', 1, 'expoOut']])  // keyframes (ease = how we ARRIVE at that key)
 *   rotation: ({ time }) => time * 90             // expression: pure function of time
 *   position: key([...]).wiggle(2, 12)            // keyframes + expression modifiers
 *
 * Interpolates numbers, arrays (component-wise), colors (OKLab), paths (with morphing between
 * different point counts), gradients; anything else holds.
 */
import { toFrames, type TimeLike, TimeError } from './time.ts';
import { toEase, springInSegment, type EaseLike, type EaseFn } from './easing.ts';
import { isColorString, mixColor, toCss } from './color.ts';
import { isPath, morphPath, parseSvgPath, type Path } from './path.ts';
import { fbm1, rng } from './noise.ts';

// ------------------------------------------------------------------ interpolation
export function looksLikeSvgPath(s: unknown): s is string {
  return typeof s === 'string' && /^\s*[Mm]\s*-?[\d.]/.test(s);
}

export function interpolate(a: any, b: any, t: number): any {
  if (t === 0) return a;
  if (t === 1) return b;
  if (typeof a === 'number' && typeof b === 'number') return a + (b - a) * t;
  if (Array.isArray(a) && Array.isArray(b)) {
    const n = Math.max(a.length, b.length);
    const out = new Array(n);
    for (let k = 0; k < n; k++) out[k] = interpolate(a[k] ?? b[k], b[k] ?? a[k], t);
    return out;
  }
  if (isColorString(a) && isColorString(b)) return toCss(mixColor(a, b, t));
  if ((isPath(a) || looksLikeSvgPath(a)) && (isPath(b) || looksLikeSvgPath(b))) {
    return morphPath(isPath(a) ? a : parseSvgPath(a), isPath(b) ? b : parseSvgPath(b), t);
  }
  if (a && b && typeof a === 'object' && typeof b === 'object' && !Array.isArray(a)) {
    const out: any = {};
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) out[k] = k in a && k in b ? interpolate(a[k], b[k], t) : (b[k] ?? a[k]);
    return out;
  }
  return t < 1 ? a : b;
}

const add = (a: any, b: any): any => {
  if (typeof a === 'number') return a + (typeof b === 'number' ? b : 0);
  if (Array.isArray(a)) return a.map((x, k) => add(x, Array.isArray(b) ? b[k] ?? 0 : b));
  return a;
};
const sub = (a: any, b: any): any => {
  if (typeof a === 'number') return a - (b as number);
  if (Array.isArray(a)) return a.map((x, k) => sub(x, b[k] ?? 0));
  return a;
};
const scaleV = (a: any, s: number): any => (typeof a === 'number' ? a * s : Array.isArray(a) ? a.map((x) => scaleV(x, s)) : a);

// ------------------------------------------------------------------ evaluation context
export interface LayerQuery {
  /** Value of another layer's property at a time (seconds), default current time. */
  get(prop: string, timeSeconds?: number): any;
  /** Layer's world-space position (composition pixels) */
  name: string;
}

export interface EvalEnv {
  fps: number;
  /** comp duration (frames) */
  duration: number;
  /** absolute marker frame lookup */
  marker(name: string): number | undefined;
  /** look up another layer by name (for expression links) */
  layer(name: string): LayerQuery;
  /** audio analysis, when a soundtrack is attached */
  audio?: AudioQuery;
}

export interface AudioQuery {
  /** RMS amplitude 0..1 at a frame (smoothed) */
  amp(frame: number, band?: 'all' | 'bass' | 'mid' | 'high'): number;
  /** 0..1 pulse that spikes on each detected beat and decays */
  beatPulse(frame: number, decaySeconds?: number): number;
  /** beat frames */
  beats: number[];
  /** beat times in seconds (use for fx hits: cameraShake({ hits: music.beatTimes })) */
  beatTimes: number[];
  /** index of the most recent beat at a frame (-1 before the first) — drive beat-cut edits */
  beatIndex(frame: number): number;
  onsets: number[];
  bpm: number;
}

export interface EvalCtx {
  /** local frame of the owning layer (comp frame − layer offset) */
  frame: number;
  /** owning layer's time offset in frames (from at()/seq()) */
  offset: number;
  env: EvalEnv;
  /** stable seed for this property (layer id + prop path) */
  seed: string;
}

/** What an expression function receives. All times are in SECONDS unless suffixed with Frame. */
export interface ExprCtx<T = any> {
  time: number;
  frame: number;
  fps: number;
  /** the underlying value (keyframed value, or the static value the expression modifies) */
  value: T;
  /** evaluate the underlying keyframes at another time (seconds) */
  valueAtTime(t: number): T;
  /** AE wiggle: value + fractal noise. seed optional (defaults to a per-property seed). */
  wiggle(freq: number, amp: number, octaves?: number, ampMult?: number, seed?: number | string): T;
  /** AE linear(): remap t from [tMin,tMax] to [v0,v1] linearly, clamped */
  linear(t: number, tMin: number, tMax: number, v0: any, v1: any): any;
  /** AE ease(): like linear() with ease-in-out */
  ease(t: number, tMin: number, tMax: number, v0: any, v1: any): any;
  /** seeded RNG stream unique to this property */
  random(): number;
  /** look up a property on another layer */
  layer(name: string): LayerQuery;
  /** marker time in seconds */
  marker(name: string): number;
  /** comp duration in seconds */
  duration: number;
  audio?: AudioQuery;
}

export type Expr<T> = (ctx: ExprCtx<T>) => T;

// ------------------------------------------------------------------ tracks
export type KeyframeSpec<T = any> = [TimeLike, T] | [TimeLike, T, EaseLike];

interface CompiledKey { f: number; v: any; ease: EaseFn }

type TimeMod =
  | { kind: 'loopOut'; type: LoopType; numKeys: number }
  | { kind: 'loopIn'; type: LoopType; numKeys: number }
  | { kind: 'posterize'; fps: number }
  | { kind: 'shift'; frames: TimeLike }
  | { kind: 'speed'; factor: number };
type ValueMod =
  | { kind: 'wiggle'; freq: number; amp: number | number[]; octaves: number; ampMult: number; seed?: string | number }
  | { kind: 'expr'; fn: Expr<any> }
  | { kind: 'inertia'; amp: number; freq: number; decay: number };
export type LoopType = 'cycle' | 'pingpong' | 'offset' | 'continue';

export class KeyError extends Error {
  code = 'E_KEYFRAME';
}

export class Track<T = any> {
  readonly __track = true;
  keys: KeyframeSpec<T>[];
  timeMods: TimeMod[] = [];
  valueMods: ValueMod[] = [];
  /** where the track was created (for error messages) */
  site?: string;
  private cache = new Map<string, CompiledKey[]>();

  constructor(keys: KeyframeSpec<T>[]) {
    if (!Array.isArray(keys) || keys.length === 0) throw new KeyError('key() needs at least one keyframe: key([[time, value, ease?], ...])');
    for (const k of keys) {
      if (!Array.isArray(k) || k.length < 2) throw new KeyError(`Bad keyframe ${JSON.stringify(k)}. Expected [time, value] or [time, value, ease].`);
    }
    this.keys = keys;
  }

  private clone(): Track<T> {
    const t = new Track<T>(this.keys);
    t.timeMods = [...this.timeMods];
    t.valueMods = [...this.valueMods];
    t.site = this.site;
    return t;
  }

  /** AE loopOut(): repeat the animation after the last keyframe. */
  loopOut(type: LoopType = 'cycle', numKeys = 0): Track<T> {
    const t = this.clone();
    t.timeMods.push({ kind: 'loopOut', type, numKeys });
    return t;
  }
  /** AE loopIn(): repeat the animation before the first keyframe. */
  loopIn(type: LoopType = 'cycle', numKeys = 0): Track<T> {
    const t = this.clone();
    t.timeMods.push({ kind: 'loopIn', type, numKeys });
    return t;
  }
  /** AE posterizeTime(): sample the animation at a lower frame rate (stop-motion feel). */
  posterize(fps: number): Track<T> {
    const t = this.clone();
    t.timeMods.push({ kind: 'posterize', fps });
    return t;
  }
  /** Shift all keyframes in time. */
  delay(by: TimeLike): Track<T> {
    const t = this.clone();
    t.timeMods.push({ kind: 'shift', frames: by });
    return t;
  }
  /** Play faster (2) or slower (0.5). */
  speed(factor: number): Track<T> {
    const t = this.clone();
    t.timeMods.push({ kind: 'speed', factor });
    return t;
  }
  /** Add AE-style wiggle on top of the keyframed value. */
  wiggle(freq: number, amp: number | number[], opts: { octaves?: number; ampMult?: number; seed?: string | number } = {}): Track<T> {
    const t = this.clone();
    t.valueMods.push({ kind: 'wiggle', freq, amp, octaves: opts.octaves ?? 1, ampMult: opts.ampMult ?? 0.5, seed: opts.seed });
    return t;
  }
  /**
   * Follow-through / inertial bounce: after each keyframe the value overshoots and settles with a
   * damped oscillation proportional to its arrival velocity (the classic AE "inertial bounce" expression).
   */
  inertia(opts: { amp?: number; freq?: number; decay?: number } = {}): Track<T> {
    const t = this.clone();
    t.valueMods.push({ kind: 'inertia', amp: opts.amp ?? 0.05, freq: opts.freq ?? 2.5, decay: opts.decay ?? 6 });
    return t;
  }
  /** Post-process the keyframed value with an expression. */
  expr(fn: Expr<T>): Track<T> {
    const t = this.clone();
    t.valueMods.push({ kind: 'expr', fn });
    return t;
  }

  /** Compile keyframe times to local frames. */
  compiled(ctx: EvalCtx): CompiledKey[] {
    const cacheKey = `${ctx.offset}|${ctx.env.fps}`;
    let c = this.cache.get(cacheKey);
    if (c) return c;
    const tctx = {
      fps: ctx.env.fps,
      duration: ctx.env.duration - ctx.offset,
      // markers are absolute comp times; keyframes are layer-local
      marker: (n: string) => {
        const m = ctx.env.marker(n);
        return m == null ? undefined : m - ctx.offset;
      },
    };
    try {
      c = this.keys.map(([t, v, e]) => ({
        f: toFrames(t, tctx),
        v: looksLikeSvgPath(v) ? parseSvgPath(v as unknown as string) : v,
        ease: toEase(e as EaseLike),
      }));
    } catch (err) {
      if (err instanceof TimeError || (err as any).code === 'E_EASE') {
        (err as any).site ??= this.site;
      }
      throw err;
    }
    c.sort((a, b) => a.f - b.f);
    this.cache.set(cacheKey, c);
    return c;
  }

  /** First/last keyframe frame (local) — used by lint. */
  range(ctx: EvalCtx): [number, number] {
    const c = this.compiled(ctx);
    return [c[0].f, c[c.length - 1].f];
  }

  rawValueAt(f: number, ctx: EvalCtx): T {
    const keys = this.compiled(ctx);
    if (keys.length === 1 || f <= keys[0].f) return keys[0].v;
    const last = keys[keys.length - 1];
    if (f >= last.f) return last.v;
    // binary search segment
    let lo = 0, hi = keys.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (keys[mid].f <= f) lo = mid; else hi = mid;
    }
    const a = keys[lo], b = keys[hi];
    if (b.ease.isHold) return a.v;
    const p = (f - a.f) / (b.f - a.f);
    const e = b.ease.spring ? springInSegment(p, (b.f - a.f) / ctx.env.fps, b.ease.spring) : b.ease(p);
    return interpolate(a.v, b.v, e);
  }

  private mapTime(f: number, ctx: EvalCtx): { f: number; offsetValue?: any } {
    let extra: any;
    for (const m of this.timeMods) {
      if (m.kind === 'shift') f -= toFrames(m.frames, { fps: ctx.env.fps });
      else if (m.kind === 'speed') f *= m.factor;
      else if (m.kind === 'posterize') {
        const step = ctx.env.fps / m.fps;
        f = Math.floor(f / step + 1e-9) * step;
      } else {
        const keys = this.compiled(ctx);
        if (keys.length < 2) continue;
        const n = m.numKeys > 0 ? Math.min(m.numKeys, keys.length - 1) : keys.length - 1;
        if (m.kind === 'loopOut') {
          const end = keys[keys.length - 1].f, start = keys[keys.length - 1 - n].f, dur = end - start;
          if (f > end && dur > 0) {
            const cycles = Math.floor((f - start) / dur);
            const ph = (f - start) % dur;
            if (m.type === 'cycle') f = start + ph;
            else if (m.type === 'pingpong') f = cycles % 2 === 0 ? start + ph : end - ph;
            else if (m.type === 'offset') {
              f = start + ph;
              extra = add(extra ?? scaleV(sub(keys[keys.length - 1].v, keys[keys.length - 1 - n].v), 0), scaleV(sub(keys[keys.length - 1].v, keys[keys.length - 1 - n].v), cycles));
            } else if (m.type === 'continue') {
              const e1 = 1e-3;
              const v1 = this.rawValueAt(end, ctx), v0 = this.rawValueAt(end - e1, ctx);
              extra = scaleV(sub(v1, v0), (f - end) / e1);
              f = end;
            }
          }
        } else {
          const start = keys[0].f, end = keys[n].f, dur = end - start;
          if (f < start && dur > 0) {
            const back = start - f;
            const cycles = Math.floor(back / dur);
            const ph = back % dur;
            if (m.type === 'cycle') f = end - ph;
            else if (m.type === 'pingpong') f = cycles % 2 === 0 ? start + ph : end - ph;
            else if (m.type === 'offset') {
              f = end - ph;
              extra = scaleV(sub(keys[0].v, keys[n].v), cycles + 1);
            } else if (m.type === 'continue') {
              const e1 = 1e-3;
              const v1 = this.rawValueAt(start + e1, ctx), v0 = this.rawValueAt(start, ctx);
              extra = scaleV(sub(v0, v1), back / e1);
              f = start;
            }
          }
        }
      }
    }
    return { f, offsetValue: extra };
  }

  private applyInertia(v: any, ctx: EvalCtx, m: { amp: number; freq: number; decay: number }, sample: (f: number) => any): any {
    const keys = this.compiled(ctx);
    let kf: CompiledKey | undefined;
    for (const k of keys) if (k.f <= ctx.frame) kf = k; else break;
    if (!kf || kf === keys[0]) return v;
    const fps = ctx.env.fps;
    const t = (ctx.frame - kf.f) / fps;
    if (t <= 0) return v;
    const dt = 1 / fps;
    const vel = scaleV(sub(sample(kf.f), sample(kf.f - 1)), 1 / dt); // units per second at arrival
    const k = (m.amp * Math.sin(m.freq * t * 2 * Math.PI)) / Math.exp(m.decay * t);
    return add(v, scaleV(vel, k));
  }

  evaluate(ctx: EvalCtx): T {
    const sample = (f: number) => {
      const { f: mf, offsetValue } = this.mapTime(f, ctx);
      let v = this.rawValueAt(mf, ctx);
      if (offsetValue !== undefined) v = add(v, offsetValue);
      return v;
    };
    let v = sample(ctx.frame);
    if (!this.valueMods.length) return v;
    for (let k = 0; k < this.valueMods.length; k++) {
      const m = this.valueMods[k];
      if (m.kind === 'wiggle') v = applyWiggle(v, ctx.frame / ctx.env.fps, m.freq, m.amp, m.octaves, m.ampMult, m.seed ?? `${ctx.seed}#${k}`);
      else if (m.kind === 'inertia') v = this.applyInertia(v, ctx, m, sample);
      else v = m.fn(makeExprCtx(ctx, v, (t) => sample(t * ctx.env.fps), `${ctx.seed}#${k}`));
    }
    return v;
  }
}

export function applyWiggle(v: any, timeSec: number, freq: number, amp: number | number[], octaves: number, ampMult: number, seed: string | number): any {
  if (typeof v === 'number') return v + fbm1(timeSec * freq, `${seed}:0`, octaves, ampMult) * (Array.isArray(amp) ? amp[0] : amp);
  if (Array.isArray(v)) return v.map((x, k) => (typeof x === 'number' ? x + fbm1(timeSec * freq, `${seed}:${k}`, octaves, ampMult) * (Array.isArray(amp) ? amp[k] ?? 0 : amp) : x));
  return v;
}

const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
export const remapLinear = (t: number, tMin: number, tMax: number, v0: any, v1: any) =>
  interpolate(v0, v1, clamp01((t - tMin) / (tMax - tMin || 1)));
export const remapEase = (t: number, tMin: number, tMax: number, v0: any, v1: any) => {
  const p = clamp01((t - tMin) / (tMax - tMin || 1));
  return interpolate(v0, v1, p * p * (3 - 2 * p));
};

function makeExprCtx(ctx: EvalCtx, value: any, valueAtTime: (t: number) => any, seed: string): ExprCtx {
  const time = ctx.frame / ctx.env.fps;
  let r: ReturnType<typeof rng> | undefined;
  return {
    time,
    frame: ctx.frame,
    fps: ctx.env.fps,
    value,
    valueAtTime,
    wiggle: (freq, amp, octaves = 1, ampMult = 0.5, s) => applyWiggle(value, time, freq, amp, octaves, ampMult, s ?? seed),
    linear: remapLinear,
    ease: remapEase,
    random: () => (r ??= rng(seed))(),
    layer: (n) => ctx.env.layer(n),
    marker: (n) => {
      const m = ctx.env.marker(n);
      if (m == null) throw new KeyError(`Unknown marker "${n}"`);
      return (m - ctx.offset) / ctx.env.fps;
    },
    duration: ctx.env.duration / ctx.env.fps,
    audio: ctx.env.audio,
  };
}

// ------------------------------------------------------------------ public helpers
export type Prop<T> = T | Track<T> | Expr<T>;

export const isTrack = (x: unknown): x is Track => !!x && typeof x === 'object' && (x as Track).__track === true;

/** Create a keyframe track. Each key: [time, value, ease?]; ease describes how we ARRIVE at that key. */
export function key<T = any>(keys: KeyframeSpec<T>[]): Track<T> {
  const t = new Track<T>(keys);
  t.site = captureSite();
  return t;
}

/** Expression helper (identity, for readability): expr(({time}) => time * 90) */
export const expr = <T>(fn: Expr<T>): Expr<T> => fn;

/** wiggle(freq, amp, base) — a standalone wiggling value. */
export function wiggle<T extends number | number[]>(freq: number, amp: number | number[], base: T, opts: { octaves?: number; seed?: string | number } = {}): Track<T> {
  return key<T>([[0, base]]).wiggle(freq, amp, opts);
}

/** Evaluate any Prop at a context. */
export function evalProp<T>(p: Prop<T>, ctx: EvalCtx): T {
  if (isTrack(p)) return p.evaluate(ctx) as T;
  if (typeof p === 'function') {
    const fn = p as Expr<T>;
    return fn(makeExprCtx(ctx, undefined, () => undefined, ctx.seed));
  }
  return p as T;
}

/** Best-effort "file:line" of the user's call site, for agent-friendly errors. */
export function captureSite(): string | undefined {
  const st = new Error().stack;
  if (!st) return undefined;
  const lines = st.split('\n').slice(1);
  for (const l of lines) {
    if (/\/(src\/core|runtime|node_modules|presets)\//.test(l) || /kinesis-runtime/.test(l)) continue;
    const m = /\(?((?:file:\/\/)?[^()\s]+\.(?:ts|js|mjs|tsx)):(\d+):(\d+)\)?/.exec(l);
    if (m) return `${m[1].replace('file://', '')}:${m[2]}`;
  }
  return undefined;
}
