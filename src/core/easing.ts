/**
 * Easing library: an easing maps progress p in [0,1] -> eased progress (may overshoot).
 *
 * - Full Robert Penner set: quad/cubic/quart/quint/sine/expo/circ/back/elastic/bounce × in/out/inOut
 * - cubicBezier(x1,y1,x2,y2)  (same semantics as CSS / AE graph-editor handles)
 * - spring({mass, stiffness, damping, velocity})  physically based, duration-aware
 * - AE presets: easyEase, easyEaseIn, easyEaseOut
 * - 'hold' (handled by the keyframe engine: value jumps at the keyframe)
 * - 'linear'
 */
export type EaseFn = ((p: number) => number) & { easeName?: string; isHold?: boolean; spring?: SpringOptions };
export type EaseLike = EaseName | EaseFn | [number, number, number, number] | SpringOptions;

export interface SpringOptions {
  mass?: number;
  stiffness?: number;
  damping?: number;
  velocity?: number;
}

const { pow, sqrt, sin, cos, PI, exp, abs } = Math;
const c1 = 1.70158;
const c2 = c1 * 1.525;
const c3 = c1 + 1;
const c4 = (2 * PI) / 3;
const c5 = (2 * PI) / 4.5;

function bounceOut(x: number): number {
  const n1 = 7.5625, d1 = 2.75;
  if (x < 1 / d1) return n1 * x * x;
  if (x < 2 / d1) return n1 * (x -= 1.5 / d1) * x + 0.75;
  if (x < 2.5 / d1) return n1 * (x -= 2.25 / d1) * x + 0.9375;
  return n1 * (x -= 2.625 / d1) * x + 0.984375;
}

const penner = {
  linear: (x: number) => x,
  easeInQuad: (x: number) => x * x,
  easeOutQuad: (x: number) => 1 - (1 - x) * (1 - x),
  easeInOutQuad: (x: number) => (x < 0.5 ? 2 * x * x : 1 - pow(-2 * x + 2, 2) / 2),
  easeInCubic: (x: number) => x * x * x,
  easeOutCubic: (x: number) => 1 - pow(1 - x, 3),
  easeInOutCubic: (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - pow(-2 * x + 2, 3) / 2),
  easeInQuart: (x: number) => x * x * x * x,
  easeOutQuart: (x: number) => 1 - pow(1 - x, 4),
  easeInOutQuart: (x: number) => (x < 0.5 ? 8 * x ** 4 : 1 - pow(-2 * x + 2, 4) / 2),
  easeInQuint: (x: number) => x ** 5,
  easeOutQuint: (x: number) => 1 - pow(1 - x, 5),
  easeInOutQuint: (x: number) => (x < 0.5 ? 16 * x ** 5 : 1 - pow(-2 * x + 2, 5) / 2),
  easeInSine: (x: number) => 1 - cos((x * PI) / 2),
  easeOutSine: (x: number) => sin((x * PI) / 2),
  easeInOutSine: (x: number) => -(cos(PI * x) - 1) / 2,
  easeInExpo: (x: number) => (x === 0 ? 0 : pow(2, 10 * x - 10)),
  easeOutExpo: (x: number) => (x === 1 ? 1 : 1 - pow(2, -10 * x)),
  easeInOutExpo: (x: number) =>
    x === 0 ? 0 : x === 1 ? 1 : x < 0.5 ? pow(2, 20 * x - 10) / 2 : (2 - pow(2, -20 * x + 10)) / 2,
  easeInCirc: (x: number) => 1 - sqrt(1 - pow(x, 2)),
  easeOutCirc: (x: number) => sqrt(1 - pow(x - 1, 2)),
  easeInOutCirc: (x: number) =>
    x < 0.5 ? (1 - sqrt(1 - pow(2 * x, 2))) / 2 : (sqrt(1 - pow(-2 * x + 2, 2)) + 1) / 2,
  easeInBack: (x: number) => c3 * x ** 3 - c1 * x * x,
  easeOutBack: (x: number) => 1 + c3 * pow(x - 1, 3) + c1 * pow(x - 1, 2),
  easeInOutBack: (x: number) =>
    x < 0.5
      ? (pow(2 * x, 2) * ((c2 + 1) * 2 * x - c2)) / 2
      : (pow(2 * x - 2, 2) * ((c2 + 1) * (x * 2 - 2) + c2) + 2) / 2,
  easeInElastic: (x: number) =>
    x === 0 ? 0 : x === 1 ? 1 : -pow(2, 10 * x - 10) * sin((x * 10 - 10.75) * c4),
  easeOutElastic: (x: number) =>
    x === 0 ? 0 : x === 1 ? 1 : pow(2, -10 * x) * sin((x * 10 - 0.75) * c4) + 1,
  easeInOutElastic: (x: number) =>
    x === 0 ? 0 : x === 1 ? 1 : x < 0.5
      ? -(pow(2, 20 * x - 10) * sin((20 * x - 11.125) * c5)) / 2
      : (pow(2, -20 * x + 10) * sin((20 * x - 11.125) * c5)) / 2 + 1,
  easeInBounce: (x: number) => 1 - bounceOut(1 - x),
  easeOutBounce: bounceOut,
  easeInOutBounce: (x: number) => (x < 0.5 ? (1 - bounceOut(1 - 2 * x)) / 2 : (1 + bounceOut(2 * x - 1)) / 2),
};

/**
 * Cubic bezier easing, identical to CSS cubic-bezier(). Solved with Newton–Raphson + bisection fallback.
 */
export function cubicBezier(x1: number, y1: number, x2: number, y2: number): EaseFn {
  const cx = 3 * x1, bx = 3 * (x2 - x1) - cx, ax = 1 - cx - bx;
  const cy = 3 * y1, by = 3 * (y2 - y1) - cy, ay = 1 - cy - by;
  const sx = (t: number) => ((ax * t + bx) * t + cx) * t;
  const sy = (t: number) => ((ay * t + by) * t + cy) * t;
  const dx = (t: number) => (3 * ax * t + 2 * bx) * t + cx;
  const solve = (x: number) => {
    let t = x;
    for (let i = 0; i < 8; i++) {
      const e = sx(t) - x;
      if (abs(e) < 1e-7) return t;
      const d = dx(t);
      if (abs(d) < 1e-6) break;
      t -= e / d;
    }
    let lo = 0, hi = 1;
    t = x;
    for (let i = 0; i < 60; i++) {
      const v = sx(t);
      if (abs(v - x) < 1e-7) return t;
      if (x > v) lo = t; else hi = t;
      t = (lo + hi) / 2;
    }
    return t;
  };
  const fn: EaseFn = (p: number) => (p <= 0 ? 0 : p >= 1 ? 1 : sy(solve(p)));
  fn.easeName = `cubicBezier(${x1},${y1},${x2},${y2})`;
  return fn;
}

/**
 * Damped harmonic oscillator from 0 -> 1, evaluated in physical seconds.
 * Returns position at time t (seconds).
 */
export function springPosition(t: number, o: SpringOptions = {}): number {
  const m = o.mass ?? 1, k = o.stiffness ?? 170, c = o.damping ?? 18, v0 = -(o.velocity ?? 0);
  const w0 = sqrt(k / m);
  const zeta = c / (2 * sqrt(k * m));
  const x0 = -1; // displacement from target
  let x: number;
  if (zeta < 1) {
    const wd = w0 * sqrt(1 - zeta * zeta);
    x = exp(-zeta * w0 * t) * (x0 * cos(wd * t) + ((v0 + zeta * w0 * x0) / wd) * sin(wd * t));
  } else if (zeta === 1) {
    x = exp(-w0 * t) * (x0 + (v0 + w0 * x0) * t);
  } else {
    const r1 = -w0 * (zeta - sqrt(zeta * zeta - 1));
    const r2 = -w0 * (zeta + sqrt(zeta * zeta - 1));
    const B = (v0 - r1 * x0) / (r2 - r1);
    const A = x0 - B;
    x = A * exp(r1 * t) + B * exp(r2 * t);
  }
  return 1 + x;
}

/** Time (seconds) after which a spring stays within `eps` of its target. */
export function springSettleTime(o: SpringOptions = {}, eps = 0.001): number {
  const dt = 1 / 240;
  let last = 0;
  for (let t = 0; t < 20; t += dt) if (abs(springPosition(t, o) - 1) > eps) last = t;
  return last + dt;
}

/**
 * Spring easing. Inside a keyframe segment the engine passes the segment duration in seconds
 * via `seg` so the spring runs in physical time; residual error at the end of the segment
 * is blended out smoothly so there is never a jump.
 */
export function spring(o: SpringOptions = {}): EaseFn {
  const settle = springSettleTime(o);
  const fn: EaseFn = (p: number) => {
    // used standalone (no segment info): map progress to the spring's own settle time
    return springPosition(p * settle, o) + (1 - springPosition(settle, o)) * p;
  };
  fn.easeName = `spring(${o.mass ?? 1},${o.stiffness ?? 170},${o.damping ?? 18})`;
  fn.spring = o;
  return fn;
}

/** Spring evaluated across a segment of `segSeconds` physical duration. */
export function springInSegment(p: number, segSeconds: number, o: SpringOptions): number {
  const t = p * segSeconds;
  const end = springPosition(segSeconds, o);
  // smoothstep blend of the residual so value reaches exactly 1 at p=1
  const s = p * p * (3 - 2 * p);
  return springPosition(t, o) + (1 - end) * s;
}

const hold: EaseFn = Object.assign((p: number) => (p >= 1 ? 1 : 0), { easeName: 'hold', isHold: true });

// After Effects "Easy Ease": 33.33% influence, 0 velocity on both sides.
const aePresets = {
  easyEase: cubicBezier(0.333, 0, 0.667, 1),
  /** decelerates INTO the keyframe (slow end) */
  easyEaseIn: cubicBezier(0, 0, 0.667, 1),
  /** accelerates OUT of the previous keyframe (slow start) */
  easyEaseOut: cubicBezier(0.333, 0, 1, 1),
  // Curated, "designer" curves that read as premium motion
  smooth: cubicBezier(0.65, 0, 0.35, 1),
  snappy: cubicBezier(0.2, 0.9, 0.1, 1),
  expoOut: cubicBezier(0.16, 1, 0.3, 1),
  expoInOut: cubicBezier(0.87, 0, 0.13, 1),
  swiftOut: cubicBezier(0.55, 0, 0.1, 1),
  anticipate: cubicBezier(0.68, -0.4, 0.32, 1),
  overshoot: cubicBezier(0.34, 1.56, 0.64, 1),
};

/** Short aliases people (and agents) naturally type. */
const aliases = {
  expoIn: penner.easeInExpo, backOut: penner.easeOutBack, backIn: penner.easeInBack, backInOut: penner.easeInOutBack,
  sineInOut: penner.easeInOutSine, circOut: penner.easeOutCirc, elasticOut: penner.easeOutElastic, bounceOut: penner.easeOutBounce,
  easeIn: penner.easeInCubic, easeOut: penner.easeOutCubic, easeInOut: penner.easeInOutCubic,
};
export const easings = { ...penner, ...aePresets, hold, ...aliases } as const;
export type EaseName = keyof typeof easings;

for (const [k, f] of Object.entries(easings)) if (!(f as EaseFn).easeName || (f as EaseFn).easeName!.startsWith('cubicBezier(')) (f as EaseFn).easeName = k;

export const DEFAULT_EASE: EaseName = 'easyEase';

export class EaseError extends Error {
  code = 'E_EASE';
  hint = "use a named ease ('easyEase', 'expoOut', 'smooth', 'snappy', 'backOut', 'hold' …), a bezier [x1,y1,x2,y2], or a spring { stiffness, damping }";
}

/** Normalize anything ease-like into an EaseFn. */
export function toEase(e: EaseLike | undefined | null): EaseFn {
  if (e == null) return easings[DEFAULT_EASE] as EaseFn;
  if (typeof e === 'function') return e as EaseFn;
  if (typeof e === 'string') {
    const f = (easings as Record<string, EaseFn>)[e];
    if (f) return f;
    const m = /^cubic-?bezier\(([^)]+)\)$/i.exec(e);
    if (m) {
      const [a, b, c, d] = m[1].split(',').map(Number);
      return cubicBezier(a, b, c, d);
    }
    const names = Object.keys(easings);
    const q = e.toLowerCase();
    const near = names.map((k) => [k, editDistance(k.toLowerCase(), q)] as const).filter(([k, d]) => d <= 3 || k.toLowerCase().includes(q.replace(/^ease/, ''))).sort((a, b) => a[1] - b[1]).map(([k]) => k);
    throw new EaseError(`Unknown easing "${e}".${near.length ? ` Did you mean ${near.slice(0, 3).map((n) => `'${n}'`).join(' or ')}?` : ''}`);
  }
  if (Array.isArray(e) && e.length === 4) return cubicBezier(e[0], e[1], e[2], e[3]);
  if (typeof e === 'object') return spring(e as SpringOptions);
  throw new EaseError(`Invalid easing ${JSON.stringify(e)}`);
}

export const easingNames = Object.keys(easings) as EaseName[];

/** Levenshtein distance, for "did you mean" suggestions. */
export function editDistance(a: string, b: string): number {
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length];
}
