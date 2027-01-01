/**
 * Mesh construction for scene3d (browser side, deterministic).
 *
 * Text and SVG paths are turned into solids the way a type designer would extrude them:
 *   1. rasterise the outline at high resolution (so ANY loaded font or path works, no glyph parser)
 *   2. trace iso-contours with marching squares (sub-pixel, linear interpolation)
 *   3. simplify with Douglas–Peucker, classify rings as outlines/holes by nesting depth
 *   4. triangulate the caps with earcut (holes bridged), offset rings along mitred normals to build a
 *      rounded bevel profile, and stitch side walls with smooth normals on curves and hard normals
 *      on corners.
 * Primitives (box with rounded edges, sphere, torus, cylinder/cone, plane) are generated directly.
 */
import earcut from 'earcut';
import { parseSvgPath, pathBounds } from '../src/core/path.ts';

export interface MeshData {
  pos: Float32Array;
  nrm: Float32Array;
  /** 1 on extrusion sides/bevels (for two-tone materials), 0 on caps */
  side: Float32Array;
  idx: Uint32Array;
  /** bounding radius around the origin */
  radius: number;
}

type P = [number, number];

class Builder {
  p: number[] = []; n: number[] = []; s: number[] = []; i: number[] = [];
  v(x: number, y: number, z: number, nx: number, ny: number, nz: number, side = 0) {
    this.p.push(x, y, z); this.n.push(nx, ny, nz); this.s.push(side);
    return this.p.length / 3 - 1;
  }
  tri(a: number, b: number, c: number) { this.i.push(a, b, c); }
  quad(a: number, b: number, c: number, d: number) { this.i.push(a, b, c, a, c, d); }
  done(): MeshData {
    let r = 0;
    for (let k = 0; k < this.p.length; k += 3) r = Math.max(r, Math.hypot(this.p[k], this.p[k + 1], this.p[k + 2]));
    return { pos: new Float32Array(this.p), nrm: new Float32Array(this.n), side: new Float32Array(this.s), idx: new Uint32Array(this.i), radius: r };
  }
}

// ------------------------------------------------------------------ contour tracing
/** Marching squares over an alpha field (w×h, 0..1). Returns closed rings in field pixel units. */
export function traceContours(a: Float32Array, w: number, h: number, iso = 0.5): P[][] {
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : a[y * w + x]);
  // edge ids: horizontal edge (x,y)-(x+1,y) = 2*(y*(w+1)+x), vertical (x,y)-(x,y+1) = +1
  const W1 = w + 1;
  const adj = new Map<number, number[]>();
  const link = (e1: number, e2: number) => {
    (adj.get(e1) ?? adj.set(e1, []).get(e1)!).push(e2);
    (adj.get(e2) ?? adj.set(e2, []).get(e2)!).push(e1);
  };
  for (let y = -1; y < h; y++) for (let x = -1; x < w; x++) {
    const tl = at(x, y) > iso ? 8 : 0, tr = at(x + 1, y) > iso ? 4 : 0, br = at(x + 1, y + 1) > iso ? 2 : 0, bl = at(x, y + 1) > iso ? 1 : 0;
    const c = tl | tr | br | bl;
    if (c === 0 || c === 15) continue;
    // cells are indexed from (x, y) with x,y ≥ -1: shift by one so ids stay non-negative
    const X = x + 1, Y = y + 1;
    const T = 2 * (Y * (W1 + 1) + X), B = 2 * ((Y + 1) * (W1 + 1) + X), L = 2 * (Y * (W1 + 1) + X) + 1, R = 2 * (Y * (W1 + 1) + X + 1) + 1;
    const segs: [number, number][] = [];
    switch (c) {
      case 1: case 14: segs.push([L, B]); break;
      case 2: case 13: segs.push([B, R]); break;
      case 3: case 12: segs.push([L, R]); break;
      case 4: case 11: segs.push([T, R]); break;
      case 6: case 9: segs.push([T, B]); break;
      case 7: case 8: segs.push([L, T]); break;
      case 5: case 10: {
        const centre = (at(x, y) + at(x + 1, y) + at(x + 1, y + 1) + at(x, y + 1)) / 4 > iso;
        // saddle: join so that the centre value decides connectivity
        if ((c === 5) === centre) { segs.push([L, T], [B, R]); } else { segs.push([L, B], [T, R]); }
        break;
      }
    }
    for (const [e1, e2] of segs) link(e1, e2);
  }
  // resolve ids to positions using the shifted grid
  const posOf = (id: number): P => {
    const cell = id >> 1, X = cell % (W1 + 1), Y = (cell - X) / (W1 + 1), x = X - 1, y = Y - 1;
    if ((id & 1) === 0) { const a0 = at(x, y), a1 = at(x + 1, y), t = a1 === a0 ? 0.5 : (iso - a0) / (a1 - a0); return [x + t, y]; }
    const a0 = at(x, y), a1 = at(x, y + 1), t = a1 === a0 ? 0.5 : (iso - a0) / (a1 - a0); return [x, y + t];
  };
  const seen = new Set<number>();
  const rings: P[][] = [];
  for (const start of adj.keys()) {
    if (seen.has(start)) continue;
    const ring: P[] = [];
    let prev = -1, cur = start;
    while (cur !== undefined && !seen.has(cur)) {
      seen.add(cur);
      ring.push(posOf(cur));
      const nb = adj.get(cur)!;
      const next = nb[0] !== prev ? nb[0] : nb[1];
      prev = cur; cur = next;
    }
    if (ring.length >= 3) rings.push(ring);
  }
  return rings;
}

function area(r: P[]) { let s = 0; for (let i = 0; i < r.length; i++) { const p = r[i], q = r[(i + 1) % r.length]; s += p[0] * q[1] - q[0] * p[1]; } return s / 2; }

function inside(pt: P, r: P[]) {
  let c = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const a = r[i], b = r[j];
    if ((a[1] > pt[1]) !== (b[1] > pt[1]) && pt[0] < ((b[0] - a[0]) * (pt[1] - a[1])) / (b[1] - a[1]) + a[0]) c = !c;
  }
  return c;
}

function dpOpen(pts: P[], tol: number, out: P[]) {
  const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
  const stack: [number, number][] = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    let md = 0, mi = -1;
    const A = pts[a], B = pts[b], dx = B[0] - A[0], dy = B[1] - A[1], L = Math.hypot(dx, dy) || 1;
    for (let i = a + 1; i < b; i++) { const d = Math.abs((pts[i][0] - A[0]) * dy - (pts[i][1] - A[1]) * dx) / L; if (d > md) { md = d; mi = i; } }
    if (md > tol && mi > 0) { keep[mi] = 1; stack.push([a, mi], [mi, b]); }
  }
  for (let i = 0; i < pts.length - 1; i++) if (keep[i]) out.push(pts[i]);
}

/** Douglas–Peucker for a closed ring (split at the point farthest from the first). */
export function simplifyRing(r: P[], tol: number): P[] {
  if (r.length < 8) return r;
  let far = 0, fd = 0;
  for (let i = 1; i < r.length; i++) { const d = (r[i][0] - r[0][0]) ** 2 + (r[i][1] - r[0][1]) ** 2; if (d > fd) { fd = d; far = i; } }
  const out: P[] = [];
  dpOpen(r.slice(0, far + 1), tol, out);
  dpOpen(r.slice(far).concat([r[0]]), tol, out);
  return out.length >= 3 ? out : r;
}

/** Group rings into polygons: outline + its direct holes. Outlines get positive area, holes negative. */
export function polygons(rings: P[][]): { outer: P[]; holes: P[][] }[] {
  const depth = rings.map((r, i) => rings.reduce((d, o, j) => (j !== i && Math.abs(area(o)) > Math.abs(area(r)) && inside(r[0], o) ? d + 1 : d), 0));
  const polys: { outer: P[]; holes: P[][]; i: number }[] = [];
  rings.forEach((r, i) => {
    if (depth[i] % 2) return;
    const o = area(r) > 0 ? r : [...r].reverse();
    polys.push({ outer: o, holes: [], i });
  });
  rings.forEach((r, i) => {
    if (!(depth[i] % 2)) return;
    // parent = smallest even-depth ring containing it at depth-1
    let best: (typeof polys)[number] | undefined, ba = Infinity;
    for (const p of polys) if (depth[p.i] === depth[i] - 1 && inside(r[0], p.outer)) { const a = Math.abs(area(p.outer)); if (a < ba) { ba = a; best = p; } }
    if (best) best.holes.push(area(r) < 0 ? r : [...r].reverse());
  });
  return polys;
}

// ------------------------------------------------------------------ extrusion
interface RingFrame { pts: P[]; miter: P[]; smooth: P[]; edgeN: P[]; sharp: boolean[] }

function ringFrame(pts: P[]): RingFrame {
  const n = pts.length;
  const edgeN: P[] = [];
  for (let i = 0; i < n; i++) {
    const p = pts[i], q = pts[(i + 1) % n], dx = q[0] - p[0], dy = q[1] - p[1], L = Math.hypot(dx, dy) || 1;
    edgeN.push([dy / L, -dx / L]); // outward (away from the solid) for +area outlines and −area holes
  }
  const miter: P[] = [], smooth: P[] = [], sharp: boolean[] = [];
  for (let i = 0; i < n; i++) {
    const a = edgeN[(i - 1 + n) % n], b = edgeN[i];
    let mx = a[0] + b[0], my = a[1] + b[1];
    const ml = Math.hypot(mx, my) || 1; mx /= ml; my /= ml;
    const cosHalf = Math.max(0.35, mx * b[0] + my * b[1]);
    miter.push([mx / cosHalf, my / cosHalf]);
    smooth.push([mx, my]);
    sharp.push(a[0] * b[0] + a[1] * b[1] < Math.cos((38 * Math.PI) / 180));
  }
  return { pts, miter, smooth, edgeN, sharp };
}

/**
 * Make a ring safe to inset by b: any edge that would flip under the inset (its length shrinks by
 * b·(m_{i+1} − m_i)·d) is collapsed, its two ends merged at the intersection of the neighbouring
 * edges. That is the first event of a straight skeleton, and it also turns the chamfers that
 * contour tracing leaves on corners back into crisp corners.
 */
export function cleanRing(ring: P[], b: number): P[] {
  let r = ring.slice();
  if (b <= 0) return r;
  for (let guard = 0; guard < ring.length && r.length > 3; guard++) {
    const f = ringFrame(r), n = r.length;
    let worst = -1, wv = 0;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n, p = r[i], q = r[j], dx = q[0] - p[0], dy = q[1] - p[1], L = Math.hypot(dx, dy) || 1e-9;
      const shrink = b * (((f.miter[j][0] - f.miter[i][0]) * dx + (f.miter[j][1] - f.miter[i][1]) * dy) / L);
      const left = L - shrink;
      const v = left / L;
      if (left < 0.15 * b && (worst < 0 || v < wv)) { worst = i; wv = v; }
    }
    if (worst < 0) break;
    const i = worst, j = (i + 1) % n, h = (i - 1 + n) % n, k = (j + 1) % n;
    // intersection of line (h→i) and line (j→k)
    const a0 = r[h], a1 = r[i], c0 = r[j], c1 = r[k];
    const d1x = a1[0] - a0[0], d1y = a1[1] - a0[1], d2x = c1[0] - c0[0], d2y = c1[1] - c0[1];
    const den = d1x * d2y - d1y * d2x;
    let m: P = [(a1[0] + c0[0]) / 2, (a1[1] + c0[1]) / 2];
    if (Math.abs(den) > 1e-9) {
      const t = ((c0[0] - a0[0]) * d2y - (c0[1] - a0[1]) * d2x) / den;
      const x: P = [a0[0] + d1x * t, a0[1] + d1y * t];
      if (Math.hypot(x[0] - m[0], x[1] - m[1]) < 3 * b + Math.hypot(c0[0] - a1[0], c0[1] - a1[1])) m = x;
    }
    r[i] = m;
    r.splice(j, 1);
  }
  return r;
}

export function extrude(polys: { outer: P[]; holes: P[][] }[], depth: number, bevel: number, segs: number): MeshData {
  const B = new Builder();
  const zf = -depth / 2, zb = depth / 2;
  bevel = Math.max(0, Math.min(bevel, depth / 2 - 0.01));
  const S = bevel > 0 ? Math.max(1, Math.round(segs)) : 0;
  // profile: list of (offset along outward normal, z, normal-2D weight, normal-z)
  const prof: { o: number; z: number; nw: number; nz: number }[] = [];
  if (S) {
    for (let k = 0; k <= S; k++) { const t = (k / S) * Math.PI / 2; prof.push({ o: -bevel * (1 - Math.sin(t)), z: zf + bevel * (1 - Math.cos(t)), nw: Math.sin(t), nz: -Math.cos(t) }); }
    for (let k = 0; k <= S; k++) { const t = Math.PI / 2 - (k / S) * Math.PI / 2; prof.push({ o: -bevel * (1 - Math.sin(t)), z: zb - bevel * (1 - Math.cos(t)), nw: Math.sin(t), nz: Math.cos(t) }); }
  } else {
    prof.push({ o: 0, z: zf, nw: 1, nz: 0 }, { o: 0, z: zb, nw: 1, nz: 0 });
  }
  for (const poly of polys) {
    const rings = [poly.outer, ...poly.holes].map((r) => cleanRing(r, bevel)).filter((r) => r.length >= 3).map(ringFrame);
    if (!rings.length) continue;
    // caps (inset by the bevel)
    const flat: number[] = [], holesIdx: number[] = [];
    const capPts: P[] = [];
    rings.forEach((rf, ri) => {
      if (ri > 0) holesIdx.push(capPts.length);
      rf.pts.forEach((p, i) => { const q: P = [p[0] - rf.miter[i][0] * bevel, p[1] - rf.miter[i][1] * bevel]; capPts.push(q); flat.push(q[0], q[1]); });
    });
    const tris = earcut(flat, holesIdx, 2);
    const f0 = B.p.length / 3;
    for (const q of capPts) B.v(q[0], q[1], zf, 0, 0, -1);
    for (let k = 0; k < tris.length; k += 3) B.tri(f0 + tris[k], f0 + tris[k + 2], f0 + tris[k + 1]);
    const b0 = B.p.length / 3;
    for (const q of capPts) B.v(q[0], q[1], zb, 0, 0, 1);
    for (let k = 0; k < tris.length; k += 3) B.tri(b0 + tris[k], b0 + tris[k + 1], b0 + tris[k + 2]);
    // walls: one strip per edge so sharp corners get hard normals while curves stay smooth
    for (const rf of rings) {
      const n = rf.pts.length;
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        const en = rf.edgeN[i];
        const ni = rf.sharp[i] ? en : rf.smooth[i];
        const nj = rf.sharp[j] ? en : rf.smooth[j];
        const base = B.p.length / 3;
        for (const pr of prof) {
          const pi = rf.pts[i], pj = rf.pts[j];
          B.v(pi[0] + rf.miter[i][0] * pr.o, pi[1] + rf.miter[i][1] * pr.o, pr.z, ni[0] * pr.nw, ni[1] * pr.nw, pr.nz, 1);
          B.v(pj[0] + rf.miter[j][0] * pr.o, pj[1] + rf.miter[j][1] * pr.o, pr.z, nj[0] * pr.nw, nj[1] * pr.nw, pr.nz, 1);
        }
        for (let k = 0; k < prof.length - 1; k++) { const a = base + 2 * k; B.quad(a, a + 1, a + 3, a + 2); }
      }
    }
  }
  return B.done();
}

// ------------------------------------------------------------------ outline sources
function alphaField(draw: (ctx: OffscreenCanvasRenderingContext2D) => void, w: number, h: number): Float32Array {
  const cv = new OffscreenCanvas(w, h);
  const ctx = cv.getContext('2d', { willReadFrequently: true })!;
  ctx.fillStyle = '#fff';
  draw(ctx);
  const d = ctx.getImageData(0, 0, w, h).data;
  const a = new Float32Array(w * h);
  for (let i = 0; i < a.length; i++) a[i] = d[i * 4 + 3] / 255;
  return a;
}

function toPolys(a: Float32Array, w: number, h: number, scale: number, tolPx: number, cx: number, cy: number) {
  const rings = traceContours(a, w, h).map((r) => simplifyRing(r, tolPx)).filter((r) => Math.abs(area(r)) > 2);
  return polygons(rings.map((r) => r.map((p) => [(p[0] - cx) * scale, (p[1] - cy) * scale] as P)));
}

function ringsBounds(polys: { outer: P[] }[]) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of polys) for (const q of p.outer) { x0 = Math.min(x0, q[0]); y0 = Math.min(y0, q[1]); x1 = Math.max(x1, q[0]); y1 = Math.max(y1, q[1]); }
  return [x0, y0, x1, y1];
}

function recenter(polys: { outer: P[]; holes: P[][] }[]) {
  const [x0, y0, x1, y1] = ringsBounds(polys);
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  const mv = (r: P[]) => r.map((p) => [p[0] - cx, p[1] - cy] as P);
  return polys.map((p) => ({ outer: mv(p.outer), holes: p.holes.map(mv) }));
}

export function textMesh(g: any): MeshData {
  const size = g.size ?? 160;
  const R = 200; // raster em size
  const font = `${g.italic ? 'italic ' : ''}${g.weight ?? 800} ${R}px ${g.font ? `"${g.font}", ` : ''}Inter, system-ui, sans-serif`;
  const probe = new OffscreenCanvas(8, 8).getContext('2d')!;
  probe.font = font;
  (probe as any).letterSpacing = `${((g.tracking ?? 0) * R) / 1000}px`;
  const m = probe.measureText(g.text);
  const pad = Math.ceil(R * 0.25);
  const w = Math.ceil(m.width + 2 * pad), h = Math.ceil(R * 1.5 + 2 * pad);
  const a = alphaField((ctx) => { ctx.font = font; (ctx as any).letterSpacing = `${((g.tracking ?? 0) * R) / 1000}px`; ctx.textBaseline = 'alphabetic'; ctx.fillText(g.text, pad, pad + R * 1.05); }, w, h);
  const scale = size / R;
  const polys = recenter(toPolys(a, w, h, scale, (g.tolerance ?? 0.35) / scale, 0, 0));
  return extrude(polys, g.depth ?? size * 0.25, g.bevel ?? size * 0.03, g.bevelSegments ?? 4);
}

export function pathMesh(g: any): MeshData {
  const segs = parseSvgPath(g.d);
  const { x: bx, y: by, w: bw, h: bh } = pathBounds(segs);
  const size = g.size ?? Math.max(bw, bh);
  const R = 900;
  const k = R / Math.max(bw, bh, 1e-6);
  const pad = 24;
  const w = Math.ceil(bw * k + 2 * pad), h = Math.ceil(bh * k + 2 * pad);
  const a = alphaField((ctx) => { ctx.translate(pad - bx * k, pad - by * k); ctx.scale(k, k); ctx.fill(new Path2D(g.d), (g.fillRule ?? 'nonzero') as CanvasFillRule); }, w, h);
  const scale = size / (Math.max(bw, bh) * k);
  let polys = toPolys(a, w, h, scale, (g.tolerance ?? 0.35) / scale, w / 2, h / 2);
  if (g.center !== false) polys = recenter(polys);
  return extrude(polys, g.depth ?? size * 0.2, g.bevel ?? size * 0.025, g.bevelSegments ?? 4);
}

// ------------------------------------------------------------------ primitives
export function boxMesh(size: number[], radius = 0): MeshData {
  const B = new Builder();
  const h = [size[0] / 2, size[1] / 2, (size[2] ?? size[0]) / 2];
  const r = Math.max(0, Math.min(radius, h[0], h[1], h[2]));
  const N = r > 0 ? 14 : 1;
  // grid coordinate with extra density near the edges (so the rounded bevel is smooth)
  const gc = (t: number) => (r > 0 ? Math.sign(t - 0.5) * Math.pow(Math.abs(2 * t - 1), 0.6) * 0.5 + 0.5 : t);
  const faces: [number, number, number, number][] = [[0, 1, 2, 1], [0, 1, 2, -1], [1, 2, 0, 1], [1, 2, 0, -1], [2, 0, 1, 1], [2, 0, 1, -1]];
  for (const [u, v, w, sgn] of faces) {
    const base = B.p.length / 3;
    for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) {
      const p = [0, 0, 0];
      p[u] = (gc(i / N) * 2 - 1) * h[u]; p[v] = (gc(j / N) * 2 - 1) * h[v]; p[w] = sgn * h[w];
      if (r > 0) {
        const inner = [0, 1, 2].map((k) => Math.max(-(h[k] - r), Math.min(h[k] - r, p[k])));
        const d = [p[0] - inner[0], p[1] - inner[1], p[2] - inner[2]], L = Math.hypot(d[0], d[1], d[2]) || 1;
        B.v(inner[0] + (d[0] / L) * r, inner[1] + (d[1] / L) * r, inner[2] + (d[2] / L) * r, d[0] / L, d[1] / L, d[2] / L);
      } else {
        const n = [0, 0, 0]; n[w] = sgn;
        B.v(p[0], p[1], p[2], n[0], n[1], n[2]);
      }
    }
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const a = base + j * (N + 1) + i; B.quad(a, a + 1, a + N + 2, a + N + 1); }
  }
  return B.done();
}

export function sphereMesh(r: number, seg = 64): MeshData {
  const B = new Builder();
  const rings = Math.max(8, Math.round(seg / 2));
  for (let j = 0; j <= rings; j++) {
    const th = (j / rings) * Math.PI;
    for (let i = 0; i <= seg; i++) {
      const ph = (i / seg) * Math.PI * 2;
      const n = [Math.sin(th) * Math.cos(ph), -Math.cos(th), Math.sin(th) * Math.sin(ph)];
      B.v(n[0] * r, n[1] * r, n[2] * r, n[0], n[1], n[2]);
    }
  }
  for (let j = 0; j < rings; j++) for (let i = 0; i < seg; i++) { const a = j * (seg + 1) + i; B.quad(a, a + 1, a + seg + 2, a + seg + 1); }
  return B.done();
}

export function torusMesh(R: number, t: number, seg = 96): MeshData {
  const B = new Builder();
  const tube = Math.max(12, Math.round(seg / 2.5));
  for (let j = 0; j <= seg; j++) {
    const u = (j / seg) * Math.PI * 2, cu = Math.cos(u), su = Math.sin(u);
    for (let i = 0; i <= tube; i++) {
      const v = (i / tube) * Math.PI * 2, cv = Math.cos(v), sv = Math.sin(v);
      // ring lies in the x/y plane (faces the viewer), tube around it
      const n = [cv * cu, cv * su, sv];
      B.v((R + t * cv) * cu, (R + t * cv) * su, t * sv, n[0], n[1], n[2]);
    }
  }
  for (let j = 0; j < seg; j++) for (let i = 0; i < tube; i++) { const a = j * (tube + 1) + i; B.quad(a, a + 1, a + tube + 2, a + tube + 1); }
  return B.done();
}

export function cylinderMesh(r: number, hgt: number, rt = r, seg = 64): MeshData {
  const B = new Builder();
  const y0 = hgt / 2, y1 = -hgt / 2; // bottom (+y) and top (−y)
  const slope = (r - rt) / hgt;
  const base = B.p.length / 3;
  for (let i = 0; i <= seg; i++) {
    const a = (i / seg) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), L = Math.hypot(1, slope);
    B.v(c * r, y0, s * r, c / L, -slope / L, s / L, 1);
    B.v(c * rt, y1, s * rt, c / L, -slope / L, s / L, 1);
  }
  for (let i = 0; i < seg; i++) { const a = base + 2 * i; B.quad(a, a + 2, a + 3, a + 1); }
  for (const [y, rr, ny] of [[y0, r, 1], [y1, rt, -1]] as const) {
    if (rr <= 0) continue;
    const c0 = B.v(0, y, 0, 0, ny, 0);
    const first = B.p.length / 3;
    for (let i = 0; i <= seg; i++) { const a = (i / seg) * Math.PI * 2; B.v(Math.cos(a) * rr, y, Math.sin(a) * rr, 0, ny, 0); }
    for (let i = 0; i < seg; i++) B.tri(c0, first + i, first + i + 1);
  }
  return B.done();
}

export function planeMesh(size: number[]): MeshData {
  const B = new Builder();
  const w = size[0] / 2, h = (size[1] ?? size[0]) / 2;
  const a = B.v(-w, -h, 0, 0, 0, -1), b = B.v(w, -h, 0, 0, 0, -1), c = B.v(w, h, 0, 0, 0, -1), d = B.v(-w, h, 0, 0, 0, -1);
  B.quad(a, b, c, d);
  return B.done();
}

export function buildGeometry(g: any): MeshData {
  switch (g?.kind) {
    case 'text': return textMesh(g);
    case 'path': return pathMesh(g);
    case 'box': return boxMesh(g.size, g.radius ?? 0);
    case 'sphere': return sphereMesh(g.radius, g.segments ?? 64);
    case 'torus': return torusMesh(g.radius, g.tube, g.segments ?? 96);
    case 'cylinder': return cylinderMesh(g.radius, g.height, g.radiusTop ?? g.radius, g.segments ?? 64);
    case 'plane': return planeMesh(g.size);
    default: throw Object.assign(new Error(`scene3d: unknown geometry kind "${g?.kind}"`), { code: 'E_SCENE3D' });
  }
}
