import { comp, key, fx } from 'kinesis';

/**
 * Trailer title card: type resolves from a blur through drifting smoke, with film halation,
 * a light leak, anamorphic streaks and a blockbuster grade — the finishing stack of a film title.
 */
export default comp({ width: 1920, height: 1080, fps: 24, duration: '5s', background: '#050505' }, (c) => {
  c.text('THE LAST LIGHT', {
    name: 'title', size: 150, weight: 300, tracking: key([[0, 60], ['4s', 24, 'easeOutCubic']]), color: '#f3e9d2', position: c.center,
    opacity: key([[0, 0], ['1.5s', 1]]), effects: [fx.blur({ radius: key([[0, 30], ['2s', 0, 'easeOutCubic']]) }), fx.smoke({ height: 260, density: 0.5, keepSource: true })],
  });
  c.text('IN CINEMAS THIS WINTER', { name: 'sub', size: 34, weight: 500, tracking: 14, color: '#c9b79c', position: [960, 660], opacity: key([['2.4s', 0], ['3.4s', 1]]) });
  c.adjustment({
    name: 'film', effects: [
      fx.halation({ threshold: 0.6, radius: 18, intensity: 0.6 }),
      fx.anamorphicStreaks({ threshold: 0.8, intensity: 0.4 }),
      fx.lightLeak({ intensity: 0.45, side: 'left', speed: 0.3 }),
      fx.colorGrade({ look: 'blockbuster' }),
      fx.filmGrain({ amount: 0.08, fps: 24 }),
      fx.vignette({ amount: 0.6 }),
    ],
  });
});
