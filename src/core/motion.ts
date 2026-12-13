/**
 * Motion-design principles as helpers. Each returns a keyframe Track you can assign to any property.
 *
 *   scale: overshoot(0, 1, { start: '0.5s' })
 *   x: anticipate(-400, 0, { start: 'intro' })
 *   rotation: followThrough(key([[0, -30], ['0.4s', 0, 'easeInQuad']]))
 */
import { key, Track } from './property.ts';
import type { TimeLike } from './time.ts';
import type { EaseLike } from './easing.ts';

/** Scale a time literal: scaleTime('0.6s', 0.5) -> '0.3s'. Frames (numbers) scale directly. */
export function scaleTime(t: TimeLike, k: number): TimeLike {
  if (typeof t === 'number') return t * k;
  const m = /^(-?\d*\.?\d+)\s*(ms|s|f|m)?$/.exec(t.trim());
  if (!m) throw new Error(`Cannot scale time "${t}" — use a simple duration like '0.6s' or a frame count`);
  return `${+(parseFloat(m[1]) * k).toFixed(6)}${m[2] ?? 'f'}`;
}

/** Add times: addTime('intro', '0.5s') -> 'intro+0.5s' (resolved later, markers allowed). */
export function addTime(a: TimeLike, b: TimeLike): TimeLike {
  if (typeof a === 'number' && typeof b === 'number') return a + b;
  const bs = typeof b === 'number' ? `${b}f` : b;
  const as = typeof a === 'number' ? `${a}f` : a;
  if (bs.startsWith('-')) return `${as}${bs}`;
  return `${as}+${bs}`;
}

interface Timing { start?: TimeLike; duration?: TimeLike }

/** Goes past the target, then settles back. amount = overshoot fraction of the travel. */
export function overshoot<T extends number | number[]>(from: T, to: T, o: Timing & { amount?: number } = {}): Track<T> {
  const start = o.start ?? 0, dur = o.duration ?? '0.7s', amt = o.amount ?? 0.12;
  const over = lerpV(from, to, 1 + amt) as T;
  return key<T>([
    [start, from],
    [addTime(start, scaleTime(dur, 0.55)), over, 'easeOutCubic'],
    [addTime(start, dur), to, 'easeInOutSine'],
  ]);
}

/** Pulls back in the opposite direction before moving. amount = wind-up fraction. */
export function anticipate<T extends number | number[]>(from: T, to: T, o: Timing & { amount?: number; ease?: EaseLike } = {}): Track<T> {
  const start = o.start ?? 0, dur = o.duration ?? '0.8s', amt = o.amount ?? 0.15;
  const back = lerpV(from, to, -amt) as T;
  return key<T>([
    [start, from],
    [addTime(start, scaleTime(dur, 0.3)), back, 'easeOutSine'],
    [addTime(start, dur), to, o.ease ?? 'expoOut'],
  ]);
}

/** Adds a damped follow-through wobble after each keyframe of a track. */
export function followThrough<T>(track: Track<T>, o: { amp?: number; freq?: number; decay?: number } = {}): Track<T> {
  return track.inertia(o);
}

/** Simple A→B tween with designer defaults. */
export function tween<T>(from: T, to: T, o: Timing & { ease?: EaseLike } = {}): Track<T> {
  const start = o.start ?? 0, dur = o.duration ?? '0.6s';
  return key<T>([[start, from], [addTime(start, dur), to, o.ease ?? 'expoOut']]);
}

/** In → hold → out. Great for opacity of anything that should be read. */
export function inOut<T>(off: T, on: T, o: { start?: TimeLike; in?: TimeLike; hold: TimeLike; out?: TimeLike; easeIn?: EaseLike; easeOut?: EaseLike }): Track<T> {
  const s = o.start ?? 0, din = o.in ?? '0.5s', dout = o.out ?? '0.4s';
  const t1 = addTime(s, din), t2 = addTime(t1, o.hold), t3 = addTime(t2, dout);
  return key<T>([[s, off], [t1, on, o.easeIn ?? 'expoOut'], [t2, on, 'hold'], [t3, off, o.easeOut ?? 'easeInCubic']]);
}

/** Pulse (0→1→0) repeating every `period`. */
export function pulse(o: { period?: TimeLike; low?: number; high?: number } = {}): Track<number> {
  const p = o.period ?? '1s';
  return key<number>([[0, o.low ?? 0], [scaleTime(p, 0.5), o.high ?? 1, 'easeInOutSine'], [p, o.low ?? 0, 'easeInOutSine']]).loopOut('cycle');
}

function lerpV(a: any, b: any, t: number): any {
  if (typeof a === 'number') return a + (b - a) * t;
  return a.map((x: number, k: number) => x + (b[k] - x) * t);
}
