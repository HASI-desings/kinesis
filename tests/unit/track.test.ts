import { describe, it, expect } from 'vitest';
import { trackPoints } from '../../node/track.ts';
import { comp } from '../../src/index.ts';

// synthetic textured frames translated by a known sub-pixel path
function frames(n: number, path: (k: number) => [number, number]) {
  const W = 160, H = 120;
  const tex = (x: number, y: number) => 0.5 + 0.25 * Math.sin(x * 0.31 + Math.cos(y * 0.17) * 3) + 0.25 * Math.cos(y * 0.23 - Math.sin(x * 0.13) * 2);
  return Array.from({ length: n }, (_, k) => {
    const [dx, dy] = path(k), px = new Float32Array(W * H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) px[y * W + x] = tex(x - dx, y - dy);
    return { w: W, h: H, px };
  });
}

describe('point tracker', () => {
  it('follows sub-pixel motion within 0.1 px', () => {
    const path = (k: number): [number, number] => [k * 1.37, Math.sin(k * 0.4) * 5.5];
    const out = trackPoints(frames(24, path), { key: 'k', src: '', points: [[80, 60]], size: 21, search: 12, startAt: 0, duration: 1, fps: 24 })[0];
    out.forEach((p, k) => { const [dx, dy] = path(k); expect(Math.hypot(p[0] - (80 + dx), p[1] - (60 + dy))).toBeLessThan(0.1); });
    expect(Math.min(...out.map((p) => p[2]))).toBeGreaterThan(0.9);
  });
  it('is deterministic', () => {
    const f = frames(10, (k) => [k * 2, k]);
    const req = { key: 'k', src: '', points: [[70, 50]], size: 21, search: 12, startAt: 0, duration: 1, fps: 24 };
    expect(trackPoints(f, req)).toEqual(trackPoints(f, req));
  });
  it('validates track() input', () => {
    expect(() => comp({ duration: '1s' }, (c) => { c.track('a.mp4', {}); })).toThrow(/point/);
  });
  it('stabilize rewrites anchor/position to cancel the track', () => {
    let t: any, plate: any;
    const cp = comp({ width: 640, height: 360, duration: 10 }, (c) => {
      t = c.track('a.mp4', { point: [100, 100] });
      plate = c.video('a.mp4', { width: 640, height: 360, fit: 'cover' });
      t.stabilize(plate);
    });
    cp.trackData = new Map([[t.request.key, { width: 640, height: 360, fps: 30, startAt: 0, points: [Array.from({ length: 10 }, (_, k) => [100 + k * 3, 100 - k, 1])] }]]);
    const l = cp.evaluate(6).layers.find((x: any) => x.type === 'video')!;
    // the feature (118, 94) is the anchor, placed where the feature was on frame 0
    expect(l.transform.anchor).toEqual([118, 94]);
    expect(l.transform.position.slice(0, 2)).toEqual([100, 100]);
  });
});
