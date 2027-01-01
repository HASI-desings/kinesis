/**
 * Logo reveals. Each takes an optional `mark` (built-in name or SVG path data in a 200×200 box
 * centred on 0,0), a `name` wordmark and an optional `tagline`.
 */
import { key } from '../src/core/property.ts';
import { path, ellipse, rect, gradient } from '../src/core/shapes.ts';
import { fx } from '../src/core/effects.ts';
import { reveal, decode } from '../src/core/text.ts';
import { ellipsePath } from '../src/core/path.ts';
import { kit, display, label, markPath, type BaseOptions, type PresetResult } from './_kit.ts';

/** name / tagline fall back to the brand kit's when the style is a brand() */
function brandDefaults(o: LogoOptions, k: any): LogoOptions {
  const b = k.st.brand;
  return b ? { ...o, name: o.name ?? b.name, tagline: o.tagline ?? b.tagline } : o;
}

export interface LogoOptions extends BaseOptions {
  /** built-in mark ('prism' | 'orbit' | 'kinesis' | 'spark' | 'hex') or SVG path data (200×200 box, centred) */
  mark?: string;
  name?: string;
  tagline?: string;
  /** mark size in px at 1080 (default 220) */
  size?: number;
}

/** Stroke draws itself on (trim paths), fill floods in, wordmark rises letter by letter. */
export function logoDraw(c: any, o: LogoOptions = {}): PresetResult {
  const k = kit(c, o);
  o = brandDefaults(o, k);
  const sz = (o.size ?? 280) * k.u, sc = sz / 200;
  const name = o.name ?? 'KINESIS';
  const hasName = name.length > 0;
  const size = 92 * k.u;
  const block = sz + (hasName ? 56 * k.u + size : 0) + (o.tagline ? 54 * k.u : 0);
  const markY = k.cy - block / 2 + sz / 2;
  const tDraw = 1.3, tFill = tDraw * 0.7;
  const hold = k.readTime(`${name} ${o.tagline ?? ''}`, 1.6);
  const tEnd = tDraw + 0.6 + hold;
  const out = (from: number) => (k.exit ? [[k.s(tEnd), from, 'hold'], [k.s(tEnd + 0.5), 0, k.exitEase]] : []) as any;
  const d = markPath(o.mark, k);

  const halo = c.shape({
    name: 'halo', position: [k.cx, markY], tags: ['decorative'], blend: 'screen',
    shapes: [ellipse({ size: [sz * 3, sz * 3], fill: gradient.radial([[0, k.P.accent], [1, 'rgba(0,0,0,0)']], [0, 0], sz * 1.5) })],
    opacity: key([[k.s(tFill), 0], [k.s(tDraw + 0.6), 0.16, 'easeOutCubic'], ...out(0.16)]),
  });
  const mark = c.shape({
    name: 'mark', position: [k.cx, markY], scale: key([[0, 0.94 * sc], [k.s(tDraw + 0.5), sc, k.enter]]),
    opacity: key([[0, 1], ...out(1)]),
    shapes: [
      path(d, { fill: gradient.linear([k.P.accent, k.P.accent2], [-100, -100], [100, 100]), fillRule: 'evenodd', fillOpacity: key([[k.s(tFill), 0], [k.s(tDraw + 0.3), 1, 'easeOutCubic']]), stroke: null }),
      // the drawn line: accent while drawing, then becomes an engraving in the background colour
      path(d, { fill: null, stroke: key([[k.s(tFill), k.P.accent], [k.s(tDraw + 0.3), k.P.bg, 'easeOutCubic']]), strokeWidth: key([[0, 5], [k.s(tDraw + 0.3), 4]]),
        lineJoin: 'round', lineCap: 'round', trim: { end: key([[0, 0], [k.s(tDraw), 1, 'easeInOutCubic']]) } }),
    ],
    effects: [fx.glow({ radius: 34, intensity: key([[0, 0.8], [k.s(tDraw), 1, 'easeOutCubic'], [k.s(tDraw + 1.2), 0.3, 'easeInOutSine']]), threshold: 0.25 })],
  });
  const layers: Record<string, any> = { halo, mark };
  const nameY = markY + sz / 2 + 56 * k.u + size / 2;
  if (hasName) {
    layers.name = c.text(k.cap(name), display(k, size, {
      name: 'wordmark', position: [k.cx, nameY], tracking: Math.max(size * 0.14, k.track(size)), fit: [k.safeW, size * 1.6],
      animators: [reveal({ start: k.s(tDraw * 0.55), each: k.s(0.045), duration: k.s(0.8), ease: k.enter, from: { opacity: 0, y: 30 * k.u, blur: 10 } })],
      opacity: key([[0, 1], ...out(1)]),
    }));
  }
  if (o.tagline) {
    layers.tagline = c.text(o.tagline, label(k, 22 * k.u, {
      name: 'tagline', position: [k.cx, nameY + size / 2 + 42 * k.u], fit: [k.safeW, Math.max(44 * k.u, k.minText * 1.25)],
      opacity: key([[k.s(tDraw + 0.2), 0], [k.s(tDraw + 0.8), 1, 'easeOutCubic'], ...out(1)]),
    }));
  }
  return { duration: c.t(k.s(tEnd + (k.exit ? 0.5 : 0))), layers };
}

/** Mark springs in with squash & overshoot, a light sweep crosses it, wordmark slides from behind. */
export function logoSpring(c: any, o: LogoOptions = {}): PresetResult {
  const k = kit(c, o);
  o = brandDefaults(o, k);
  const sz = (o.size ?? 250) * k.u, sc = sz / 200;
  const name = o.name ?? 'KINESIS';
  const size = 136 * k.u;
  const hold = k.readTime(`${name} ${o.tagline ?? ''}`, 1.6);
  const tEnd = 1.6 + hold;
  const gap = 36 * k.u;
  // mark sits left of the wordmark after it moves aside; we estimate wordmark width from glyph count
  const estW = Math.min(k.safeW - sz - gap, name.length * size * 0.62);
  const finalX = k.cx - (estW + gap) / 2;
  const nameX = finalX + sz / 2 + gap;
  const out = k.exit ? [[k.s(tEnd), 1, 'hold'], [k.s(tEnd + 0.45), 0, k.exitEase]] : [];

  const mark = c.shape({
    name: 'mark',
    position: key([[0, [k.cx, k.cy]], [k.s(0.7), [k.cx, k.cy], 'hold'], [k.s(1.25), [finalX, k.cy], 'expoInOut']]),
    scale: key([[0, [0, 0]], [k.s(0.45), [1.18 * sc, 0.86 * sc], { stiffness: 240, damping: 13 }], [k.s(0.7), [sc, sc], { stiffness: 220, damping: 12 }]]),
    rotation: key([[0, -40], [k.s(0.6), 0, { stiffness: 140, damping: 11 }]]),
    opacity: key([[0, 1], ...(out as any)]),
    shapes: [
      path(markPath(o.mark, k), { fill: gradient.linear([k.P.accent, k.P.accent2], [-100, -100], [100, 100]), fillRule: 'evenodd' }),
      // light sweep, clipped to the mark by a luma-free approach: a thin bright bar with screen blend
      rect({ size: [36, 320], rotation: 25, fill: 'rgba(255,255,255,0.55)', blend: 'screen', blur: 6,
        position: key([[k.s(0.9), [-220, 0]], [k.s(1.5), [220, 0], 'easeInOutCubic']]), opacity: key([[k.s(0.9), 0], [k.s(1.0), 1], [k.s(1.4), 1], [k.s(1.5), 0]]) }),
    ],
    masks: [{ path: markPath(o.mark, k) }],
  });
  // wordmark revealed from behind the mark using a rect mask that opens rightwards
  const nameL = c.text(k.cap(name), display(k, size, {
    name: 'wordmark', anchor: 'left', position: key([[k.s(0.95), [nameX - 60 * k.u, k.cy]], [k.s(1.6), [nameX, k.cy], k.enter]]),
    fit: [estW + 40 * k.u, size * 1.4],
    opacity: key([[k.s(0.95), 0], [k.s(1.25), 1, 'easeOutCubic'], ...(out as any)]),
  }));
  const layers: Record<string, any> = { mark, name: nameL };
  if (o.tagline) {
    layers.tagline = c.text(o.tagline, label(k, 26 * k.u, {
      name: 'tagline', anchor: 'left', position: [nameX + 4 * k.u, k.cy + size * 0.62], fit: [Math.max(estW, k.W * 0.93 - nameX), Math.max(40 * k.u, k.minText * 1.25)],
      opacity: key([[k.s(1.4), 0], [k.s(1.9), 1, 'easeOutCubic'], ...(out as any)]),
    }));
  }
  return { duration: c.t(k.s(tEnd + (k.exit ? 0.45 : 0))), layers };
}

/** Digital glitch-in: RGB split, block displacement and a decode of the wordmark, then a clean settle. */
export function logoGlitch(c: any, o: LogoOptions = {}): PresetResult {
  const k = kit(c, { style: 'neon', ...o });
  o = brandDefaults(o, k);
  const sz = (o.size ?? 260) * k.u, sc = sz / 200;
  const name = o.name ?? 'KINESIS';
  const size = 118 * k.u;
  const hold = k.readTime(`${name} ${o.tagline ?? ''}`, 1.6);
  const tEnd = 1.4 + hold;
  const g = (peak: number) => key([[0, peak], [k.s(0.15), peak * 0.4, 'hold'], [k.s(0.2), peak], [k.s(0.55), peak * 0.25, 'hold'], [k.s(0.62), peak * 0.8], [k.s(0.9), 0, 'easeOutCubic'],
    ...(k.exit ? [[k.s(tEnd), 0, 'hold'], [k.s(tEnd + 0.25), peak]] : [])] as any);
  const flick = key([[0, 0], [k.s(0.04), 1, 'hold'], [k.s(0.1), 0.2, 'hold'], [k.s(0.14), 1, 'hold'], [k.s(0.3), 0.5, 'hold'], [k.s(0.34), 1, 'hold'],
    ...(k.exit ? [[k.s(tEnd + 0.15), 1, 'hold'], [k.s(tEnd + 0.2), 0.3, 'hold'], [k.s(tEnd + 0.3), 0, 'hold']] : [])] as any);
  const mark = c.shape({
    name: 'mark', position: [k.cx, k.cy - size * 0.6], scale: sc, opacity: flick,
    shapes: [path(markPath(o.mark, k), { fill: null, stroke: k.P.accent, strokeWidth: 7, lineJoin: 'round', lineCap: 'round' })],
    effects: [fx.glow({ radius: 26, intensity: 1.1, threshold: 0.2 })],
  });
  const word = c.text(k.cap(name), display(k, size, {
    name: 'wordmark', position: [k.cx, k.cy - size * 0.6 + sz * 0.5 + 10 * k.u + size * 0.55], fit: [k.safeW, size * 1.5], opacity: flick,
    animators: [decode({ start: k.s(0.15), each: k.s(0.05), duration: k.s(0.4) })],
  }));
  const layers: Record<string, any> = { mark, name: word };
  if (o.tagline) layers.tagline = c.text(o.tagline, label(k, 26 * k.u, { name: 'tagline', position: [k.cx, k.cy - size * 0.6 + sz * 0.5 + 40 * k.u + size * 1.1], opacity: key([[k.s(1), 0], [k.s(1.5), 1], ...(k.exit ? [[k.s(tEnd), 1, 'hold'], [k.s(tEnd + 0.2), 0]] : [])] as any) }));
  layers.fx = c.adjustment({ name: 'glitch', effects: [fx.glitch({ amount: g(1), blocks: 14, fps: 24 }), fx.chromaticAberration({ amount: g(14), radial: false })] });
  return { duration: c.t(k.s(tEnd + (k.exit ? 0.3 : 0))), layers };
}

/** Particles converge into a burst, the mark pops out of the flash, and sparks drift away. */
export function logoParticles(c: any, o: LogoOptions = {}): PresetResult {
  const k = kit(c, o);
  o = brandDefaults(o, k);
  const sz = (o.size ?? 270) * k.u, sc = sz / 200;
  const name = o.name ?? 'KINESIS';
  const size = 96 * k.u;
  const hold = k.readTime(`${name} ${o.tagline ?? ''}`, 1.6);
  const tPop = 0.9, tEnd = tPop + 0.8 + hold;
  const out = k.exit ? [[k.s(tEnd), 1, 'hold'], [k.s(tEnd + 0.45), 0, k.exitEase]] : [];
  const my = k.cy - (64 * k.u + size + (o.tagline ? 40 * k.u : 0)) / 2;
  // implosion: a ring that shrinks to the centre
  const ring = c.shape({
    name: 'ring', position: [k.cx, my], tags: ['decorative'],
    shapes: [ellipse({ size: key([[0, [900 * k.u, 900 * k.u]], [k.s(tPop), [0, 0], 'easeInExpo']]), fill: null, stroke: k.P.accent2, strokeWidth: key([[0, 1], [k.s(tPop), 10, 'easeInQuad']]), dash: [2, 18] })],
    opacity: key([[0, 0], [k.s(0.25), 0.8], [k.s(tPop), 1], [k.s(tPop + 0.01), 0, 'hold']]),
  });
  const flash = c.shape({
    name: 'flash', position: [k.cx, my], blend: 'add', tags: ['decorative'],
    shapes: [ellipse({ size: key([[k.s(tPop), [0, 0]], [k.s(tPop + 0.5), [700 * k.u, 700 * k.u], 'expoOut']]), fill: gradient.radial([[0, k.P.accent2], [0.35, k.P.accent], [1, 'rgba(0,0,0,0)']], [0, 0], 350 * k.u) })],
    opacity: key([[k.s(tPop), 0.9], [k.s(tPop + 0.6), 0, 'easeOutCubic']]),
  });
  const sparks = c.particles({
    name: 'sparks', position: [k.cx, my], seed: 7, burst: 90, emitFrom: k.s(tPop), emitUntil: k.s(tPop + 0.05),
    life: [0.8, 1.8], speed: [180 * k.u, 720 * k.u], spread: 360, drag: 2.2, gravity: [0, 60 * k.u], size: [2 * k.u, 6 * k.u],
    colors: [k.P.accent, k.P.accent2, k.P.text], shape: 'spark', additive: true, opacityOverLife: [1, 0.8, 0], tags: ['decorative'],
  });
  const mark = c.shape({
    name: 'mark', position: [k.cx, my],
    scale: key([[k.s(tPop), 0], [k.s(tPop + 0.55), sc, { stiffness: 200, damping: 14 }]]),
    opacity: key([[k.s(tPop), 1], ...(out as any)]),
    shapes: [path(markPath(o.mark, k), { fill: k.P.text, fillRule: 'evenodd' })],
  });
  const word = c.text(k.cap(name), display(k, size, {
    name: 'wordmark', position: [k.cx, my + sz * 0.5 + 40 * k.u + size / 2], tracking: Math.max(size * 0.2, k.track(size)), fit: [k.safeW, size * 1.5],
    animators: [reveal({ start: k.s(tPop + 0.25), each: k.s(0.035), duration: k.s(0.6), order: 'center', ease: k.enter, from: { opacity: 0, scale: 0.6, blur: 10 } })],
    opacity: key([[0, 1], ...(out as any)]),
  }));
  const layers: Record<string, any> = { ring, flash, sparks, mark, name: word };
  if (o.tagline) layers.tagline = c.text(o.tagline, label(k, 26 * k.u, { name: 'tagline', position: [k.cx, my + sz * 0.5 + 64 * k.u + size], opacity: key([[k.s(tPop + 0.7), 0], [k.s(tPop + 1.2), 1], ...(out as any)]) }));
  return { duration: c.t(k.s(tEnd + (k.exit ? 0.45 : 0))), layers };
}

/** Cinematic iris: a soft circular mask opens on the mark with god-rays, then settles to a lockup. */
export function logoIris(c: any, o: LogoOptions = {}): PresetResult {
  const k = kit(c, { style: 'luxury', ...o });
  o = brandDefaults(o, k);
  const sz = (o.size ?? 300) * k.u, sc = sz / 200;
  const name = o.name ?? 'MAISON';
  const size = 112 * k.u;
  const hold = k.readTime(`${name} ${o.tagline ?? ''}`, 1.8);
  const tEnd = 2.0 + hold;
  const out = k.exit ? [[k.s(tEnd), 1, 'hold'], [k.s(tEnd + 0.7), 0, k.exitEase]] : [];
  const my = k.cy - (80 * k.u + size + (o.tagline ? 40 * k.u : 0)) / 2;
  const R = Math.hypot(k.W, k.H);
  const glow = c.shape({
    name: 'halo', position: [k.cx, my], tags: ['decorative'], blend: 'screen',
    shapes: [ellipse({ size: [900 * k.u, 900 * k.u], fill: gradient.radial([[0, k.P.accent], [1, 'rgba(0,0,0,0)']], [0, 0], 450 * k.u) })],
    opacity: key([[0, 0], [k.s(1.4), 0.22, 'easeInOutSine'], ...(k.exit ? [[k.s(tEnd), 0.22, 'hold'], [k.s(tEnd + 0.7), 0, k.exitEase]] : [])] as any),
  });
  const mark = c.shape({
    name: 'mark', position: [k.cx, my], scale: key([[0, sc * 1.25], [k.s(2.0), sc, 'easeOutCubic']]),
    shapes: [path(markPath(o.mark, k), { fill: gradient.linear([k.P.accent2, k.P.accent, k.P.accent2], [-100, -100], [100, 100]), fillRule: 'evenodd' })],
    masks: [{ path: ellipsePath(R, R), feather: 120 * k.u, expansion: key([[0, -R / 2], [k.s(1.6), 0, 'easeInOutCubic']]) }],
    effects: [fx.lightRays({ length: key([[0, 0.5], [k.s(1.8), 0.08, 'easeOutCubic']]), intensity: key([[0, 0.9], [k.s(1.8), 0.25, 'easeOutCubic']]), color: k.P.accent2 })],
    opacity: key([[0, 1], ...(out as any)]),
  });
  const word = c.text(k.cap(name), display(k, size, {
    name: 'wordmark', position: [k.cx, my + sz * 0.5 + 50 * k.u + size / 2], fit: [k.safeW, size * 1.5],
    tracking: key([[k.s(0.9), size * 0.6], [k.s(2.4), Math.max(size * 0.28, k.track(size)), 'easeOutCubic']]),
    opacity: key([[k.s(0.9), 0], [k.s(1.8), 1, 'easeOutCubic'], ...(out as any)]),
    effects: [fx.blur({ radius: key([[k.s(0.9), 12], [k.s(1.9), 0, 'easeOutCubic']]) })],
  }));
  const layers: Record<string, any> = { halo: glow, mark, name: word };
  if (o.tagline) layers.tagline = c.text(o.tagline, label(k, 24 * k.u, { name: 'tagline', position: [k.cx, my + sz * 0.5 + 80 * k.u + size], tracking: 24 * 0.5 * k.u, opacity: key([[k.s(1.8), 0], [k.s(2.4), 1], ...(out as any)]) }));
  return { duration: c.t(k.s(tEnd + (k.exit ? 0.7 : 0))), layers };
}
