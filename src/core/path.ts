/**
 * Bezier path geometry — the shape-layer workhorse.
 *
 * A Path is a list of contours. Each contour is a list of vertices with in/out tangents
 * (relative to the vertex, like AE's path vertices) and a closed flag.
 * Everything here is pure math so it runs identically in Node (lint/inspect) and the browser.
 */
export type Vec2 = [number, number];
export interface Vertex { p: Vec2; i: Vec2; o: Vec2 }
export interface Contour { v: Vertex[]; closed: boolean }
export interface Path { kind: 'path'; contours: Contour[] }

export const isPath = (x: unknown): x is Path => !!x && typeof x === 'object' && (x as Path).kind === 'path';

const K = 0.5522847498; // circle bezier constant

export function pathOf(contours: Contour[]): Path {
  return { kind: 'path', contours };
}

const vtx = (x: number, y: number, ix = 0, iy = 0, ox = 0, oy = 0): Vertex => ({ p: [x, y], i: [ix, iy], o: [ox, oy] });

/** Rectangle centered at (0,0), optional corner roundness. */
export function rectPath(w: number, h: number, r = 0): Path {
  const x0 = -w / 2, y0 = -h / 2, x1 = w / 2, y1 = h / 2;
  r = Math.max(0, Math.min(r, w / 2, h / 2));
  if (r === 0) return pathOf([{ closed: true, v: [vtx(x0, y0), vtx(x1, y0), vtx(x1, y1), vtx(x0, y1)] }]);
  const k = r * K;
  return pathOf([{
    closed: true,
    v: [
      vtx(x0 + r, y0, -k, 0, 0, 0), vtx(x1 - r, y0, 0, 0, k, 0),
      vtx(x1, y0 + r, 0, -k, 0, 0), vtx(x1, y1 - r, 0, 0, 0, k),
      vtx(x1 - r, y1, k, 0, 0, 0), vtx(x0 + r, y1, 0, 0, -k, 0),
      vtx(x0, y1 - r, 0, k, 0, 0), vtx(x0, y0 + r, 0, 0, 0, -k),
    ],
  }]);
}

export function ellipsePath(w: number, h: number): Path {
  const rx = w / 2, ry = h / 2, kx = rx * K, ky = ry * K;
  return pathOf([{
    closed: true,
    v: [vtx(0, -ry, -kx, 0, kx, 0), vtx(rx, 0, 0, -ky, 0, ky), vtx(0, ry, kx, 0, -kx, 0), vtx(-rx, 0, 0, ky, 0, -ky)],
  }]);
}

/** Regular polygon with `points` sides, radius r, first vertex at top. */
export function polygonPath(points: number, r: number, roundness = 0): Path {
  const v: Vertex[] = [];
  for (let k = 0; k < points; k++) {
    const a = -Math.PI / 2 + (k / points) * Math.PI * 2;
    v.push(vtx(Math.cos(a) * r, Math.sin(a) * r));
  }
  const p = pathOf([{ closed: true, v }]);
  return roundness > 0 ? roundCorners(p, roundness) : p;
}

export function starPath(points: number, outer: number, inner: number, roundness = 0): Path {
  const v: Vertex[] = [];
  for (let k = 0; k < points * 2; k++) {
    const a = -Math.PI / 2 + (k / (points * 2)) * Math.PI * 2;
    const r = k % 2 === 0 ? outer : inner;
    v.push(vtx(Math.cos(a) * r, Math.sin(a) * r));
  }
  const p = pathOf([{ closed: true, v }]);
  return roundness > 0 ? roundCorners(p, roundness) : p;
}

/** Polyline / polygon from points. */
export function polyPath(points: Vec2[], closed = false): Path {
  return pathOf([{ closed, v: points.map(([x, y]) => vtx(x, y)) }]);
}

// ---------------------------------------------------------------- SVG path data
/** Parse SVG `d` attribute (M,L,H,V,C,S,Q,T,Z + relative; arcs are approximated with lines). */
export function parseSvgPath(d: string): Path {
  const toks = d.match(/[a-zA-Z]|-?\d*\.?\d+(?:e[-+]?\d+)?/g) ?? [];
  const contours: Contour[] = [];
  let cur: Contour | null = null;
  let x = 0, y = 0, sx = 0, sy = 0, cmd = '', lcx = 0, lcy = 0, lastCmd = '';
  let i = 0;
  const num = () => parseFloat(toks[i++]);
  const start = (nx: number, ny: number) => {
    cur = { closed: false, v: [vtx(nx, ny)] };
    contours.push(cur);
    sx = nx; sy = ny;
  };
  const lineTo = (nx: number, ny: number) => {
    if (!cur) start(x, y);
    cur!.v.push(vtx(nx, ny));
  };
  const cubicTo = (c1x: number, c1y: number, c2x: number, c2y: number, nx: number, ny: number) => {
    if (!cur) start(x, y);
    const last = cur!.v[cur!.v.length - 1];
    last.o = [c1x - last.p[0], c1y - last.p[1]];
    cur!.v.push(vtx(nx, ny, c2x - nx, c2y - ny));
  };
  while (i < toks.length) {
    if (/[a-zA-Z]/.test(toks[i])) cmd = toks[i++];
    const rel = cmd === cmd.toLowerCase();
    const C = cmd.toUpperCase();
    const ox = rel ? x : 0, oy = rel ? y : 0;
    switch (C) {
      case 'M': { const nx = num() + ox, ny = num() + oy; start(nx, ny); x = nx; y = ny; cmd = rel ? 'l' : 'L'; break; }
      case 'L': { const nx = num() + ox, ny = num() + oy; lineTo(nx, ny); x = nx; y = ny; break; }
      case 'H': { const nx = num() + ox; lineTo(nx, y); x = nx; break; }
      case 'V': { const ny = num() + oy; lineTo(x, ny); y = ny; break; }
      case 'C': {
        const a = num() + ox, b = num() + oy, c = num() + ox, d2 = num() + oy, nx = num() + ox, ny = num() + oy;
        cubicTo(a, b, c, d2, nx, ny); lcx = c; lcy = d2; x = nx; y = ny; break;
      }
      case 'S': {
        const r = /[CS]/.test(lastCmd.toUpperCase());
        const a = r ? 2 * x - lcx : x, b = r ? 2 * y - lcy : y;
        const c = num() + ox, d2 = num() + oy, nx = num() + ox, ny = num() + oy;
        cubicTo(a, b, c, d2, nx, ny); lcx = c; lcy = d2; x = nx; y = ny; break;
      }
      case 'Q': case 'T': {
        let qx: number, qy: number;
        if (C === 'Q') { qx = num() + ox; qy = num() + oy; }
        else { const r = /[QT]/.test(lastCmd.toUpperCase()); qx = r ? 2 * x - lcx : x; qy = r ? 2 * y - lcy : y; }
        const nx = num() + ox, ny = num() + oy;
        cubicTo(x + (2 / 3) * (qx - x), y + (2 / 3) * (qy - y), nx + (2 / 3) * (qx - nx), ny + (2 / 3) * (qy - ny), nx, ny);
        lcx = qx; lcy = qy; x = nx; y = ny; break;
      }
      case 'A': {
        const rx = num(), ry = num(), rot = num(), large = num(), sweep = num(), nx = num() + ox, ny = num() + oy;
        for (const seg of arcToCubics(x, y, rx, ry, rot, large, sweep, nx, ny)) cubicTo(...seg);
        x = nx; y = ny; break;
      }
      case 'Z': if (cur) { (cur as Contour).closed = true; dedupeClosing(cur); } x = sx; y = sy; cur = null; break;
      default: i++;
    }
    lastCmd = cmd;
  }
  return pathOf(contours);
}

function dedupeClosing(c: Contour) {
  if (c.v.length > 1) {
    const a = c.v[0], b = c.v[c.v.length - 1];
    if (Math.abs(a.p[0] - b.p[0]) < 1e-6 && Math.abs(a.p[1] - b.p[1]) < 1e-6) {
      a.i = b.i;
      c.v.pop();
    }
  }
}

function arcToCubics(x1: number, y1: number, rx: number, ry: number, phiDeg: number, fa: number, fs: number, x2: number, y2: number) {
  const out: [number, number, number, number, number, number][] = [];
  if (rx === 0 || ry === 0) return [[x1, y1, x2, y2, x2, y2]] as typeof out;
  const phi = (phiDeg * Math.PI) / 180, cos = Math.cos(phi), sin = Math.sin(phi);
  const dx = (x1 - x2) / 2, dy = (y1 - y2) / 2;
  const x1p = cos * dx + sin * dy, y1p = -sin * dx + cos * dy;
  rx = Math.abs(rx); ry = Math.abs(ry);
  const lam = (x1p * x1p) / (rx * rx) + (y1p * y1p) / (ry * ry);
  if (lam > 1) { rx *= Math.sqrt(lam); ry *= Math.sqrt(lam); }
  const sign = fa === fs ? -1 : 1;
  const num = rx * rx * ry * ry - rx * rx * y1p * y1p - ry * ry * x1p * x1p;
  const co = sign * Math.sqrt(Math.max(0, num / (rx * rx * y1p * y1p + ry * ry * x1p * x1p)));
  const cxp = (co * rx * y1p) / ry, cyp = (-co * ry * x1p) / rx;
  const cx = cos * cxp - sin * cyp + (x1 + x2) / 2, cy = sin * cxp + cos * cyp + (y1 + y2) / 2;
  const ang = (ux: number, uy: number, vx: number, vy: number) => {
    const a = Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
    return a;
  };
  let t1 = ang(1, 0, (x1p - cxp) / rx, (y1p - cyp) / ry);
  let dt = ang((x1p - cxp) / rx, (y1p - cyp) / ry, (-x1p - cxp) / rx, (-y1p - cyp) / ry);
  if (!fs && dt > 0) dt -= 2 * Math.PI;
  if (fs && dt < 0) dt += 2 * Math.PI;
  const n = Math.ceil(Math.abs(dt) / (Math.PI / 2));
  const d = dt / n, k = (4 / 3) * Math.tan(d / 4);
  const pt = (t: number) => [cx + rx * Math.cos(t) * cos - ry * Math.sin(t) * sin, cy + rx * Math.cos(t) * sin + ry * Math.sin(t) * cos];
  const dr = (t: number) => [-rx * Math.sin(t) * cos - ry * Math.cos(t) * sin, -rx * Math.sin(t) * sin + ry * Math.cos(t) * cos];
  for (let s = 0; s < n; s++) {
    const a = t1 + s * d, b = a + d;
    const [ax, ay] = pt(a), [bx, by] = pt(b), [dax, day] = dr(a), [dbx, dby] = dr(b);
    out.push([ax + k * dax, ay + k * day, bx - k * dbx, by - k * dby, bx, by]);
  }
  t1 += dt;
  return out;
}

/** Serialize to SVG path data (also accepted by Canvas Path2D). */
export function toSvgPath(path: Path, precision = 3): string {
  const f = (n: number) => +n.toFixed(precision);
  let d = '';
  for (const c of path.contours) {
    if (!c.v.length) continue;
    d += `M${f(c.v[0].p[0])} ${f(c.v[0].p[1])}`;
    const n = c.v.length, segs = c.closed ? n : n - 1;
    for (let k = 0; k < segs; k++) {
      const a = c.v[k], b = c.v[(k + 1) % n];
      if (isStraight(a, b)) d += `L${f(b.p[0])} ${f(b.p[1])}`;
      else d += `C${f(a.p[0] + a.o[0])} ${f(a.p[1] + a.o[1])} ${f(b.p[0] + b.i[0])} ${f(b.p[1] + b.i[1])} ${f(b.p[0])} ${f(b.p[1])}`;
    }
    if (c.closed) d += 'Z';
  }
  return d;
}

const isStraight = (a: Vertex, b: Vertex) => a.o[0] === 0 && a.o[1] === 0 && b.i[0] === 0 && b.i[1] === 0;

// ---------------------------------------------------------------- sampling
type Seg = [Vec2, Vec2, Vec2, Vec2];

function segments(c: Contour): Seg[] {
  const out: Seg[] = [];
  const n = c.v.length, segs = c.closed ? n : n - 1;
  for (let k = 0; k < segs; k++) {
    const a = c.v[k], b = c.v[(k + 1) % n];
    out.push([a.p, [a.p[0] + a.o[0], a.p[1] + a.o[1]], [b.p[0] + b.i[0], b.p[1] + b.i[1]], b.p]);
  }
  return out;
}

export function bezierPoint([p0, p1, p2, p3]: Seg, t: number): Vec2 {
  const u = 1 - t;
  const a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t;
  return [a * p0[0] + b * p1[0] + c * p2[0] + d * p3[0], a * p0[1] + b * p1[1] + c * p2[1] + d * p3[1]];
}

function bezierTangent([p0, p1, p2, p3]: Seg, t: number): Vec2 {
  const u = 1 - t;
  return [
    3 * u * u * (p1[0] - p0[0]) + 6 * u * t * (p2[0] - p1[0]) + 3 * t * t * (p3[0] - p2[0]),
    3 * u * u * (p1[1] - p0[1]) + 6 * u * t * (p2[1] - p1[1]) + 3 * t * t * (p3[1] - p2[1]),
  ];
}

/** Split a cubic at t into two cubics (de Casteljau). */
function splitSeg([p0, p1, p2, p3]: Seg, t: number): [Seg, Seg] {
  const l = (a: Vec2, b: Vec2): Vec2 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  const a = l(p0, p1), b = l(p1, p2), c = l(p2, p3), d = l(a, b), e = l(b, c), f = l(d, e);
  return [[p0, a, d, f], [f, e, c, p3]];
}

const SAMPLES = 24;
function segLengthTable(s: Seg): number[] {
  const tbl = [0];
  let prev = s[0], acc = 0;
  for (let k = 1; k <= SAMPLES; k++) {
    const p = bezierPoint(s, k / SAMPLES);
    acc += Math.hypot(p[0] - prev[0], p[1] - prev[1]);
    tbl.push(acc);
    prev = p;
  }
  return tbl;
}

function tAtLength(tbl: number[], len: number): number {
  if (len <= 0) return 0;
  const total = tbl[tbl.length - 1];
  if (len >= total) return 1;
  let k = 1;
  while (tbl[k] < len) k++;
  const f = (len - tbl[k - 1]) / (tbl[k] - tbl[k - 1] || 1);
  return (k - 1 + f) / SAMPLES;
}

export function contourLength(c: Contour): number {
  return segments(c).reduce((a, s) => a + segLengthTable(s)[SAMPLES], 0);
}

export function pathLength(p: Path): number {
  return p.contours.reduce((a, c) => a + contourLength(c), 0);
}

/** Point + tangent angle (radians) at normalized arc length u ∈ [0,1] along a contour. */
export function pointAt(c: Contour, u: number): { p: Vec2; angle: number } {
  const segs = segments(c);
  const tables = segs.map(segLengthTable);
  const total = tables.reduce((a, t) => a + t[SAMPLES], 0);
  let len = Math.max(0, Math.min(1, u)) * total;
  for (let k = 0; k < segs.length; k++) {
    const L = tables[k][SAMPLES];
    if (len <= L || k === segs.length - 1) {
      const t = tAtLength(tables[k], len);
      const tan = bezierTangent(segs[k], t);
      return { p: bezierPoint(segs[k], t), angle: Math.atan2(tan[1], tan[0]) };
    }
    len -= L;
  }
  return { p: c.v[0]?.p ?? [0, 0], angle: 0 };
}

/** Axis-aligned bounds (approximate, via sampling). */
export function pathBounds(p: Path): { x: number; y: number; w: number; h: number } {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const c of p.contours) {
    for (const s of segments(c)) for (let k = 0; k <= 12; k++) {
      const q = bezierPoint(s, k / 12);
      x0 = Math.min(x0, q[0]); y0 = Math.min(y0, q[1]); x1 = Math.max(x1, q[0]); y1 = Math.max(y1, q[1]);
    }
    if (c.v.length === 1) { const q = c.v[0].p; x0 = Math.min(x0, q[0]); y0 = Math.min(y0, q[1]); x1 = Math.max(x1, q[0]); y1 = Math.max(y1, q[1]); }
  }
  if (!Number.isFinite(x0)) return { x: 0, y: 0, w: 0, h: 0 };
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

// ---------------------------------------------------------------- trim paths
/**
 * AE Trim Paths. start/end/offset are in [0,1] (offset wraps). mode 'simultaneous' trims each
 * contour independently; 'individual' trims the concatenated path.
 */
export function trimPath(path: Path, start: number, end: number, offset = 0, mode: 'simultaneous' | 'individual' = 'simultaneous'): Path {
  let s = Math.min(start, end) + offset, e = Math.max(start, end) + offset;
  if (e - s >= 1 - 1e-9) return path;
  if (e - s <= 1e-9) return pathOf([]);
  const shift = Math.floor(s);
  s -= shift; e -= shift;
  if (mode === 'individual') {
    const lens = path.contours.map(contourLength);
    const total = lens.reduce((a, b) => a + b, 0);
    const out: Contour[] = [];
    const ranges: [number, number][] = e > 1 ? [[s, 1], [0, e - 1]] : [[s, e]];
    let acc = 0;
    path.contours.forEach((c, k) => {
      const c0 = acc / total, c1 = (acc + lens[k]) / total;
      acc += lens[k];
      for (const [a, b] of ranges) {
        const lo = Math.max(a, c0), hi = Math.min(b, c1);
        if (hi > lo) out.push(...trimContour(c, (lo - c0) / (c1 - c0), (hi - c0) / (c1 - c0)));
      }
    });
    return pathOf(out);
  }
  const out: Contour[] = [];
  for (const c of path.contours) {
    if (e > 1) {
      if (c.closed) out.push(...joinContours(trimContour(c, s, 1), trimContour(c, 0, e - 1)));
      else out.push(...trimContour(c, s, 1), ...trimContour(c, 0, e - 1));
    } else out.push(...trimContour(c, s, e));
  }
  return pathOf(out);
}

function joinContours(a: Contour[], b: Contour[]): Contour[] {
  if (!a.length) return b;
  if (!b.length) return a;
  const A = a[0], B = b[0];
  const last = A.v[A.v.length - 1], first = B.v[0];
  last.o = first.o;
  return [{ closed: false, v: [...A.v, ...B.v.slice(1)] }];
}

/** Extract sub-contour between normalized arc lengths u0 < u1. */
export function trimContour(c: Contour, u0: number, u1: number): Contour[] {
  const segs = segments(c);
  if (!segs.length) return [];
  const tables = segs.map(segLengthTable);
  const lens = tables.map((t) => t[SAMPLES]);
  const total = lens.reduce((a, b) => a + b, 0);
  if (total === 0) return [];
  const L0 = u0 * total, L1 = u1 * total;
  const pieces: Seg[] = [];
  let acc = 0;
  for (let k = 0; k < segs.length; k++) {
    const a = acc, b = acc + lens[k];
    acc = b;
    if (b <= L0 || a >= L1) continue;
    let seg = segs[k];
    const t0 = a < L0 ? tAtLength(tables[k], L0 - a) : 0;
    const t1 = b > L1 ? tAtLength(tables[k], L1 - a) : 1;
    if (t1 < 1) seg = splitSeg(seg, t1)[0];
    if (t0 > 0) seg = splitSeg(seg, t0 / t1)[1];
    pieces.push(seg);
  }
  if (!pieces.length) return [];
  const v: Vertex[] = [];
  pieces.forEach((s, k) => {
    if (k === 0) v.push({ p: s[0], i: [0, 0], o: [s[1][0] - s[0][0], s[1][1] - s[0][1]] });
    else v[v.length - 1].o = [s[1][0] - s[0][0], s[1][1] - s[0][1]];
    v.push({ p: s[3], i: [s[2][0] - s[3][0], s[2][1] - s[3][1]], o: [0, 0] });
  });
  return [{ closed: false, v }];
}

// ---------------------------------------------------------------- morphing
/**
 * Resample a contour to exactly n vertices evenly distributed by arc length (as cubic segments).
 * Used to morph between shapes with different point counts.
 */
export function resampleContour(c: Contour, n: number): Contour {
  if (c.v.length === n && !c.v.some((x) => x.i[0] || x.i[1] || x.o[0] || x.o[1])) return c;
  const pts: Vec2[] = [];
  const segsCount = c.closed ? n : n - 1;
  const fine = 8; // sub-samples per output segment, then fit tangents
  for (let k = 0; k <= segsCount * fine; k++) pts.push(pointAt(c, k / (segsCount * fine)).p);
  const v: Vertex[] = [];
  for (let k = 0; k < n; k++) {
    const idx = k * fine;
    const p = pts[Math.min(idx, pts.length - 1)];
    // Catmull-Rom style tangents from neighbours, scaled to 1/3 segment
    const prev = pts[idx - fine] ?? (c.closed ? pts[pts.length - 1 - fine] : p);
    const next = pts[idx + fine] ?? (c.closed ? pts[fine] : p);
    const tx = (next[0] - prev[0]) / 6, ty = (next[1] - prev[1]) / 6;
    v.push({ p, i: [-tx, -ty], o: [tx, ty] });
  }
  // keep straight-line shapes straight: if source had no curves, zero the tangents
  const curvy = c.v.some((x) => x.i[0] || x.i[1] || x.o[0] || x.o[1]);
  if (!curvy) for (const x of v) { x.i = [0, 0]; x.o = [0, 0]; }
  return { closed: c.closed, v };
}

/** Rotate a closed contour's vertex list so vertex 0 is the one closest to `ref` (reduces twisting). */
function alignStart(c: Contour, ref: Vec2): Contour {
  if (!c.closed) return c;
  let best = 0, bd = Infinity;
  c.v.forEach((x, k) => {
    const d = (x.p[0] - ref[0]) ** 2 + (x.p[1] - ref[1]) ** 2;
    if (d < bd) { bd = d; best = k; }
  });
  return { closed: true, v: [...c.v.slice(best), ...c.v.slice(0, best)] };
}

const MORPH_POINTS = 64;
/** Interpolate two paths (different point/contour counts allowed). */
export function morphPath(a: Path, b: Path, t: number): Path {
  if (t <= 0) return a;
  if (t >= 1) return b;
  const n = Math.max(a.contours.length, b.contours.length);
  const out: Contour[] = [];
  for (let k = 0; k < n; k++) {
    const ca = a.contours[k] ?? collapse(b.contours[k]);
    const cb = b.contours[k] ?? collapse(a.contours[k]);
    let A = ca, B = cb;
    if (ca.v.length !== cb.v.length || ca.closed !== cb.closed) {
      const m = Math.max(MORPH_POINTS, ca.v.length, cb.v.length);
      A = resampleContour(ca, m);
      B = alignStart(resampleContour(cb, m), A.v[0].p);
    }
    const L = (x: number, y: number) => x + (y - x) * t;
    out.push({
      closed: A.closed,
      v: A.v.map((va, j) => {
        const vb = B.v[j];
        return { p: [L(va.p[0], vb.p[0]), L(va.p[1], vb.p[1])], i: [L(va.i[0], vb.i[0]), L(va.i[1], vb.i[1])], o: [L(va.o[0], vb.o[0]), L(va.o[1], vb.o[1])] };
      }),
    });
  }
  return pathOf(out);
}

function collapse(c: Contour): Contour {
  const b = pathBounds(pathOf([c]));
  const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
  return { closed: c.closed, v: c.v.map(() => vtx(cx, cy)) };
}

// ---------------------------------------------------------------- path operators
/** AE Round Corners: replaces sharp corners by arcs of radius r. */
export function roundCorners(path: Path, r: number): Path {
  if (r <= 0) return path;
  return pathOf(path.contours.map((c) => {
    const n = c.v.length;
    const v: Vertex[] = [];
    c.v.forEach((x, k) => {
      const sharp = !x.i[0] && !x.i[1] && !x.o[0] && !x.o[1];
      const hasPrev = c.closed || k > 0, hasNext = c.closed || k < n - 1;
      if (!sharp || !hasPrev || !hasNext) { v.push({ p: [...x.p] as Vec2, i: [...x.i] as Vec2, o: [...x.o] as Vec2 }); return; }
      const P = c.v[(k - 1 + n) % n].p, N = c.v[(k + 1) % n].p;
      const d1 = Math.hypot(P[0] - x.p[0], P[1] - x.p[1]), d2 = Math.hypot(N[0] - x.p[0], N[1] - x.p[1]);
      const rr = Math.min(r, d1 / 2, d2 / 2);
      const u1: Vec2 = [(P[0] - x.p[0]) / d1, (P[1] - x.p[1]) / d1], u2: Vec2 = [(N[0] - x.p[0]) / d2, (N[1] - x.p[1]) / d2];
      const a: Vec2 = [x.p[0] + u1[0] * rr, x.p[1] + u1[1] * rr], b: Vec2 = [x.p[0] + u2[0] * rr, x.p[1] + u2[1] * rr];
      const kk = rr * K;
      v.push({ p: a, i: [0, 0], o: [-u1[0] * kk, -u1[1] * kk] });
      v.push({ p: b, i: [-u2[0] * kk, -u2[1] * kk], o: [0, 0] });
    });
    return { closed: c.closed, v };
  }));
}

/** Flatten a path to polylines (points per segment). */
export function flatten(path: Path, perSeg = 16): Vec2[][] {
  return path.contours.map((c) => {
    const out: Vec2[] = [];
    const segs = segments(c);
    if (!segs.length) return c.v.map((x) => x.p);
    segs.forEach((s, k) => {
      for (let j = k === 0 ? 0 : 1; j <= perSeg; j++) out.push(bezierPoint(s, j / perSeg));
    });
    return out;
  });
}

/** AE Offset Paths (approximation: offsets flattened polygon along vertex normals). */
export function offsetPath(path: Path, amount: number, join: 'miter' | 'round' = 'round'): Path {
  if (!amount) return path;
  const polys = flatten(path, 12);
  return pathOf(polys.map((pts, k) => {
    const closed = path.contours[k].closed;
    const n = pts.length;
    // signed area to know which side is "outside"
    let area = 0;
    for (let j = 0; j < n; j++) { const a = pts[j], b = pts[(j + 1) % n]; area += a[0] * b[1] - b[0] * a[1]; }
    const dir = area > 0 ? 1 : -1;
    const v: Vertex[] = pts.map((p, j) => {
      const prev = pts[(j - 1 + n) % n], next = pts[(j + 1) % n];
      const a = closed || j > 0 ? prev : p, b = closed || j < n - 1 ? next : p;
      let tx = b[0] - a[0], ty = b[1] - a[1];
      const L = Math.hypot(tx, ty) || 1;
      tx /= L; ty /= L;
      const nx = ty * dir, ny = -tx * dir;
      const m = join === 'miter' ? 1 : 1;
      return vtx(p[0] + nx * amount * m, p[1] + ny * amount * m);
    });
    return { closed, v };
  }));
}

/** AE Wiggle Paths: deterministic noise displacement of subdivided path points. */
export function wigglePath(path: Path, size: number, detail: number, phase: number, seed: number, noise2: (x: number, y: number, s: number) => number): Path {
  const polys = flatten(path, Math.max(1, Math.round(detail)));
  return pathOf(polys.map((pts, k) => ({
    closed: path.contours[k].closed,
    v: pts.map((p, j) => vtx(p[0] + noise2(j * 0.37, phase, seed) * size, p[1] + noise2(j * 0.37 + 100, phase, seed) * size)),
  })));
}

/** Transform all points of a path by an affine matrix [a,b,c,d,e,f]. */
export function transformPath(path: Path, m: [number, number, number, number, number, number]): Path {
  const [a, b, c, d, e, f] = m;
  const P = (p: Vec2): Vec2 => [a * p[0] + c * p[1] + e, b * p[0] + d * p[1] + f];
  const V = (p: Vec2): Vec2 => [a * p[0] + c * p[1], b * p[0] + d * p[1]];
  return pathOf(path.contours.map((c2) => ({ closed: c2.closed, v: c2.v.map((x) => ({ p: P(x.p), i: V(x.i), o: V(x.o) })) })));
}

export function mergePaths(...paths: Path[]): Path {
  return pathOf(paths.flatMap((p) => p.contours));
}
