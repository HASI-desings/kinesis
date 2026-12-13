import { comp, key, rect, ellipse, polygon, star, path, group, gradient, rectPath, starPath, toSvgPath, ellipsePath, type EaseLike } from 'kinesis';

export default comp({ width: 1920, height: 1080, fps: 30, duration: '3s', background: '#101014' }, (c) => {
  const T = (a: number, b: number, e: EaseLike = 'expoOut') => key([[0, a], ['2s', b, e]]);
  // trim paths: draw-on stroke with offset spin
  c.shape({ position: [260, 260], shapes: [ellipse({ size: [260, 260], fill: null, stroke: '#f5d07a', strokeWidth: 14, lineCap: 'round', trim: { start: 0, end: T(0, 0.8), offset: key([[0, 0], ['3s', 0.5, 'linear']]) } })] });
  // morph: rect -> star -> circle (different point counts)
  c.shape({ position: [700, 260], shapes: [path(key([[0, toSvgPath(rectPath(220, 220, 20))], ['1.2s', toSvgPath(starPath(6, 140, 60)), 'smooth'], ['2.4s', toSvgPath(ellipsePath(240, 240)), 'smooth']]), { fill: gradient.linear(['#ff6b6b', '#845ef7'], [-120, -120], [120, 120]) })] });
  // repeater: radial burst
  c.shape({ position: [1160, 260], rotation: key([[0, 0], ['3s', 60, 'linear']]), shapes: [rect({ size: [16, 70], radius: 8, position: [0, -110], fill: '#38bdf8', repeater: { copies: 12, rotation: 30, startOpacity: 1, endOpacity: 0.15 } })] });
  // polygon with round corners + offset path outline
  c.shape({ position: [1620, 260], shapes: [
    polygon({ points: 6, radius: 120, fill: '#22c55e', roundCorners: 18 }),
    polygon({ points: 6, radius: 120, fill: null, stroke: '#bbf7d0', strokeWidth: 4, offsetPath: 26, dash: [10, 10] }),
  ] });
  // wiggle paths + radial gradient
  c.shape({ position: [260, 760], shapes: [star({ points: 8, outerRadius: 150, innerRadius: 90, fill: gradient.radial(['#fde68a', '#f97316', '#7c2d12'], [0, 0], 150), wigglePath: { size: 8, detail: 6, speed: 2 } })] });

  // MASKS: feathered, expanded, inverted, subtract
  c.image('assets/photo.png', { position: [700, 760], width: 300, masks: [{ path: toSvgPath(ellipsePath(260, 260)), feather: 40 }] });
  c.image('assets/photo.png', { position: [1160, 760], width: 300, masks: [{ path: toSvgPath(rectPath(300, 300)) }, { path: toSvgPath(starPath(5, 120, 50)), mode: 'subtract', expansion: key([[0, 0], ['2s', 12]]) }] });

  // MATTES: luma matte text over gradient; alpha inverted
  const m = c.text('MATTE', { font: 'Inter', weight: 900, size: 120, position: [1620, 700], color: '#fff' });
  c.solid({ color: '#f43f5e', width: 620, height: 200, position: [1620, 700], matte: { layer: m, mode: 'luma' }, effects: [] });
  const disc = c.shape({ position: [1620, 880], shapes: [ellipse({ size: key([[0, [0, 0]], ['2s', [220, 220]]]), fill: '#fff' })] });
  c.solid({ color: '#a78bfa', width: 460, height: 120, position: [1620, 880], matte: { layer: disc, mode: 'alphaInverted' } });
});
