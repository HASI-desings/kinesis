import { describe, it, expect } from 'vitest';
import { comp } from '../../src/index.ts';

const world = (build: (c: any) => any, dur = 90) => { let r: any; comp({ width: 1000, height: 1000, fps: 30, duration: dur }, (c) => { r = build(c); }); return r; };

describe('physics', () => {
  it('free fall matches y = y0 + g t² / 2', () => {
    const b = world((c) => c.physics({ gravity: 1000, bounds: 'none', damping: 0 }).body({ shape: 'circle', radius: 10, position: [500, 0] }));
    expect(b.at(30).position[1]).toBeCloseTo(500, -1); // 1 s → 500 px (semi-implicit Euler: within ~1%)
    expect(Math.abs(b.at(30).position[1] - 500)).toBeLessThan(5);
  });
  it('is deterministic across worlds and query order', () => {
    const mk = () => world((c) => { const w = c.physics(); const bs = [0, 1, 2, 3].map((i) => w.body({ shape: i % 2 ? 'box' : 'circle', radius: 30, size: [60, 40], position: [300 + i * 70, 100 - i * 90], angularVelocity: 40 * i })); return bs; });
    const a = mk(), b = mk();
    b[3].at(80); b[0].at(10);
    for (let k = 0; k < 4; k++) expect(a[k].at(75)).toEqual(b[k].at(75));
  });
  it('rests on the floor and a box stack stays standing', () => {
    const bs = world((c) => { const w = c.physics({ floor: 1000 }); return [0, 1, 2, 3].map((k) => w.body({ shape: 'box', size: [100, 50], position: [500, 975 - k * 50] })); }, 120);
    bs.forEach((b: any, k: number) => {
      const s = b.at(119);
      expect(Math.abs(s.position[0] - 500)).toBeLessThan(1.5);
      expect(Math.abs(s.position[1] - (975 - k * 50))).toBeLessThan(2.5);
      expect(Math.abs(s.rotation)).toBeLessThan(1);
    });
  });
  it('bounces lose energy with restitution < 1', () => {
    const b = world((c) => c.physics({ gravity: 2000, floor: 1000, damping: 0 }).body({ shape: 'circle', radius: 20, position: [500, 200], restitution: 0.6 }), 150);
    const ys = Array.from({ length: 150 }, (_, f) => b.at(f).position[1]);
    const peaks: number[] = [];
    for (let i = 1; i < ys.length - 1; i++) if (ys[i] < ys[i - 1] && ys[i] <= ys[i + 1] && ys[i] < 970) peaks.push(1000 - 20 - ys[i]);
    expect(peaks.length).toBeGreaterThanOrEqual(2);
    expect(peaks[0]).toBeLessThan(780 * 0.5); // e² ≈ 0.36 of the drop height
    expect(peaks[1]).toBeLessThan(peaks[0]);
  });
  it('respects spawn time and validates input', () => {
    const b = world((c) => c.physics().body({ shape: 'circle', radius: 10, position: [100, 100], spawn: '1s' }));
    expect(b.at(10).active).toBe(false);
    expect(b.at(10).position).toEqual([100, 100]);
    expect(b.at(40).active).toBe(true);
    expect(() => world((c) => c.physics().body({ shape: 'box', position: [0, 0] }))).toThrow(/size/);
  });
});
