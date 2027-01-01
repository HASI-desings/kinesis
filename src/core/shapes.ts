/**
 * Shape-layer items (AE "Contents"): geometry + fill/stroke + path operators.
 *
 *   c.shape({ position: c.center, shapes: [
 *     rect({ size: [400, 240], radius: 24, fill: '#d4af37',
 *            trim: { end: key([[0, 0], ['1s', 1, 'expoOut']]) } }),
 *   ]})
 */
import type { Prop } from './property.ts';
import { KinesisError } from './errors.ts';
import type { Path } from './path.ts';
import type { Gradient, Vec, BlendMode } from './comp.ts';

export type Paint = string | Gradient | null;

export interface ShapeStyle {
  fill?: Prop<Paint>;
  stroke?: Prop<Paint>;
  strokeWidth?: Prop<number>;
  lineCap?: 'butt' | 'round' | 'square';
  lineJoin?: 'miter' | 'round' | 'bevel';
  /** dash pattern in px, e.g. [12, 8] */
  dash?: Prop<number[]>;
  dashOffset?: Prop<number>;
  /** 0..1 */
  opacity?: Prop<number>;
  fillOpacity?: Prop<number>;
  strokeOpacity?: Prop<number>;
  /** item transform (relative to the layer origin) */
  position?: Prop<Vec>;
  anchor?: Prop<Vec>;
  scale?: Prop<number | Vec>;
  rotation?: Prop<number>;
  /** AE Trim Paths, values 0..1 (offset wraps, 1 = full turn) */
  trim?: { start?: Prop<number>; end?: Prop<number>; offset?: Prop<number>; mode?: 'simultaneous' | 'individual' };
  roundCorners?: Prop<number>;
  /** AE Offset Paths (px, negative shrinks) */
  offsetPath?: Prop<number>;
  /** AE Wiggle Paths */
  wigglePath?: { size: Prop<number>; detail?: number; speed?: number; seed?: number };
  /** AE Repeater */
  repeater?: Repeater;
  blend?: BlendMode;
  /** soft glow-ish blur of just this item (px) */
  blur?: Prop<number>;
  fillRule?: 'nonzero' | 'evenodd';
}

export interface Repeater {
  copies: Prop<number>;
  offset?: Prop<number>;
  position?: Prop<Vec>;
  scale?: Prop<number | Vec>;
  rotation?: Prop<number>;
  anchor?: Prop<Vec>;
  startOpacity?: Prop<number>;
  endOpacity?: Prop<number>;
  /** composite new copies above (default) or below */
  order?: 'above' | 'below';
}

export type ShapeItem =
  | ({ kind: 'rect'; size: Prop<Vec>; radius?: Prop<number> } & ShapeStyle)
  | ({ kind: 'ellipse'; size: Prop<Vec> } & ShapeStyle)
  | ({ kind: 'polygon'; points: Prop<number>; radius: Prop<number>; roundness?: Prop<number> } & ShapeStyle)
  | ({ kind: 'star'; points: Prop<number>; outerRadius: Prop<number>; innerRadius: Prop<number>; roundness?: Prop<number> } & ShapeStyle)
  | ({ kind: 'path'; d: Prop<Path | string>; closed?: boolean } & ShapeStyle)
  | ({ kind: 'group'; items: ShapeItem[] } & ShapeStyle);

type Without<T, K extends string> = Omit<T, K | 'kind'>;
type Item<K extends ShapeItem['kind']> = Extract<ShapeItem, { kind: K }>;

/** Fail at the call site (file:line) instead of rendering nothing from a NaN size. */
function needSize(kind: string, o: any) {
  if (!o || o.size == null) throw new KinesisError('E_SHAPE', `${kind}() needs a size`, { hint: `${kind}({ size: [w, h], fill: '#fff' })${kind === 'ellipse' ? ' — or circle(r, { fill })' : ''}` });
}
export const rect = (o: Without<Item<'rect'>, never>): ShapeItem => (needSize('rect', o), { kind: 'rect', ...o });
export const ellipse = (o: Without<Item<'ellipse'>, never>): ShapeItem => (needSize('ellipse', o), { kind: 'ellipse', ...o });
/** Circle of radius r (static): circle(120, { fill }) or circle({ radius: 120, fill }). For an animated radius use ellipse({ size: key([...]) }). */
export function circle(r: number | (ShapeStyle & { radius: number }), o: ShapeStyle = {}): ShapeItem {
  if (typeof r === 'object' && r) { const { radius, ...rest } = r; r = radius; o = { ...rest, ...o }; }
  if (typeof r !== 'number' || !Number.isFinite(r)) throw new KinesisError('E_SHAPE', `circle() radius must be a number (got ${JSON.stringify(r)})`, { hint: "circle(120, { fill: '#fff' })" });
  return { kind: 'ellipse', size: [r * 2, r * 2], ...o };
}
export const polygon = (o: Without<Item<'polygon'>, never>): ShapeItem => ({ kind: 'polygon', ...o });
export const star = (o: Without<Item<'star'>, never>): ShapeItem => ({ kind: 'star', ...o });
/** Arbitrary path: SVG path data string, Path object, or keyframes of either (morphing). */
export const path = (d: Prop<Path | string>, o: ShapeStyle = {}): ShapeItem => ({ kind: 'path', d, ...o });
/** A straight line from a to b. */
export const line = (a: Vec, b: Vec, o: ShapeStyle = {}): ShapeItem => ({ kind: 'path', d: `M${a[0]} ${a[1]}L${b[0]} ${b[1]}`, fill: null, ...o });
export const group = (items: ShapeItem[], o: ShapeStyle = {}): ShapeItem => ({ kind: 'group', items, ...o });

/** Gradients for fill/stroke/text color. Coordinates are in the item's local space. */
export const gradient = {
  linear(stops: (string | [number, string])[], from: Vec = [-100, 0], to: Vec = [100, 0]): Gradient {
    return { kind: 'gradient', type: 'linear', stops: normStops(stops), from, to };
  },
  radial(stops: (string | [number, string])[], center: Vec = [0, 0], radius = 100): Gradient {
    return { kind: 'gradient', type: 'radial', stops: normStops(stops), from: center, to: [center[0] + radius, center[1]] };
  },
};

function normStops(stops: (string | [number, string])[]): [number, string][] {
  return stops.map((s, k) => (Array.isArray(s) ? s : [stops.length === 1 ? 0 : k / (stops.length - 1), s]));
}
