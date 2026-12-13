import { comp, key, rect, ellipse, fx, BLEND_MODES } from 'kinesis';

export default comp({ width: 1920, height: 1080, fps: 30, duration: '2s', background: '#0d0d12', motionBlur: { shutterAngle: 180, samples: 16 } }, (c) => {
  // motion blur on vs off
  c.shape({ name: 'mb-on', motionBlur: true, position: key([[0, [200, 150]], ['0.5s', [1700, 150], 'easeInOutCubic']]).loopOut('pingpong'), shapes: [rect({ size: [120, 120], radius: 16, fill: '#f59e0b' })] });
  c.shape({ name: 'mb-off', position: key([[0, [200, 320]], ['0.5s', [1700, 320], 'easeInOutCubic']]).loopOut('pingpong'), shapes: [rect({ size: [120, 120], radius: 16, fill: '#64748b' })] });
  c.text('motion blur 180° × 16 samples', { position: [960, 60], size: 28, color: '#888' });
  // rotation motion blur
  c.shape({ motionBlur: true, position: [200, 560], rotation: key([[0, 0], ['2s', 1440, 'linear']]), shapes: [rect({ size: [200, 30], radius: 15, fill: '#22d3ee' })] });
  // particles
  c.particles({ position: [600, 620], emitter: [0, 0], rate: 120, life: [0.8, 1.6], speed: [150, 420], direction: -90, spread: 50, gravity: [0, 420], size: [4, 12],
    colors: ['#fde68a', '#f59e0b', '#fb7185'], additive: true, seed: 7, turbulence: { amount: 60 } });
  // blend modes over a gradient
  c.solid({ width: 1000, height: 400, position: [1360, 760], color: '#fff', effects: [fx.gradientRamp({ startColor: '#1e3a8a', endColor: '#f472b6', from: [0, 0], to: [1000, 0] })] });
  BLEND_MODES.slice(1, 17).forEach((m, i) => {
    const x = 940 + (i % 8) * 120, y = 640 + Math.floor(i / 8) * 200;
    c.shape({ position: [x, y], blend: m, shapes: [ellipse({ size: [100, 100], fill: '#22c55e' })] });
    c.text(m, { position: [x, y + 70], size: 16, color: '#fff' });
  });
  // adjustment layer: vignette + grain over everything
  c.adjustment({ effects: [fx.vignette({ amount: 0.6 }), fx.filmGrain({ amount: 0.05 })] });
});
