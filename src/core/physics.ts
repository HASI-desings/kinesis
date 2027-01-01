/**
 * Deterministic 2D rigid-body physics for motion design: drops, bounces, piles, knock-overs.
 *
 *   const world = c.physics({ gravity: 2400, bounds: 'floor' });
 *   const ball = world.body({ shape: 'circle', radius: 40, position: [400, -100], restitution: 0.7 });
 *   c.shape({ position: ball.position, rotation: ball.rotation, shapes: [circle(40, { fill: '#f43f5e' })] });
 *
 * The whole timeline is simulated once, lazily, at a fixed step (comp fps × substeps) with no
 * wall-clock or Math.random: frame N is identical every render, on every worker. Sub-frame queries
 * (motion blur) interpolate between steps.
 *
 * Solver: SAT contact manifolds (polygon clipping, 2 points), circle/polygon closest features,
 * sequential impulses with accumulated clamping, Coulomb friction, restitution, split position
 * correction on fresh contacts, and sleeping so settled piles freeze instead of creeping.
 */
import { KinesisError } from './errors.ts';
import { toFrames, type TimeLike } from './time.ts';
import type { Comp } from './comp.ts';
import type { ExprCtx } from './property.ts';

type V = [number, number];
const add = (a: V, b: V): V => [a[0] + b[0], a[1] + b[1]];
const sub = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1]];
const mul = (a: V, s: number): V => [a[0] * s, a[1] * s];
const dot = (a: V, b: V) => a[0] * b[0] + a[1] * b[1];
const cross = (a: V, b: V) => a[0] * b[1] - a[1] * b[0];
const crossSV = (s: number, v: V): V => [-s * v[1], s * v[0]];
const rot = (v: V, c: number, s: number): V => [c * v[0] - s * v[1], s * v[0] + c * v[1]];

export interface BodyOptions {
  shape: 'circle' | 'box' | 'polygon';
  radius?: number;
  size?: [number, number];
  /** polygon vertices around the centre (convex, any winding) */
  points?: number[][];
  position: number[];
  /** degrees */
  rotation?: number;
  velocity?: number[];
  /** degrees / second */
  angularVelocity?: number;
  /** 0 = dead stop, 1 = perfectly bouncy */
  restitution?: number;
  friction?: number;
  density?: number;
  static?: boolean;
  /** when the body appears and starts simulating */
  spawn?: TimeLike;
  name?: string;
}

export interface PhysicsOptions {
  /** px/s² downward, or a vector. Default 2200 (reads as real at 1080p) */
  gravity?: number | number[];
  /** 'floor' | 'box' (floor + walls) | 'none', or a custom rectangle [x, y, w, h] */
  bounds?: 'floor' | 'box' | 'none' | number[];
  /** floor y, default comp height */
  floor?: number;
  substeps?: number;
  iterations?: number;
  /** linear velocity damping per second (air) */
  damping?: number;
}

interface Body {
  id: number;
  opts: BodyOptions;
  circle: boolean;
  r: number;
  local: V[]; // polygon verts (local), CCW
  normals: V[];
  x: V; a: number; v: V; w: number;
  im: number; iI: number;
  e: number; mu: number;
  spawn: number; // step index
  active: boolean;
  sleepT: number;
  bound: number; // bounding radius
}

interface ContactPt { p: V; depth: number; ra: V; rb: V; mn: number; mt: number; bias: number; jn: number; jt: number }
interface Contact { A: Body; B: Body; n: V; pts: ContactPt[] }

function convexHullCCW(pts: V[]): V[] {
  const p = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (p.length < 3) return p;
  const lo: V[] = [], hi: V[] = [];
  for (const q of p) { while (lo.length >= 2 && cross(sub(lo[lo.length - 1], lo[lo.length - 2]), sub(q, lo[lo.length - 2])) <= 0) lo.pop(); lo.push(q); }
  for (let i = p.length - 1; i >= 0; i--) { const q = p[i]; while (hi.length >= 2 && cross(sub(hi[hi.length - 1], hi[hi.length - 2]), sub(q, hi[hi.length - 2])) <= 0) hi.pop(); hi.push(q); }
  return lo.slice(0, -1).concat(hi.slice(0, -1));
}

export class PhysicsWorld {
  private bodies: Body[] = [];
  private frames: { x: V; a: number; active: boolean }[][] | null = null;
  private g: V;
  private sub: number;
  private iters: number;
  private damping: number;

  constructor(private comp: Comp, private o: PhysicsOptions = {}) {
    const g = o.gravity ?? 2200;
    this.g = Array.isArray(g) ? [g[0], g[1]] : [0, g];
    this.sub = Math.max(1, Math.round(o.substeps ?? 8));
    this.iters = Math.max(1, Math.round(o.iterations ?? 20));
    this.damping = o.damping ?? 0.05;
    const W = comp.width, H = comp.height, T = 400;
    const bounds = o.bounds ?? 'floor';
    const floor = o.floor ?? H;
    const wall = (x: number, y: number, w: number, h: number) => this.addBody({ shape: 'box', size: [w, h], position: [x, y], static: true, friction: 0.6, restitution: 0.3, name: 'wall' });
    if (Array.isArray(bounds)) {
      const [x, y, w, h] = bounds;
      wall(x + w / 2, y + h + T / 2, w + 2 * T, T); wall(x - T / 2, y + h / 2, T, h + 2 * T); wall(x + w + T / 2, y + h / 2, T, h + 2 * T); wall(x + w / 2, y - T / 2, w + 2 * T, T);
    } else if (bounds !== 'none') {
      wall(W / 2, floor + T / 2, W * 4, T);
      if (bounds === 'box') { wall(-T / 2, floor / 2 - H, T, H * 4); wall(W + T / 2, floor / 2 - H, T, H * 4); }
    }
  }

  private addBody(o: BodyOptions): Body {
    if (!Array.isArray(o.position) || !o.position.every(Number.isFinite)) throw new KinesisError('E_PHYSICS', 'body() needs position: [x, y]', { hint: "world.body({ shape: 'circle', radius: 40, position: [960, 100] })" });
    let local: V[] = [], r = 0, area = 0, inertiaPerMass = 0, circle = false;
    if (o.shape === 'circle') {
      r = o.radius ?? 0;
      if (!(r > 0)) throw new KinesisError('E_PHYSICS', 'circle body needs radius > 0');
      circle = true; area = Math.PI * r * r; inertiaPerMass = (r * r) / 2;
    } else {
      let pts: V[];
      if (o.shape === 'box') {
        const [w, h] = o.size ?? [0, 0];
        if (!(w > 0 && h > 0)) throw new KinesisError('E_PHYSICS', 'box body needs size: [w, h]');
        pts = [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]];
      } else {
        if (!o.points || o.points.length < 3) throw new KinesisError('E_PHYSICS', 'polygon body needs at least 3 points');
        pts = convexHullCCW(o.points.map((p) => [p[0], p[1]] as V));
      }
      // centroid, area and inertia of the polygon
      let A = 0, cx = 0, cy = 0, I = 0;
      for (let i = 0; i < pts.length; i++) {
        const p = pts[i], q = pts[(i + 1) % pts.length], c = cross(p, q);
        A += c / 2; cx += ((p[0] + q[0]) * c) / 6; cy += ((p[1] + q[1]) * c) / 6;
        I += (c * (dot(p, p) + dot(p, q) + dot(q, q))) / 12;
      }
      cx /= A; cy /= A;
      if (A < 0) { pts.reverse(); A = -A; I = -I; }
      local = pts.map((p) => [p[0] - cx, p[1] - cy] as V);
      area = A; inertiaPerMass = I / A - (cx * cx + cy * cy);
      r = Math.max(...local.map((p) => Math.hypot(p[0], p[1])));
    }
    const normals = local.map((p, i) => { const q = local[(i + 1) % local.length], e = sub(q, p), l = Math.hypot(e[0], e[1]); return [e[1] / l, -e[0] / l] as V; });
    const stat = !!o.static;
    const m = area * (o.density ?? 1) * 1e-3;
    const b: Body = {
      id: this.bodies.length, opts: o, circle, r, local, normals,
      x: [o.position[0], o.position[1]], a: ((o.rotation ?? 0) * Math.PI) / 180,
      v: [o.velocity?.[0] ?? 0, o.velocity?.[1] ?? 0], w: ((o.angularVelocity ?? 0) * Math.PI) / 180,
      im: stat ? 0 : 1 / m, iI: stat ? 0 : 1 / (m * Math.max(1e-6, inertiaPerMass)),
      e: o.restitution ?? 0.35, mu: o.friction ?? 0.5,
      spawn: o.spawn != null ? Math.round(toFrames(o.spawn, { fps: this.comp.fps }) * this.sub) : 0,
      active: false, sleepT: 0, bound: r,
    };
    this.bodies.push(b);
    this.frames = null;
    return b;
  }

  /** Add a body. Returns handles for layer props: position, rotation, plus at(frame) for custom use. */
  body(o: BodyOptions) {
    const b = this.addBody(o);
    const state = (f: number) => this.stateAt(b.id, f);
    const frame = () => (this.comp as any).currentFrame as number;
    return {
      /** position expression [x, y] */
      position: (_: ExprCtx) => state(frame()).x as number[],
      /** rotation expression (degrees) */
      rotation: (_: ExprCtx) => (state(frame()).a * 180) / Math.PI,
      /** opacity 0 before spawn, 1 after */
      visible: (_: ExprCtx) => (state(frame()).active ? 1 : 0),
      at: (compFrame: number) => { const s = state(compFrame); return { position: s.x, rotation: (s.a * 180) / Math.PI, active: s.active }; },
      get id() { return b.id; },
      /** SVG path of the body outline around its centre of mass (draw polygons with this so they line up) */
      path: b.circle ? undefined : 'M' + b.local.map((p) => `${+p[0].toFixed(3)} ${+p[1].toFixed(3)}`).join(' L') + ' Z',
    };
  }

  // ---------------------------------------------------------------- simulation
  private stateAt(id: number, f: number) {
    if (!this.frames) this.simulate();
    const F = this.frames!;
    const fi = Math.max(0, Math.min(F.length - 1, f * this.sub));
    const a = Math.floor(fi), b2 = Math.min(F.length - 1, a + 1), t = fi - a;
    const A = F[a][id], B = F[b2][id];
    return { x: [A.x[0] + (B.x[0] - A.x[0]) * t, A.x[1] + (B.x[1] - A.x[1]) * t] as V, a: A.a + (B.a - A.a) * t, active: A.active };
  }

  private simulate() {
    const steps = Math.ceil(this.comp.duration * this.sub) + 1;
    const dt = 1 / (this.comp.fps * this.sub);
    const B = this.bodies;
    for (const b of B) { b.x = [b.opts.position[0], b.opts.position[1]]; b.a = ((b.opts.rotation ?? 0) * Math.PI) / 180; b.v = [b.opts.velocity?.[0] ?? 0, b.opts.velocity?.[1] ?? 0]; b.w = ((b.opts.angularVelocity ?? 0) * Math.PI) / 180; b.active = b.spawn <= 0; b.sleepT = 0; }
    const out: { x: V; a: number; active: boolean }[][] = [];
    const snap = () => out.push(B.map((b) => ({ x: [b.x[0], b.x[1]] as V, a: b.a, active: b.active })));
    snap();
    for (let s = 1; s < steps; s++) {
      for (const b of B) if (!b.active && b.spawn <= s) b.active = true;
      const live = B.filter((b) => b.active);
      // integrate forces
      const damp = Math.exp(-this.damping * dt);
      for (const b of live) if (b.im > 0 && b.sleepT < 0.5) { b.v = add(mul(b.v, damp), mul(this.g, dt)); b.w *= damp; }
      // contacts
      const contacts: Contact[] = [];
      for (let i = 0; i < live.length; i++) for (let j = i + 1; j < live.length; j++) {
        const A = live[i], Bb = live[j];
        if (A.im === 0 && Bb.im === 0) continue;
        if ((A.im === 0 || A.sleepT >= 0.5) && (Bb.im === 0 || Bb.sleepT >= 0.5)) continue;
        const d = sub(Bb.x, A.x);
        if (Math.abs(d[0]) > A.bound + Bb.bound || Math.abs(d[1]) > A.bound + Bb.bound) continue;
        const c = collide(A, Bb);
        if (c) contacts.push(c);
      }
      // wake anything touched by an awake body
      for (const c of contacts) { if (c.A.sleepT < 0.5 || c.B.sleepT < 0.5) { if (c.A.im) c.A.sleepT = Math.min(c.A.sleepT, 0.49); if (c.B.im) c.B.sleepT = Math.min(c.B.sleepT, 0.49); } }
      // pre-step
      for (const c of contacts) {
        const { A, B: Bb, n } = c, t: V = [-n[1], n[0]];
        for (const p of c.pts) {
          p.ra = sub(p.p, A.x); p.rb = sub(p.p, Bb.x);
          const rnA = cross(p.ra, n), rnB = cross(p.rb, n), rtA = cross(p.ra, t), rtB = cross(p.rb, t);
          p.mn = 1 / (A.im + Bb.im + A.iI * rnA * rnA + Bb.iI * rnB * rnB);
          p.mt = 1 / (A.im + Bb.im + A.iI * rtA * rtA + Bb.iI * rtB * rtB);
          const dv = sub(add(Bb.v, crossSV(Bb.w, p.rb)), add(A.v, crossSV(A.w, p.ra)));
          const vn = dot(dv, n);
          const e = Math.max(A.e, Bb.e);
          p.bias = vn < -60 ? -e * vn : 0; // restitution only on real impacts (no micro-bounce jitter)
          p.jn = 0; p.jt = 0;
        }
      }
      // solve velocities
      for (let it = 0; it < this.iters; it++) {
        for (const c of contacts) {
          const { A, B: Bb, n } = c, t: V = [-n[1], n[0]], mu = Math.sqrt(A.mu * Bb.mu);
          for (const p of c.pts) {
            let dv = sub(add(Bb.v, crossSV(Bb.w, p.rb)), add(A.v, crossSV(A.w, p.ra)));
            const vn = dot(dv, n);
            let dj = p.mn * (-vn + p.bias);
            const j0 = p.jn; p.jn = Math.max(0, j0 + dj); dj = p.jn - j0;
            let P = mul(n, dj);
            A.v = sub(A.v, mul(P, A.im)); A.w -= A.iI * cross(p.ra, P);
            Bb.v = add(Bb.v, mul(P, Bb.im)); Bb.w += Bb.iI * cross(p.rb, P);
            dv = sub(add(Bb.v, crossSV(Bb.w, p.rb)), add(A.v, crossSV(A.w, p.ra)));
            let dt2 = p.mt * -dot(dv, t);
            const t0 = p.jt, max = mu * p.jn; p.jt = Math.max(-max, Math.min(max, t0 + dt2)); dt2 = p.jt - t0;
            P = mul(t, dt2);
            A.v = sub(A.v, mul(P, A.im)); A.w -= A.iI * cross(p.ra, P);
            Bb.v = add(Bb.v, mul(P, Bb.im)); Bb.w += Bb.iI * cross(p.rb, P);
          }
        }
      }
      // integrate positions
      for (const b of live) if (b.im > 0 && b.sleepT < 0.5) { b.x = add(b.x, mul(b.v, dt)); b.a += b.w * dt; }
      // split position correction on fresh contacts (no energy added, no stale over-push)
      for (const c0 of contacts) {
        const c = collide(c0.A, c0.B);
        if (!c) continue;
        const { A, B: Bb, n } = c;
        let depth = 0;
        for (const p of c.pts) depth = Math.max(depth, p.depth);
        const corr = (Math.max(0, depth - 0.5) * 0.35) / Math.max(1e-9, A.im + Bb.im);
        if (A.sleepT < 0.5) A.x = sub(A.x, mul(n, corr * A.im));
        if (Bb.sleepT < 0.5) Bb.x = add(Bb.x, mul(n, corr * Bb.im));
      }
      // sleeping: bodies that barely move for 0.5 s stop simulating (rock-solid piles, no jitter)
      for (const b of live) if (b.im > 0) {
        if (dot(b.v, b.v) < 144 && Math.abs(b.w) < 0.12) b.sleepT += dt; else b.sleepT = 0;
        if (b.sleepT >= 0.5) { b.v = [0, 0]; b.w = 0; }
      }
      snap();
    }
    this.frames = out;
  }
}

// ------------------------------------------------------------------ narrow phase
function worldVerts(b: Body): V[] {
  const c = Math.cos(b.a), s = Math.sin(b.a);
  return b.local.map((p) => add(b.x, rot(p, c, s)));
}
function worldNormals(b: Body): V[] {
  const c = Math.cos(b.a), s = Math.sin(b.a);
  return b.normals.map((n) => rot(n, c, s));
}

function collide(A: Body, B: Body): Contact | null {
  if (A.circle && B.circle) {
    const d = sub(B.x, A.x), dist = Math.hypot(d[0], d[1]), r = A.r + B.r;
    if (dist >= r) return null;
    const n: V = dist > 1e-9 ? mul(d, 1 / dist) : [0, 1];
    return { A, B, n, pts: [pt(add(A.x, mul(n, A.r - (r - dist) / 2)), r - dist)] };
  }
  if (A.circle) { const c = circlePoly(A, B); return c; }
  if (B.circle) { const c = circlePoly(B, A); if (!c) return null; return { A, B, n: mul(c.n, -1), pts: c.pts }; }
  return polyPoly(A, B);
}

const pt = (p: V, depth: number): ContactPt => ({ p, depth, ra: [0, 0], rb: [0, 0], mn: 0, mt: 0, bias: 0, jn: 0, jt: 0 });

/** circle C vs polygon P; normal points from C to P */
function circlePoly(C: Body, P: Body): Contact | null {
  const vs = worldVerts(P), ns = worldNormals(P);
  let best = -Infinity, fi = 0;
  for (let i = 0; i < vs.length; i++) { const s = dot(ns[i], sub(C.x, vs[i])); if (s > C.r) return null; if (s > best) { best = s; fi = i; } }
  const v1 = vs[fi], v2 = vs[(fi + 1) % vs.length];
  if (best < 1e-9) { // centre inside the polygon
    const n = mul(ns[fi], -1);
    return { A: C, B: P, n, pts: [pt(sub(C.x, mul(ns[fi], best)), C.r - best)] };
  }
  const u1 = dot(sub(C.x, v1), sub(v2, v1)), u2 = dot(sub(C.x, v2), sub(v1, v2));
  let closest: V;
  if (u1 <= 0) closest = v1; else if (u2 <= 0) closest = v2; else closest = sub(C.x, mul(ns[fi], best));
  const d = sub(closest, C.x), dist = Math.hypot(d[0], d[1]);
  if (dist >= C.r) return null;
  const n: V = dist > 1e-9 ? mul(d, 1 / dist) : mul(ns[fi], -1);
  return { A: C, B: P, n, pts: [pt(closest, C.r - dist)] };
}

function maxSeparation(va: V[], na: V[], vb: V[]) {
  let best = -Infinity, idx = 0;
  for (let i = 0; i < va.length; i++) {
    let m = Infinity;
    for (const v of vb) m = Math.min(m, dot(na[i], sub(v, va[i])));
    if (m > best) { best = m; idx = i; }
  }
  return { sep: best, idx };
}

function polyPoly(A: Body, B: Body): Contact | null {
  const va = worldVerts(A), na = worldNormals(A), vb = worldVerts(B), nb = worldNormals(B);
  const sa = maxSeparation(va, na, vb); if (sa.sep > 0) return null;
  const sb = maxSeparation(vb, nb, va); if (sb.sep > 0) return null;
  // reference face: the one with the larger separation (bias to A for stability)
  const flip = sb.sep > sa.sep * 0.98 + 0.1;
  const [rv, rn, iv, inn, ri] = flip ? [vb, nb, va, na, sb.idx] : [va, na, vb, nb, sa.idx];
  const n = rn[ri];
  // incident face: most anti-parallel normal
  let ii = 0, mn = Infinity;
  for (let i = 0; i < inn.length; i++) { const d = dot(inn[i], n); if (d < mn) { mn = d; ii = i; } }
  let seg: V[] = [iv[ii], iv[(ii + 1) % iv.length]];
  const r1 = rv[ri], r2 = rv[(ri + 1) % rv.length];
  const tang = mul(sub(r2, r1), 1 / Math.hypot(r2[0] - r1[0], r2[1] - r1[1]));
  const clip = (s: V[], nn: V, off: number): V[] => {
    const d0 = dot(nn, s[0]) - off, d1 = dot(nn, s[1]) - off, o: V[] = [];
    if (d0 <= 0) o.push(s[0]); if (d1 <= 0) o.push(s[1]);
    if (d0 * d1 < 0) { const t = d0 / (d0 - d1); o.push(add(s[0], mul(sub(s[1], s[0]), t))); }
    return o;
  };
  seg = clip(seg, mul(tang, -1), -dot(tang, r1)); if (seg.length < 2) return null;
  seg = clip(seg, tang, dot(tang, r2)); if (seg.length < 2) return null;
  const pts: ContactPt[] = [];
  const front = dot(n, r1);
  for (const p of seg) { const sep = dot(n, p) - front; if (sep <= 0) pts.push(pt(p, -sep)); }
  if (!pts.length) return null;
  return { A, B, n: flip ? mul(n, -1) : n, pts };
}
