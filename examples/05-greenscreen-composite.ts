import { comp, fx } from 'kinesis';

/**
 * Green-screen composite: key the subject, choke the edge, suppress spill, then match it into the
 * plate with a shared LUT, light wrap-style glow and grain so both layers sit in one world.
 */
export default comp({ width: 1440, height: 960, fps: 30, duration: '2s', background: '#000' }, (c) => {
  c.image('assets/night.png', { name: 'plate', width: 1440, height: 960, fit: 'cover', effects: [fx.blur({ radius: 4 })] });
  c.image('assets/greenscreen.png', {
    name: 'subject', width: 1440, height: 960, fit: 'cover', scale: (x) => 1 + x.time * 0.02,
    effects: [
      fx.chromaKey({ color: '#22b14c', tolerance: 0.3, softness: 0.08, spill: 0.6, choke: 1 }),
      fx.outerGlow({ size: 18, color: '#ff9bd2', opacity: 0.35 }),
    ],
  });
  c.adjustment({ name: 'match', effects: [fx.lut({ src: 'assets/warm.cube', amount: 0.8 }), fx.filmGrain({ amount: 0.06 }), fx.vignette({ amount: 0.4 })] });
});
