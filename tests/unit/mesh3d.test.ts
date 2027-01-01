import { describe, it, expect } from 'vitest';
import { traceContours, simplifyRing, polygons, cleanRing, extrude, boxMesh, sphereMesh, torusMesh, cylinderMesh } from '../../runtime/geometry3d.ts';
import { comp, mesh, MATERIALS } from '../../src/index.ts';

const field = (w: number, h: number, inside: (x: number, y: number) => boolean) => { const a = new Float32Array(w * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) a[y * w + x] = inside(x + 0.5, y + 0.5) ? 1 : 0; return a; };
const ringArea = (r: number[][]) => { let s = 0; for (let i = 0; i < r.length; i++) { const p = r[i], q = r[(i + 1) % r.length]; s += p[0] * q[1] - q[0] * p[1]; } return s / 2; };

/** every edge of a closed (watertight) mesh is shared by exactly two triangles */
function openEdges(m: { pos: Float32Array; idx: Uint32Array }) {
  const key = (i: number) => `${m.pos[i * 3].toFixed(3)},${m.pos[i * 3 + 1].toFixed(3)},${m.pos[i * 3 + 2].toFixed(3)}`;
  const cnt = new Map<string, number>();
  for (let k = 0; k < m.idx.length; k += 3) for (let e = 0; e < 3; e++) {
    const a = key(m.idx[k + e]), b = key(m.idx[k + ((e + 1) % 3)]);
    if (a === b) continue;
    const id = a < b ? `${a}|${b}` : `${b}|${a}`;
    cnt.set(id, (cnt.get(id) ?? 0) + 1);
  }
  return [...cnt.values()].filter((c) => c !== 2).length;
}

describe('3D geometry', () => {
  it('traces a ring with a hole (letter O) and classifies outline/hole', () => {
    const a = field(100, 100, (x, y) => { const d = Math.hypot(x - 50, y - 50); return d < 40 && d > 20; });
    const rings = traceContours(a, 100, 100).map((r) => simplifyRing(r, 0.3));
    expect(rings.length).toBe(2);
    const polys = polygons(rings);
    expect(polys.length).toBe(1);
    expect(polys[0].holes.length).toBe(1);
    expect(ringArea(polys[0].outer)).toBeGreaterThan(0);
    expect(ringArea(polys[0].holes[0])).toBeLessThan(0);
    // area ≈ π(40² − 20²)
    expect(ringArea(polys[0].outer) + ringArea(polys[0].holes[0])).toBeCloseTo(Math.PI * 1200, -2);
  });
  it('insetting a traced E never folds (cleanRing)', () => {
    const a = field(120, 140, (x, y) => (x > 10 && x < 30 && y > 10 && y < 130) || (y > 10 && y < 30 && x < 100 && x > 10) || (y > 60 && y < 80 && x < 90 && x > 10) || (y > 110 && y < 130 && x < 100 && x > 10));
    const [ring] = polygons(traceContours(a, 120, 140).map((r) => simplifyRing(r, 0.3)));
    const c = cleanRing(ring.outer, 6);
    expect(c.length).toBeLessThan(ring.outer.length); // chamfers collapsed into corners
    // inset by the bevel: no edge may reverse direction (that is what made caps fold into triangles)
    const n = c.length, eN = c.map((p, i) => { const q = c[(i + 1) % n], L = Math.hypot(q[0] - p[0], q[1] - p[1]); return [(q[1] - p[1]) / L, -(q[0] - p[0]) / L]; });
    const ins = c.map((p, i) => { const a = eN[(i - 1 + n) % n], b = eN[i]; let mx = a[0] + b[0], my = a[1] + b[1]; const ml = Math.hypot(mx, my); mx /= ml; my /= ml; const ch = Math.max(0.35, mx * b[0] + my * b[1]); return [p[0] - (mx / ch) * 6, p[1] - (my / ch) * 6]; });
    for (let i = 0; i < n; i++) { const j = (i + 1) % n; expect((ins[j][0] - ins[i][0]) * (c[j][0] - c[i][0]) + (ins[j][1] - ins[i][1]) * (c[j][1] - c[i][1])).toBeGreaterThan(0); }
  });
  it('extruded solids are watertight, with and without bevel', () => {
    const sq = [[{ outer: [[0, 0], [100, 0], [100, 60], [0, 60]].map((p) => p.reverse().reverse()) as any, holes: [[[30, 20], [30, 40], [70, 40], [70, 20]]] as any }]];
    // make outer positive area in our convention
    if (ringArea(sq[0][0].outer) < 0) sq[0][0].outer.reverse();
    if (ringArea(sq[0][0].holes[0]) > 0) sq[0][0].holes[0].reverse();
    for (const bevel of [0, 5]) expect(openEdges(extrude(sq[0], 40, bevel, 3))).toBe(0);
  });
  it('primitives have unit normals and sane bounds', () => {
    for (const m of [boxMesh([100, 80, 60], 10), sphereMesh(50, 32), torusMesh(60, 20, 48), cylinderMesh(40, 100, 0, 32)]) {
      for (let i = 0; i < m.nrm.length; i += 3) expect(Math.abs(Math.hypot(m.nrm[i], m.nrm[i + 1], m.nrm[i + 2]) - 1)).toBeLessThan(1e-4);
      expect(m.radius).toBeGreaterThan(40);
      expect(m.radius).toBeLessThan(100);
      expect(m.idx.length % 3).toBe(0);
    }
  });
  it('resolves materials and rejects unknown ones', () => {
    let content: any;
    const cmp = comp({ width: 640, height: 360, fps: 30, duration: 1 }, (c) => {
      c.scene3d({ objects: [{ geometry: mesh.box(50), material: 'gold' }, { geometry: mesh.sphere(20), material: { preset: 'chrome', roughness: 0.5 } }, { geometry: mesh.sphere(20), material: '#ff0000' }] });
    });
    content = cmp.evaluate(0).layers[0].content;
    expect(content.objects[0].material).toEqual(MATERIALS.gold);
    expect(content.objects[1].material).toMatchObject({ metalness: 1, roughness: 0.5 });
    expect(content.objects[2].material.color).toBe('#ff0000');
    expect(content.width).toBe(640);
    expect(() => comp({ width: 64, height: 64, fps: 30, duration: 1 }, (c) => { c.scene3d({ objects: [{ geometry: mesh.box(5), material: 'unobtainium' }] }); })).toThrow(/unknown material/);
  });
});
