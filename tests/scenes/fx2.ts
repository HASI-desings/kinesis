import { comp, key, fx, star, rect } from 'kinesis';

// Gallery of the studio / distortion / keying / layer-style / edit / simulation effects.
export default comp({ width: 1920, height: 1760, fps: 30, duration: '2s', background: '#101014' }, (c) => {
  const P = 'assets/night.png';
  const cells: [string, string, any[]][] = [
    ['bloom', P, [fx.bloom({ threshold: 0.55, radius: 80, intensity: 1.2 })]],
    ['anamorphicStreaks', P, [fx.anamorphicStreaks({ threshold: 0.7, length: 300, intensity: 1.4 })]],
    ['halation', P, [fx.halation({ threshold: 0.5, radius: 20, intensity: 1.2 })]],
    ['lensFlare', P, [fx.lensFlare({ position: key([[0, [-40, -20]], ['2s', [60, 30]]]), brightness: 1 })]],
    ['lightLeak', P, [fx.lightLeak({ intensity: 1, side: 'left' })]],
    ['colorGrade tealOrange', P, [fx.colorGrade({ look: 'tealOrange' })]],
    ['colorGrade noir', P, [fx.colorGrade({ look: 'noir' })]],
    ['lut warm.cube', P, [fx.lut({ src: 'assets/warm.cube' })]],
    ['ripple', P, [fx.ripple({ amplitude: 8, wavelength: 30 })]],
    ['twirl', P, [fx.twirl({ angle: 220, radius: 90 })]],
    ['bulge', P, [fx.bulge({ amount: 0.6, radius: 80 })]],
    ['lensDistortion', P, [fx.lensDistortion({ amount: -0.5, fringe: 0.08 })]],
    ['displacementMap', P, [fx.displacementMap({ src: 'assets/dispmap.png', amount: 14 })]],
    ['meshWarp', P, [fx.meshWarp({ grid: [[[0, 0], [0, 0], [0, 0]], [[0, 0], [30, -30], [0, 0]], [[0, 0], [0, 0], [0, 0]]] })]],
    ['puppet', P, [fx.puppet({ pins: [{ from: [-80, -80], to: [-80, -80] }, { from: [80, 80], to: [80, 80] }, { from: [80, -80], to: [40, -120] }, { from: [-80, 80], to: [-80, 80] }] })]],
    ['chromaKey', 'assets/greenscreen.png', [fx.chromaKey({ color: '#1fb24a', tolerance: 0.08, softness: 0.06 })]],
    ['removeBackground', 'assets/studio.png', [fx.removeBackground({})]],
    ['dodgeBurn', P, [fx.dodgeBurn({ regions: [{ center: [-50, -40], radius: 70, amount: 1 }, { center: [60, 50], radius: 80, amount: -1.2 }] })]],
    ['clone / heal', P, [fx.clone({ from: [-60, -60], to: [50, 40], radius: 40 })]],
    ['tiltShift', P, [fx.tiltShift({ width: 40, feather: 40, blur: 12 })]],
    ['vhs', P, [fx.vhs({ amount: 1 })]],
    ['datamosh', P, [fx.datamosh({ amount: 0.4, blockSize: 16 })]],
    ['rgbSplit', P, [fx.rgbSplit({ amount: 10 })]],
    ['halftone', P, [fx.halftone({ size: 8 })]],
    ['halftone color', P, [fx.halftone({ size: 7, mode: 'color' })]],
    ['posterize', P, [fx.posterize({ levels: 4 })]],
    ['scanlines', P, [fx.scanlines({ count: 80, intensity: 0.5 })]],
    ['kaleidoscope', P, [fx.kaleidoscope({ segments: 8, angle: 200 })]],
    ['mirror', P, [fx.mirror({ axis: 'x' })]],
    ['speedLines', P, [fx.speedLines({ count: 90, inner: 0.4 })]],
    ['caustics', P, [fx.caustics({ scale: 160, intensity: 0.8, onlyOnLayer: true })]],
  ];
  const cols = 6, w = 300;
  cells.forEach(([name, src, effects], i) => {
    const x = 160 + (i % cols) * 320, y = 130 + Math.floor(i / cols) * 250;
    c.image(src, { position: [x, y - 10], width: 200, effects });
    c.text(name, { position: [x, y + 104], size: 20, color: '#a1a1aa', font: 'Inter', weight: 500, tags: ['decorative'] });
  });
  // shape-based effects on a star: layer styles, fire, smoke, gooey
  const shapeCells: [string, any[]][] = [
    ['stroke + outerGlow', [fx.stroke({ size: 6, color: '#fbbf24' }), fx.outerGlow({ size: 30, color: '#fb923c' })]],
    ['bevel + innerShadow', [fx.bevel({ size: 14 }), fx.innerShadow({ distance: 6, size: 10 })]],
    ['gradientOverlay + innerGlow', [fx.gradientOverlay({ colors: ['#f43f5e', '#8b5cf6', '#06b6d4'] }), fx.innerGlow({ size: 16, color: '#ffffff' })]],
    ['fire', [fx.fire({ height: 120, turbulence: 30, scale: 30 })]],
    ['smoke', [fx.smoke({ height: 150, density: 0.8, scale: 60 })]],
    ['gooey', [fx.gooey({ radius: 12 })]],
  ];
  shapeCells.forEach(([name, effects], i) => {
    const x = 160 + i * 320, y = 1640;
    const shapes = name === 'gooey'
      ? [0, 1, 2].map((k) => star({ points: 5, outerRadius: 34, innerRadius: 15, fill: '#60a5fa', position: [(k - 1) * 46, (k % 2) * 20 - 10] } as any))
      : [star({ points: 5, outerRadius: 64, innerRadius: 28, fill: name === 'fire' || name === 'smoke' ? '#fcd34d' : '#3b82f6' })];
    c.shape({ position: [x, y - 60], shapes, effects });
    c.text(name, { position: [x, y + 40], size: 20, color: '#a1a1aa', font: 'Inter', weight: 500, tags: ['decorative'] });
  });
});
