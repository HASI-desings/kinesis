import { describe, it, expect } from 'vitest';
import {
  comp, key, easings, cubicBezier, spring, toFrames, rng, interpolate, parseColor, mixColor, contrastRatio,
  rectPath, ellipsePath, starPath, trimPath, pathLength, morphPath, parseSvgPath, toSvgPath, overshoot, anticipate,
  selectAmount, reveal, linear, ease, staggerOrder, wiggle, matrix, springPosition,
} from '../../src/index.ts';

const env = (fps = 30, duration = 300, markers: Record<string, number> = {}) => ({
  fps, duration, marker: (n: string) => markers[n], layer: () => { throw new Error('no'); },
});
const ctx = (frame: number, e = env()) => ({ frame, offset: 0, env: e as any, seed: 't' });

describe('time', () => {
  it('parses units', () => {
    const c = { fps: 30 };
    expect(toFrames(15, c)).toBe(15);
    expect(toFrames('1.5s', c)).toBe(45);
    expect(toFrames('500ms', c)).toBe(15);
    expect(toFrames('10f', c)).toBe(10);
    expect(toFrames('1:02', c)).toBe(62 * 30);
  });
  it('resolves markers with offsets', () => {
    const c = { fps: 30, duration: 300, marker: (n: string) => (n === 'drop' ? 120 : undefined) };
    expect(toFrames('drop', c)).toBe(120);
    expect(toFrames('drop+0.5s', c)).toBe(135);
    expect(toFrames('drop-10f', c)).toBe(110);
    expect(toFrames('end-1s', c)).toBe(270);
  });
  it('errors helpfully', () => {
    expect(() => toFrames('nope', { fps: 30 })).toThrow(/marker/);
  });
});

describe('easing', () => {
  it('all penner easings hit endpoints', () => {
    for (const [name, f] of Object.entries(easings)) {
      if (name === 'hold') continue;
      expect(f(0), name).toBeCloseTo(0, 5);
      expect(f(1), name).toBeCloseTo(1, 5);
    }
  });
  it('cubic bezier matches CSS ease', () => {
    const e = cubicBezier(0.25, 0.1, 0.25, 1);
    expect(e(0.5)).toBeCloseTo(0.8024, 3);
  });
  it('back easing overshoots', () => {
    expect(Math.max(...Array.from({ length: 50 }, (_, k) => easings.easeOutBack(k / 49)))).toBeGreaterThan(1.05);
  });
  it('spring settles to 1', () => {
    expect(springPosition(5, { stiffness: 170, damping: 18 })).toBeCloseTo(1, 4);
    const s = spring({ stiffness: 200, damping: 10 });
    expect(s(1)).toBeCloseTo(1, 5);
    expect(Math.max(...Array.from({ length: 100 }, (_, k) => s(k / 99)))).toBeGreaterThan(1.01);
  });
  it('easy ease is symmetric S', () => {
    expect(easings.easyEase(0.5)).toBeCloseTo(0.5, 3);
    expect(easings.easyEase(0.1)).toBeLessThan(0.1);
  });
});

describe('keyframes', () => {
  it('interpolates numbers with arrival ease', () => {
    const t = key([[0, 0], [30, 100, 'linear']]);
    expect(t.evaluate(ctx(15))).toBe(50);
    expect(t.evaluate(ctx(-5))).toBe(0);
    expect(t.evaluate(ctx(99))).toBe(100);
  });
  it('accepts seconds and markers', () => {
    const t = key([['drop', 0], ['drop+1s', 10, 'linear']]);
    expect(t.evaluate(ctx(75, env(30, 300, { drop: 60 })))).toBeCloseTo(5);
  });
  it('hold keyframes jump', () => {
    const t = key([[0, 0], [10, 5, 'hold']]);
    expect(t.evaluate(ctx(9.99))).toBe(0);
    expect(t.evaluate(ctx(10))).toBe(5);
  });
  it('interpolates arrays and colors (OKLab)', () => {
    const t = key([[0, [0, 0]], [10, [10, 20], 'linear']]);
    expect(t.evaluate(ctx(5))).toEqual([5, 10]);
    const c = key([[0, '#000000'], [10, '#ffffff', 'linear']]).evaluate(ctx(5)) as string;
    const [r] = parseColor(c);
    expect(r).toBeGreaterThan(0.35); // perceptual mid-grey is lighter than sRGB 0.5 linear mix's midpoint would suggest
    expect(r).toBeLessThan(0.5);
  });
  it('loopOut cycle / pingpong / offset', () => {
    const t = key([[0, 0], [10, 10, 'linear']]);
    expect(t.loopOut('cycle').evaluate(ctx(15))).toBeCloseTo(5);
    expect(t.loopOut('pingpong').evaluate(ctx(15))).toBeCloseTo(5);
    expect(t.loopOut('pingpong').evaluate(ctx(12))).toBeCloseTo(8);
    expect(t.loopOut('offset').evaluate(ctx(15))).toBeCloseTo(15);
    expect(t.loopOut('continue').evaluate(ctx(20))).toBeCloseTo(20, 1);
  });
  it('posterizeTime steps', () => {
    const t = key([[0, 0], [30, 30, 'linear']]).posterize(10);
    expect(t.evaluate(ctx(4))).toBe(3);
    expect(t.evaluate(ctx(5))).toBe(3);
  });
  it('spring keyframes reach target exactly', () => {
    const t = key([[0, 0], [30, 100, { stiffness: 120, damping: 8 }]]);
    expect(t.evaluate(ctx(30))).toBe(100);
    expect(t.evaluate(ctx(29.999))).toBeCloseTo(100, 0);
  });
  it('path morph between different point counts', () => {
    const a = rectPath(100, 100), b = starPath(7, 80, 30);
    const m = morphPath(a, b, 0.5);
    expect(m.contours[0].v.length).toBeGreaterThanOrEqual(64);
    const t = key([[0, toSvgPath(a)], [10, toSvgPath(b), 'linear']]);
    expect((t.evaluate(ctx(5)) as any).kind).toBe('path');
  });
});

describe('expressions', () => {
  it('wiggle is deterministic and bounded', () => {
    const t = wiggle(3, 20, 100, { seed: 4 });
    const vals = Array.from({ length: 200 }, (_, k) => t.evaluate(ctx(k)) as number);
    expect(new Set(vals).size).toBeGreaterThan(100);
    expect(Math.max(...vals.map((v) => Math.abs(v - 100)))).toBeLessThanOrEqual(25);
    expect(t.evaluate(ctx(42))).toBe(wiggle(3, 20, 100, { seed: 4 }).evaluate(ctx(42)));
  });
  it('expr receives value and valueAtTime', () => {
    const t = key([[0, 0], [30, 30, 'linear']]).expr(({ value, valueAtTime, time }) => value + valueAtTime(time - 0.5));
    expect(t.evaluate(ctx(30))).toBeCloseTo(30 + 15);
  });
  it('linear()/ease() remaps', () => {
    expect(linear(5, 0, 10, 0, 100)).toBe(50);
    expect(linear(-5, 0, 10, 0, 100)).toBe(0);
    expect(ease(5, 0, 10, 0, 100)).toBe(50);
    expect(ease(2, 0, 10, 0, 100)).toBeLessThan(20);
  });
  it('links to other layers', () => {
    const c = comp({ duration: '2s', fps: 30 }, (c) => {
      c.solid({ name: 'a', rotation: key([[0, 0], [30, 90, 'linear']]) });
      c.solid({ name: 'b', rotation: ({ layer }) => layer('a').get('rotation') * 2 });
    });
    const tree = c.evaluate(15);
    expect(tree.layers[1].transform.rotation).toBeCloseTo(90);
  });
});

describe('rng & noise', () => {
  it('seeded rng is reproducible', () => {
    const a = rng(7), b = rng(7), c = rng(8);
    const xs = [a(), a(), a()];
    expect([b(), b(), b()]).toEqual(xs);
    expect(c()).not.toBe(xs[0]);
  });
});

describe('paths', () => {
  it('trim paths length', () => {
    const p = rectPath(100, 100);
    expect(pathLength(p)).toBeCloseTo(400, 0);
    expect(pathLength(trimPath(p, 0, 0.5))).toBeCloseTo(200, 0);
    expect(pathLength(trimPath(p, 0.25, 0.5, 0.9))).toBeCloseTo(100, 0); // wrap-around
    expect(pathLength(ellipsePath(100, 100))).toBeCloseTo(Math.PI * 100, 0);
  });
  it('parses svg', () => {
    const p = parseSvgPath('M0 0 L10 0 L10 10 Z');
    expect(p.contours[0].closed).toBe(true);
    expect(pathLength(p)).toBeCloseTo(10 + 10 + Math.SQRT2 * 10, 3);
  });
});

describe('color', () => {
  it('parses formats', () => {
    expect(parseColor('#fff')).toEqual([1, 1, 1, 1]);
    expect(parseColor('rgba(255,0,0,0.5)')).toEqual([1, 0, 0, 0.5]);
    expect(parseColor('hsl(120, 100%, 50%)')[1]).toBeCloseTo(1);
  });
  it('contrast ratio', () => {
    expect(contrastRatio('#000', '#fff')).toBeCloseTo(21);
    expect(mixColor('#000', '#fff', 0)).toEqual([0, 0, 0, 1]);
  });
});

describe('motion helpers', () => {
  it('overshoot passes target then settles', () => {
    const t = overshoot(0, 100, { duration: 30 });
    const vals = Array.from({ length: 31 }, (_, k) => t.evaluate(ctx(k)) as number);
    expect(Math.max(...vals)).toBeGreaterThan(105);
    expect(vals[30]).toBe(100);
  });
  it('anticipate pulls back first', () => {
    const t = anticipate(0, 100, { duration: 30 });
    expect(Math.min(...Array.from({ length: 31 }, (_, k) => t.evaluate(ctx(k)) as number))).toBeLessThan(-5);
  });
  it('stagger orders', () => {
    expect(staggerOrder(5, 'center')).toEqual([2, 1, 0, 1, 2]);
    expect(staggerOrder(4, 'end')).toEqual([3, 2, 1, 0]);
  });
});

describe('text animators', () => {
  it('reveal stagger amounts go 1 -> 0', () => {
    const a = reveal({ each: 3, duration: 10, ease: 'linear' });
    expect(selectAmount(a, { index: 0, count: 5 }, 0, 30)).toBe(1);
    expect(selectAmount(a, { index: 0, count: 5 }, 5 / 30, 30)).toBeCloseTo(0.5);
    expect(selectAmount(a, { index: 2, count: 5 }, 5 / 30, 30)).toBe(1);
    expect(selectAmount(a, { index: 4, count: 5 }, 100, 30)).toBe(0);
  });
  it('range selector square coverage', () => {
    const a = { props: {}, range: { start: 0, end: 0.5 } };
    expect(selectAmount(a, { index: 0, count: 4 }, 0, 30)).toBe(1);
    expect(selectAmount(a, { index: 2, count: 4 }, 0, 30)).toBe(0);
    expect(selectAmount({ props: {}, range: { start: 0, end: 0.375 } }, { index: 1, count: 4 }, 0, 30)).toBeCloseTo(0.5);
  });
});

describe('comp', () => {
  it('evaluates deterministically and respects at()/in/out', () => {
    const c = comp({ duration: '4s', fps: 30, background: '#111' }, (c) => {
      c.solid({ name: 'bg', color: '#222' });
      c.at('1s', () => c.text('Hi', { name: 'hi', opacity: key([[0, 0], ['0.5s', 1]]) }));
      c.marker('drop', '2s');
    });
    expect(c.evaluate(10).layers.map((l) => l.name)).toEqual(['bg']);
    const t = c.evaluate(45);
    expect(t.layers[1].name).toBe('hi');
    expect(t.layers[1].transform.opacity).toBe(1);
    expect(JSON.stringify(c.evaluate(37))).toBe(JSON.stringify(c.evaluate(37)));
    expect(c.markers.get('drop')).toBe(60);
  });
  it('responsive variants rebuild', () => {
    const c = comp({ duration: '1s' }, (c) => { c.text('x', { size: 100 * c.unit, position: [c.width / 2, c.height * 0.8] }); });
    const v = c.variant({ format: '9:16' });
    expect(v.width).toBe(1080);
    expect(v.evaluate(0).layers[0].transform.position[1]).toBeCloseTo(1920 * 0.8);
  });
  it('seq lays clips end to end', () => {
    const starts: number[] = [];
    comp({ duration: '10s', fps: 30 }, (c) => {
      c.seq([() => { starts.push(c.now); return '1s'; }, ['2s', () => { starts.push(c.now); }], () => { starts.push(c.now); return 10; }], { gap: '0.5s' });
    });
    expect(starts).toEqual([0, 45, 120]);
  });
});

describe('matrix', () => {
  it('lookAt camera maps center plane 1:1 direction', () => {
    const v = matrix.lookAt([960, 540, -1000], [960, 540, 0]);
    const p = matrix.transformPoint(v, 1060, 640, 0);
    expect(p[0]).toBeCloseTo(100);
    expect(p[1]).toBeCloseTo(100);
    expect(p[2]).toBeCloseTo(1000);
  });
});
