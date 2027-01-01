import { comp, key, fx, rect, ellipse, star } from 'kinesis';

// Gallery: every effect applied to the same tile, labelled.
export default comp({ width: 1920, height: 1080, fps: 30, duration: '2s', background: '#121216' }, (c) => {
  const cells: [string, any[]][] = [
    ['blur', [fx.blur({ radius: 14 })]],
    ['directionalBlur', [fx.directionalBlur({ angle: 0, length: 60 })]],
    ['radialBlur zoom', [fx.radialBlur({ amount: 0.25 })]],
    ['glow', [fx.glow({ radius: 40, threshold: 0.3, intensity: 1.2 })]],
    ['dropShadow', [fx.dropShadow({ distance: 18, blur: 24, opacity: 0.8 })]],
    ['levels', [fx.levels({ inBlack: 0.2, inWhite: 0.8, gamma: 1.4 })]],
    ['curves', [fx.curves({ points: [[0, 0.1], [0.3, 0.12], [0.7, 0.9], [1, 1]] })]],
    ['hueSat', [fx.hueSat({ hue: 120, saturation: 0.3 })]],
    ['tint', [fx.tint({ black: '#1e1b4b', white: '#fde68a' })]],
    ['gradientRamp', [fx.gradientRamp({ startColor: '#f43f5e', endColor: '#3b82f6', from: [0, 0], to: [200, 200] })]],
    ['fractalNoise', [fx.fractalNoise({ scale: 60, evolution: key([[0, 0], ['2s', 360, 'linear']]), mode: 'overlay', opacity: 0.9 })]],
    ['turbulentDisplace', [fx.turbulentDisplace({ amount: 18, size: 50, evolution: key([[0, 0], ['2s', 180, 'linear']]) })]],
    ['chromaticAberration', [fx.chromaticAberration({ amount: 10 })]],
    ['filmGrain', [fx.filmGrain({ amount: 0.25, size: 2 })]],
    ['vignette', [fx.vignette({ amount: 0.9 })]],
    ['lightRays', [fx.lightRays({ length: 0.6, intensity: 0.8, threshold: 0.4 })]],
    ['glitch', [fx.glitch({ amount: 0.8 })]],
    ['pixelate', [fx.pixelate({ size: 14 })]],
    ['waveWarp', [fx.waveWarp({ amplitude: 12, wavelength: 80 })]],
    ['linearWipe', [fx.linearWipe({ completion: 0.5, angle: 30, feather: 40 })]],
    ['radialWipe', [fx.radialWipe({ completion: 0.65, feather: 0.05 })]],
    ['invert', [fx.invert()]],
    ['exposure', [fx.exposure({ exposure: 1 })]],
    ['brightnessContrast', [fx.brightnessContrast({ brightness: 0.1, contrast: 0.6 })]],
  ];
  const cols = 6, w = 300, h = 250;
  cells.forEach(([name, effects], i) => {
    const x = 160 + (i % cols) * 320, y = 140 + Math.floor(i / cols) * 270;
    c.image('assets/photo.png', { position: [x, y - 10], width: 200, effects });
    c.shape({ position: [x, y - 10], shapes: [star({ points: 5, outerRadius: 60, innerRadius: 26, fill: '#ffffff' })], effects: name === 'dropShadow' || name === 'glow' ? effects : [] });
    c.text(name, { position: [x, y + 112], size: 22, color: '#a1a1aa', font: 'Inter', weight: 500, tags: ['decorative'] });
  });
});
