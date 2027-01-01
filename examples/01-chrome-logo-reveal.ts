import { comp, mesh, key, fx } from 'kinesis';

/**
 * Chrome 3D logo reveal — the classic product/channel sting.
 * Extruded bevelled type swings in, the camera dollies, a flare sweeps across, bloom and
 * anamorphic streaks catch the highlights. Swap the text (or use mesh.path(yourLogoSvgPath)).
 */
export default comp({ width: 1920, height: 1080, fps: 30, duration: '4s', background: '#07080b' }, (c) => {
  c.scene3d({
    name: 'logo3d',
    objects: [
      { geometry: mesh.text('NOVA', { size: 300, depth: 90, bevel: 12, weight: 900 }), material: 'chrome',
        rotation: key([[0, [0, -70, 0]], ['1.6s', [0, 8, 0], 'easeOutCubic'], ['4s', [0, 0, 0], 'easeInOutSine']]),
        position: key([[0, [0, 0, 900]], ['1.6s', [0, 0, 0], 'easeOutCubic']]) },
      { geometry: mesh.text('STUDIOS', { size: 64, depth: 14, bevel: 2, weight: 600, tracking: 400 }), material: 'gold',
        position: key([['1.2s', [0, 230, 300]], ['2.2s', [0, 230, 0], 'easeOutCubic']]) },
    ],
    environment: 'studio',
    envRotation: key([[0, -60], ['4s', 30]]),
    floor: { y: 300, opacity: 0.5, reflection: 0.3 },
    camera: { distance: key([[0, 1.15], ['4s', 0.95, 'easeInOutSine']]) },
    dof: { aperture: 6 },
  });
  // finishing: highlights bloom, streaks, a flare that sweeps as the logo lands
  c.adjustment({
    name: 'finish',
    effects: [
      fx.bloom({ threshold: 0.72, radius: 40, intensity: 0.8 }),
      fx.anamorphicStreaks({ threshold: 0.85, length: 0.6, intensity: 0.5, color: '#8fb8ff' }),
      fx.lensFlare({ position: key([['1.2s', [200, 380]], ['3.2s', [1700, 420], 'easeInOutSine']]), brightness: key([['1.2s', 0], ['1.8s', 1], ['3.4s', 0]]) }),
      fx.vignette({ amount: 0.5 }),
      fx.filmGrain({ amount: 0.05 }),
    ],
  });
});
