/**
 * Living backgrounds. Put them first (bottom of the stack). They loop or drift for `duration`
 * seconds (default 8) and never compete with content: low contrast, slow motion, tagged decorative.
 */
import { key } from '../src/core/property.ts';
import { ellipse, line, gradient, group } from '../src/core/shapes.ts';
import { fx } from '../src/core/effects.ts';
import { kit, type BaseOptions, type PresetResult } from './_kit.ts';

interface BgOptions extends BaseOptions { duration?: number; intensity?: number }

/** Soft mesh gradient: large blurred orbs in the palette drift slowly; grain + vignette for a filmic finish. */
export function bgGradient(c: any, o: BgOptions = {}): PresetResult {
  const k = kit(c, o);
  const dur = o.duration ?? 8;
  const I = o.intensity ?? 1;
  const r = c.rng('bgGradient');
  const D = Math.max(k.W, k.H);
  const cols = [k.P.accent, k.P.accent2, k.P.series[2] ?? k.P.accent, k.P.series[3] ?? k.P.accent2];
  const layers: Record<string, any> = {};
  layers.base = c.solid({ name: 'bgBase', color: k.P.bg, tags: ['decorative'] });
  cols.forEach((col, i) => {
    const x0 = r.range(0.1, 0.9) * k.W, y0 = r.range(0.1, 0.9) * k.H;
    const ang = r.range(0, Math.PI * 2), dist = D * 0.18;
    layers[`orb${i}`] = c.shape({
      name: `orb${i}`, tags: ['decorative'], blend: 'screen', opacity: 0.32 * I,
      position: key([[0, [x0, y0]], [k.s(dur), [x0 + Math.cos(ang) * dist, y0 + Math.sin(ang) * dist], 'easeInOutSine']]),
      shapes: [ellipse({ size: [D * 0.75, D * 0.75], fill: gradient.radial([[0, col], [0.55, col + '66'], [1, col + '00']], [0, 0], D * 0.375) })],
      scale: key([[0, 0.9 + r.range(0, 0.2)], [k.s(dur), 1.1 - r.range(0, 0.2), 'easeInOutSine']]),
    });
  });
  layers.finish = c.adjustment({ name: 'bgFinish', tags: ['decorative'], effects: [fx.vignette({ amount: 0.45, softness: 0.8 }), fx.filmGrain({ amount: 0.05, size: 1.2 })] });
  return { duration: c.t(k.s(dur)), layers };
}

/** Retro-future perspective grid scrolling towards camera, with a glowing horizon. */
export function bgGrid(c: any, o: BgOptions & { horizon?: number } = {}): PresetResult {
  const k = kit(c, { style: 'neon', ...o });
  const dur = o.duration ?? 8;
  const hz = (o.horizon ?? 0.52) * k.H;
  const layers: Record<string, any> = {};
  layers.base = c.solid({ name: 'bgBase', color: k.P.bg, tags: ['decorative'] });
  // circle whose gradient reaches zero exactly at its edge, squashed by scale: no hard rim
  const R = k.W * 0.8;
  layers.sky = c.shape({ name: 'horizonGlow', position: [k.cx, hz], scale: [1, 0.42], tags: ['decorative'], blend: 'screen',
    shapes: [ellipse({ size: [R * 2, R * 2], fill: gradient.radial([[0, k.P.accent + 'aa'], [0.35, k.P.accent + '55'], [1, k.P.accent + '00']], [0, 0], R) })], opacity: 0.6 * (o.intensity ?? 1) });
  // floor grid: vertical lines converge to a vanishing point; horizontal lines spaced by 1/z and scrolling
  const vert: any[] = [];
  // the floor fans out to ±EXT so its far edge sits past the screen edge; spacing stays W/13.75
  const EXT = 8, N = 110;
  for (let i = -N; i <= N; i++) {
    const xb = k.cx + i * (k.W / N) * EXT;
    // start where the farthest row sits (z = 25) so lines never pile into a bright spike at the vanishing point
    const f = 0.04, x1 = (xb - k.cx);
    vert.push(line([x1 * f, (k.H - hz) * f], [x1, k.H - hz], { stroke: k.P.accent2, strokeWidth: 1.5 * k.u, strokeOpacity: 0.5 }));
  }
  layers.gridV = c.shape({ name: 'gridV', position: [k.cx, hz], tags: ['decorative'], shapes: [group(vert)] });
  const rows = 14;
  for (let j = 0; j < rows; j++) {
    // z goes from far (large) to near; scroll by shifting phase over time, looping each row period
    // depth of row j at time t: 0 far → 1 near; its width matches the vertical fan at that depth
    const depth = (t: number) => {
      const ph = ((j + (t * (o.speed ?? 1)) / 0.9) % rows) / rows;
      return { ph, z: 1 / (0.04 + ph * ph * 0.96) };
    };
    layers[`row${j}`] = c.shape({
      name: `row${j}`, tags: ['decorative'],
      position: ((ctx: any) => [k.cx, hz + (k.H - hz) / depth(ctx.time).z]) as any,
      scale: ((ctx: any) => [1 / depth(ctx.time).z, 1]) as any,
      opacity: ((ctx: any) => Math.min(1, depth(ctx.time).ph * 3) * 0.8) as any,
      shapes: [line([-k.W * EXT, 0], [k.W * EXT, 0], { stroke: k.P.accent2, strokeWidth: 1.5 * k.u })],
    });
  }
  layers.fog = c.adjustment({ name: 'bgFinish', tags: ['decorative'], effects: [fx.glow({ radius: 18, intensity: 0.6, threshold: 0.2 }), fx.vignette({ amount: 0.5, softness: 0.7 })] });
  return { duration: c.t(k.s(dur)), layers };
}

/** Bokeh: soft out-of-focus lights drifting upward over a deep gradient. Calm, premium, loopable feel. */
export function bgBokeh(c: any, o: BgOptions & { count?: number } = {}): PresetResult {
  const k = kit(c, { style: 'luxury', ...o });
  const dur = o.duration ?? 8;
  const layers: Record<string, any> = {};
  layers.base = c.solid({ name: 'bgBase', color: k.P.bg, tags: ['decorative'] });
  const RW = k.W * 0.9;
  layers.wash = c.shape({ name: 'wash', position: [k.cx, k.H * 1.1], scale: [1, (k.H * 0.7) / RW], tags: ['decorative'], blend: 'screen',
    shapes: [ellipse({ size: [RW * 2, RW * 2], fill: gradient.radial([[0, k.P.accent + '55'], [0.5, k.P.accent + '22'], [1, k.P.accent + '00']], [0, 0], RW) })] });
  layers.bokeh = c.particles({
    name: 'bokeh', seed: 11, position: [k.cx, k.H * 1.05], tags: ['decorative'],
    emitterShape: 'line', emitterSize: [k.W * 1.2, 0], rate: (o.count ?? 18) / 1, emitFrom: '-8s',
    life: [6, 10], speed: [30 * k.u, 90 * k.u], direction: -90, spread: 25, drag: 0.1,
    size: [20 * k.u, 90 * k.u], sizeOverLife: [0.8, 1, 1.1], opacityOverLife: [0, 0.35, 0],
    colors: [k.P.accent, k.P.accent2, k.P.text], shape: 'circle', additive: true,
    turbulence: { amount: 30 * k.u, scale: 0.002, speed: 0.2 },
    effects: [fx.blur({ radius: 6 })],
  });
  layers.finish = c.adjustment({ name: 'bgFinish', tags: ['decorative'], effects: [fx.vignette({ amount: 0.5, softness: 0.75 }), fx.filmGrain({ amount: 0.04 })] });
  return { duration: c.t(k.s(dur)), layers };
}
