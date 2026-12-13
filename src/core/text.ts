/**
 * Text animators — AE-style per-character / word / line animation.
 *
 * An animator has PROPS (the state at full selection) and a SELECTOR that decides how much
 * (0..1) each unit is selected at the current time:
 *
 *   range   — AE Range Selector: start/end/offset (0..1), shape, randomize. Animate start/end with key().
 *   stagger — time-based: each unit animates over `duration`, `each` later than the previous.
 *
 * Props semantics (state at selection amount 1):
 *   opacity, scale, color      → absolute targets (mixed with the base value)
 *   x, y, z, rotation, skew, blur, tracking → additive offsets
 */
import { toEase, type EaseLike } from './easing.ts';
import { toFrames, type TimeLike } from './time.ts';
import { staggerOrder } from './comp.ts';
import { hash32, hashFloat } from './noise.ts';
import type { Prop } from './property.ts';

export interface TextAnimProps {
  opacity?: number;
  x?: number;
  y?: number;
  z?: number;
  scale?: number;
  rotation?: number;
  skew?: number;
  blur?: number;
  tracking?: number;
  color?: string;
}

/** start/end/offset/amount may be animated (key(), expr) — they are evaluated per frame before selection. */
export interface RangeSelector {
  start?: Prop<number>;
  end?: Prop<number>;
  offset?: Prop<number>;
  shape?: 'square' | 'rampUp' | 'rampDown' | 'triangle' | 'round' | 'smooth';
  /** 0..1 overall selection strength */
  amount?: Prop<number>;
  randomize?: boolean;
  seed?: number;
  /** softness of square edges in units (AE "smoothness") */
  smoothness?: number;
}

export interface StaggerSelector {
  start?: TimeLike;
  each?: TimeLike;
  duration?: TimeLike;
  ease?: EaseLike;
  from?: 'start' | 'end' | 'center' | 'edges' | 'random';
  seed?: number;
  /** 'in' = units start AT props and animate to normal (reveal). 'out' = normal → props (exit). */
  direction?: 'in' | 'out';
}

export interface TextAnimator {
  by?: 'char' | 'word' | 'line';
  range?: RangeSelector;
  stagger?: StaggerSelector;
  props: TextAnimProps;
  /** replace glyphs with random characters while selected (decode / scramble effect) */
  scramble?: { charset?: string; rate?: number; seed?: number } | boolean;
}

export interface UnitIndex {
  /** index of the unit this glyph belongs to */
  index: number;
  count: number;
}

const DEFAULT_CHARSET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789#$%&*+=<>/\\';

/** Selection amount (0..1) for one unit. timeSec is layer-local time. */
export function selectAmount(a: TextAnimator, u: UnitIndex, timeSec: number, fps: number): number {
  if (a.stagger) {
    const s = a.stagger;
    const f = timeSec * fps;
    const start = toFrames(s.start ?? 0, { fps });
    const each = toFrames(s.each ?? '40ms', { fps });
    const dur = Math.max(1e-6, toFrames(s.duration ?? '0.6s', { fps }));
    const rank = staggerOrder(u.count, s.from ?? 'start', s.seed ?? 1)[u.index];
    const p = Math.max(0, Math.min(1, (f - start - rank * each) / dur));
    const e = toEase(s.ease ?? 'expoOut')(p);
    return (s.direction ?? 'in') === 'in' ? 1 - e : e;
  }
  // animated fields are already evaluated to numbers by evalDeep before we get here
  const r = (a.range ?? {}) as Omit<RangeSelector, "start" | "end" | "offset" | "amount"> & { start?: number; end?: number; offset?: number; amount?: number };
  const n = u.count;
  let idx = u.index;
  if (r.randomize) {
    const order = staggerOrder(n, 'random', r.seed ?? 1);
    idx = order[idx];
  }
  const s = Math.min(r.start ?? 0, r.end ?? 1) + (r.offset ?? 0);
  const e = Math.max(r.start ?? 0, r.end ?? 1) + (r.offset ?? 0);
  const amount = r.amount ?? 1;
  const shape = r.shape ?? 'square';
  // unit occupies [idx/n, (idx+1)/n]
  const u0 = idx / n, u1 = (idx + 1) / n, mid = (u0 + u1) / 2;
  if (shape === 'square') {
    const cover = Math.max(0, Math.min(u1, e) - Math.max(u0, s)) / (u1 - u0);
    return cover * amount;
  }
  if (e <= s) return 0;
  const x = (mid - s) / (e - s); // position of unit within the range
  if (x < 0 || x > 1) {
    if (shape === 'rampUp') return x > 1 ? amount : 0;
    if (shape === 'rampDown') return x < 0 ? amount : 0;
    return 0;
  }
  let v: number;
  switch (shape) {
    case 'rampUp': v = x; break;
    case 'rampDown': v = 1 - x; break;
    case 'triangle': v = 1 - Math.abs(x * 2 - 1); break;
    case 'round': v = Math.sqrt(Math.max(0, 1 - (x * 2 - 1) ** 2)); break;
    case 'smooth': { const t = 1 - Math.abs(x * 2 - 1); v = t * t * (3 - 2 * t); break; }
    default: v = 1;
  }
  return v * amount;
}

/** Glyph to display for a scrambling animator. */
export function scrambleGlyph(a: TextAnimator, ch: string, glyphIndex: number, amount: number, timeSec: number): string {
  if (!a.scramble || amount <= 0.001 || ch === ' ' || ch === '\n') return ch;
  const o = a.scramble === true ? {} : a.scramble;
  const cs = o.charset ?? DEFAULT_CHARSET;
  const tick = Math.floor(timeSec * (o.rate ?? 20));
  return cs[hash32(o.seed ?? 7, glyphIndex, tick) % cs.length];
}

export interface GlyphState {
  opacity: number; x: number; y: number; z: number; scale: number; rotation: number; skew: number; blur: number; tracking: number; color?: string; colorMix: number; char: string;
}

/** Combine all animators for one glyph. */
export function glyphState(
  animators: TextAnimator[],
  ch: string,
  units: { char: UnitIndex; word: UnitIndex; line: UnitIndex },
  glyphIndex: number,
  timeSec: number,
  fps: number,
): GlyphState {
  const g: GlyphState = { opacity: 1, x: 0, y: 0, z: 0, scale: 1, rotation: 0, skew: 0, blur: 0, tracking: 0, colorMix: 0, char: ch };
  for (const a of animators) {
    const amt = selectAmount(a, units[a.by ?? 'char'], timeSec, fps);
    if (amt <= 0) continue;
    const p = a.props ?? {};
    if (p.opacity != null) g.opacity *= 1 + (p.opacity - 1) * amt;
    if (p.scale != null) g.scale *= 1 + (p.scale - 1) * amt;
    if (p.x) g.x += p.x * amt;
    if (p.y) g.y += p.y * amt;
    if (p.z) g.z += p.z * amt;
    if (p.rotation) g.rotation += p.rotation * amt;
    if (p.skew) g.skew += p.skew * amt;
    if (p.blur) g.blur += p.blur * amt;
    if (p.tracking) g.tracking += p.tracking * amt;
    if (p.color) { g.color = p.color; g.colorMix = Math.max(g.colorMix, amt); }
    g.char = scrambleGlyph(a, g.char, glyphIndex, amt, timeSec);
  }
  return g;
}

// ------------------------------------------------------------------ animator presets
type RevealOpts = Omit<StaggerSelector, 'direction' | 'from'> & { by?: 'char' | 'word' | 'line'; from?: TextAnimProps; order?: StaggerSelector['from'] };

/** Units rise/fade in one after another. from = starting state. */
export function reveal(o: RevealOpts = {}): TextAnimator {
  return {
    by: o.by ?? 'char',
    stagger: { start: o.start ?? 0, each: o.each ?? '35ms', duration: o.duration ?? '0.7s', ease: o.ease ?? 'expoOut', from: o.order ?? 'start', seed: o.seed, direction: 'in' },
    props: o.from ?? { opacity: 0, y: 40 },
  };
}

/** Units leave one after another. to = end state. */
export function exit(o: Omit<RevealOpts, 'from'> & { to?: TextAnimProps } = {}): TextAnimator {
  return {
    by: o.by ?? 'char',
    stagger: { start: o.start ?? 0, each: o.each ?? '25ms', duration: o.duration ?? '0.5s', ease: o.ease ?? 'easeInCubic', from: o.order ?? 'start', seed: o.seed, direction: 'out' },
    props: o.to ?? { opacity: 0, y: -30 },
  };
}

/** Classic typewriter: characters pop on at a steady rate. */
export function typewriter(o: { start?: TimeLike; cps?: number } = {}): TextAnimator {
  const cps = o.cps ?? 18;
  return { by: 'char', stagger: { start: o.start ?? 0, each: `${1 / cps}s`, duration: '1f', ease: 'linear', direction: 'in' }, props: { opacity: 0 } };
}

/** Decode: characters show random glyphs, then resolve one by one. */
export function decode(o: { start?: TimeLike; each?: TimeLike; duration?: TimeLike; charset?: string; seed?: number } = {}): TextAnimator {
  return {
    by: 'char',
    stagger: { start: o.start ?? 0, each: o.each ?? '45ms', duration: o.duration ?? '0.35s', ease: 'linear', direction: 'in' },
    props: { opacity: 0.85, color: undefined },
    scramble: { charset: o.charset, rate: 24, seed: o.seed ?? hashFloat('decode') },
  };
}

/** Scramble whole text for a range (amount via range selector). */
export function scramble(o: { amount?: number; charset?: string; seed?: number } = {}): TextAnimator {
  return { by: 'char', range: { start: 0, end: 1, amount: o.amount ?? 1 }, props: {}, scramble: { charset: o.charset, seed: o.seed } };
}
