/**
 * Transitions between two comps. Each plays `from`, then `to`, joined by the transition:
 *
 *   const a = comp({...}, ...), b = comp({...}, ...);     // same size as the parent
 *   push(c, { from: a, to: b, at: '3s', duration: 0.8 });
 *
 * `at` is when the transition starts (default: from.duration − duration). `to` starts playing at `at`.
 * Returned duration = at + to.duration, so transitions chain with c.seq().
 * `card(c, { title })` makes a quick placeholder comp for storyboards.
 */
import { comp, type Comp } from '../src/core/comp.ts';
import { key } from '../src/core/property.ts';
import { rect, ellipse, gradient } from '../src/core/shapes.ts';
import { fx } from '../src/core/effects.ts';
import { ellipsePath } from '../src/core/path.ts';
import type { TimeLike } from '../src/core/time.ts';
import { kit, display, label, type BaseOptions, type PresetResult } from './_kit.ts';

export interface TransitionOptions extends BaseOptions {
  from: Comp;
  to: Comp;
  /** when the transition starts (default: end of `from` minus duration) */
  at?: TimeLike;
  /** transition length in seconds (each has a tasteful default) */
  duration?: number;
}

function setup(c: any, o: TransitionOptions, defDur: number) {
  const k = kit(c, o);
  const d = (o.duration ?? defDur) / (o.speed ?? 1);
  const dF = Math.round(d * c.fps);
  const at = o.at != null ? c.t(o.at) : Math.max(0, o.from.duration - dF);
  const s = (sec: number) => at / c.fps + sec * d; // absolute seconds at fraction `sec` of the transition
  return { k, d, dF, at, s, sec: (x: number) => `${+x.toFixed(4)}s` };
}

/** A storyboard card: background, kicker number, big title, a slow drift. Same size/fps as the parent. */
export function card(c: any, o: BaseOptions & { title?: string; kicker?: string; duration?: TimeLike } = {}): Comp {
  return comp({ name: `card:${o.title ?? ''}`, width: c.width, height: c.height, fps: c.fps, duration: o.duration ?? '4s', background: kit(c, o).P.bg }, (cc) => {
    const k = kit(cc, o);
    cc.shape({ name: 'orb', position: [k.W * 0.72, k.H * 0.3], tags: ['decorative'], blend: 'screen',
      shapes: [ellipse({ size: [k.W * 0.9, k.W * 0.9], fill: gradient.radial([[0, k.P.accent], [1, 'rgba(0,0,0,0)']], [0, 0], k.W * 0.45) })],
      opacity: 0.25, x: key([[0, k.W * 0.72], [cc.duration, k.W * 0.62, 'linear']]) });
    cc.text(k.cap(o.title ?? 'Scene'), display(k, 180 * k.u, { name: 'title', fit: [k.safeW, k.safeH * 0.5],
      x: key([[0, k.cx + 30 * k.u], [cc.duration, k.cx - 30 * k.u, 'linear']]) }));
    cc.text(o.kicker ?? '01', label(k, 26 * k.u, { name: 'kicker', anchor: 'left', position: [k.W * 0.075, k.H * 0.1], color: k.P.accent }));
  });
}

/** Accent panel sweeps across at an angle, covering A and uncovering B. Crisp and graphic. */
export function wipe(c: any, o: TransitionOptions & { angle?: number; color?: string } = {} as any): PresetResult {
  const { k, at, s, sec } = setup(c, o, 1.1);
  const ang = o.angle ?? 12;
  const W = k.W, H = k.H;
  const mid = s(0.5);
  const A = c.precomp(o.from, { name: 'from', out: sec(mid) });
  const B = c.at(at, () => c.precomp(o.to, { name: 'to', in: sec(mid - at / c.fps) }));
  const pw = W * 1.4;
  const panel = c.shape({
    name: 'panel', tags: ['decorative'], rotation: ang,
    shapes: [rect({ size: [pw, H * 2], fill: o.color ?? k.P.accent }), rect({ size: [24 * k.u, H * 2], position: [-pw / 2 - 40 * k.u, 0], fill: k.P.accent2 })],
    position: key([[sec(s(0)), [-pw, H / 2]], [sec(mid), [W / 2, H / 2], 'expoIn'], [sec(s(1)), [W + pw, H / 2], 'expoOut']]),
    motionBlur: true,
  });
  return { duration: at + o.to.duration, layers: { from: A, to: B, panel } };
}

/** A slides out, B slides in from the opposite side, with real motion blur. */
export function push(c: any, o: TransitionOptions & { direction?: 'left' | 'right' | 'up' | 'down' } = {} as any): PresetResult {
  const { k, at, s, sec } = setup(c, o, 0.75);
  const dir = o.direction ?? 'left';
  const v = { left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1] }[dir];
  const off = [v[0] * k.W, v[1] * k.H];
  const C = [k.cx, k.cy];
  const ease = 'expoInOut';
  const ang = dir === 'left' || dir === 'right' ? 0 : 90;
  const blur = (t0: number) => fx.directionalBlur({ angle: ang, length: key([[sec(s(0) - t0), 0], [sec(s(0.5) - t0), 90 * k.u, 'easeInCubic'], [sec(s(1) - t0), 0, 'easeOutCubic']]) });
  const A = c.precomp(o.from, { name: 'from', out: sec(s(1)), effects: [blur(0)],
    position: key([[sec(s(0)), C], [sec(s(1)), [C[0] + off[0], C[1] + off[1]], ease]]) });
  const B = c.at(at, () => c.precomp(o.to, { name: 'to', effects: [blur(at / c.fps)],
    position: key([[0, [C[0] - off[0], C[1] - off[1]]], [sec(s(1) - at / c.fps), C, ease]]) }));
  return { duration: at + o.to.duration, layers: { from: A, to: B } };
}

/** Iris: B opens from a dot that pauses as a circle, then expands past the frame edges; an accent ring leads. */
export function morph(c: any, o: TransitionOptions & { center?: [number, number] } = {} as any): PresetResult {
  const { k, at, s, sec } = setup(c, o, 1.0);
  const ctr = o.center ?? [k.cx, k.cy];
  const A = c.precomp(o.from, { name: 'from', out: sec(s(1)),
    scale: key([[sec(s(0)), 1], [sec(s(1)), 0.92, 'easeInOutCubic']]) });
  const tLocal = (x: number) => sec(s(x) - at / c.fps);
  const big = Math.hypot(k.W, k.H) * 1.05;
  // mask path is relative to the precomp's anchor (its centre)
  const dx = ctr[0] - k.cx, dy = ctr[1] - k.cy;
  const circle = (r: number) => ({ kind: 'path' as const, contours: ellipsePath(r * 2, r * 2).contours.map((cn) => ({ ...cn, v: cn.v.map((p) => ({ ...p, p: [p.p[0] + dx, p.p[1] + dy] as [number, number] })) })) });
  const B = c.at(at, () => c.precomp(o.to, { name: 'to',
    masks: [{ path: key([[0, circle(4 * k.u)], [tLocal(0.45), circle(k.H * 0.22), 'easeOutCubic'], [tLocal(1), circle(big / 2 + Math.hypot(dx, dy)), 'expoIn']]) as any, feather: 1 }],
    scale: key([[0, 1.25], [tLocal(1), 1, 'expoOut']]) }));
  const ring = c.at(at, () => c.shape({
    name: 'ring', position: ctr, tags: ['decorative'],
    shapes: [ellipse({ size: key([[0, [0, 0]], [tLocal(0.45), [k.H * 0.44 + 30 * k.u, k.H * 0.44 + 30 * k.u], 'easeOutCubic'], [tLocal(0.9), [big * 1.2, big * 1.2], 'expoIn']]), fill: null, stroke: k.P.accent, strokeWidth: 3 * k.u })],
    opacity: key([[0, 0], [tLocal(0.1), 1], [tLocal(0.85), 1], [tLocal(1), 0]]),
    out: tLocal(1.01),
  }));
  return { duration: at + o.to.duration, layers: { from: A, to: B, ring } };
}

/** Hard digital cut: block glitches and RGB split spike around the cut point. */
export function glitch(c: any, o: TransitionOptions = {} as any): PresetResult {
  const { at, s, sec } = setup(c, o, 0.5);
  const mid = s(0.5);
  const A = c.precomp(o.from, { name: 'from', out: sec(mid) });
  const B = c.at(at, () => c.precomp(o.to, { name: 'to', in: sec(mid - at / c.fps) }));
  const spike = (peak: number) => key([[sec(s(0)), 0], [sec(s(0.4)), peak, 'easeInQuad'], [sec(s(0.5)), peak * 1.2, 'hold'], [sec(s(0.6)), peak * 0.7], [sec(s(1)), 0, 'easeOutCubic']]);
  const fxL = c.adjustment({ name: 'glitch', in: sec(s(0)), out: sec(s(1)),
    effects: [fx.glitch({ amount: spike(1), blocks: 18, fps: 30 }), fx.chromaticAberration({ amount: spike(18), radial: false }), fx.directionalBlur({ angle: 0, length: spike(24) })] });
  return { duration: at + o.to.duration, layers: { from: A, to: B, fx: fxL } };
}

/** Liquid fill: a wobbling accent blob rises and floods the frame, B is revealed inside a second blob. */
export function liquid(c: any, o: TransitionOptions & { color?: string } = {} as any): PresetResult {
  const { k, at, s, sec } = setup(c, o, 1.3);
  const A = c.precomp(o.from, { name: 'from', out: sec(s(1)) });
  const R = Math.hypot(k.W, k.H) * 1.3;
  const blob = (nm: string, t0: number, t1: number, fill: string, visible = true) => c.shape({
    name: nm, position: [k.cx, k.H * 1.05], tags: ['decorative'], visible,
    shapes: [ellipse({ size: [R, R], fill })],
    // soft liquid wobble: non-uniform scale that settles as it fills
    scale: key([[sec(s(t0)), [0, 0]], [sec(s(t0 + (t1 - t0) * 0.55)), [0.42, 0.36], 'easeInOutCubic'], [sec(s(t1)), [1, 1], 'easeOutBack']]),
    rotation: key([[sec(s(t0)), -8], [sec(s(t1)), 4, 'easeInOutSine']]),
    y: key([[sec(s(t0)), k.H * 1.05], [sec(s(t1)), k.cy, 'easeInOutCubic']]),
    out: sec(s(1.02)),
  });
  const lead = blob('liquid', 0, 0.75, o.color ?? k.P.accent);
  const matte = blob('liquidMatte', 0.2, 1.0, '#ffffff', false);
  const B = c.at(at, () => c.precomp(o.to, { name: 'to', matte: { layer: matte, mode: 'alpha' }, out: sec(s(1.02) - at / c.fps) }));
  // after the flood, B continues unmatted
  const B2 = c.at(at, () => c.precomp(o.to, { name: 'toFull', in: sec(s(1.0) - at / c.fps) }));
  return { duration: at + o.to.duration, layers: { from: A, liquid: lead, matte, to: B, toFull: B2 } };
}

/** Zoom-through: A rushes towards camera with radial blur and a flash, B lands from the other side. */
export function zoomBlur(c: any, o: TransitionOptions = {} as any): PresetResult {
  const { at, s, sec } = setup(c, o, 0.7);
  const mid = s(0.5);
  const A = c.precomp(o.from, { name: 'from', out: sec(mid),
    scale: key([[sec(s(0)), 1], [sec(mid), 2.6, 'easeInExpo']]),
    effects: [fx.radialBlur({ amount: key([[sec(s(0)), 0], [sec(mid), 0.55, 'easeInCubic']]), type: 'zoom' })] });
  const tl = (x: number) => sec(x - at / c.fps);
  const B = c.at(at, () => c.precomp(o.to, { name: 'to', in: tl(mid),
    scale: key([[tl(mid), 1.9], [tl(s(1)), 1, 'expoOut']]),
    effects: [fx.radialBlur({ amount: key([[tl(mid), 0.5], [tl(s(1)), 0, 'easeOutCubic']]), type: 'zoom' })] }));
  const flash = c.solid({ name: 'flash', color: '#ffffff', blend: 'add', tags: ['decorative'], in: sec(s(0.3)), out: sec(s(0.8)),
    opacity: key([[sec(s(0.3)), 0], [sec(mid), 0.55, 'easeInQuad'], [sec(s(0.8)), 0, 'easeOutCubic']]) });
  return { duration: at + o.to.duration, layers: { from: A, to: B, flash } };
}

