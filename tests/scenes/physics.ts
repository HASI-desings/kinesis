import { comp, circle, rect, path } from 'kinesis';

// Physics: letters drop and pile, balls bounce off a ramp, a tower of boxes gets knocked over.
export default comp({ width: 1920, height: 1080, fps: 30, duration: '5s', background: '#0f1115' }, (c) => {
  const world = c.physics({ gravity: 2600, bounds: 'box', floor: 1000 });
  c.solid({ name: 'floor', color: '#1d2129', width: 1920, height: 80, position: [960, 1040] });
  // static ramp
  const ramp = world.body({ shape: 'box', size: [700, 30], position: [520, 640], rotation: 18, static: true });
  c.shape({ name: 'ramp', position: ramp.position, rotation: ramp.rotation, shapes: [rect({ size: [700, 30], fill: '#2a303c', radius: 6 })] });
  // bouncing balls, staggered spawn
  ['#f43f5e', '#f59e0b', '#22c55e', '#3b82f6', '#a855f7'].forEach((col, i) => {
    const r = 26 + i * 6;
    const b = world.body({ shape: 'circle', radius: r, position: [240 + i * 90, -60], restitution: 0.55, friction: 0.3, spawn: `${i * 0.25}s` });
    c.shape({ name: `ball${i}`, position: b.position, rotation: b.rotation, opacity: b.visible, shapes: [circle(r, { fill: col }), rect({ size: [r * 0.9, 5], fill: 'rgba(255,255,255,0.5)', position: [r * 0.3, 0] })] });
  });
  // box tower
  for (let k = 0; k < 6; k++) {
    const b = world.body({ shape: 'box', size: [110, 80], position: [1500, 960 - k * 80], friction: 0.7, restitution: 0.05 });
    c.shape({ name: `box${k}`, position: b.position, rotation: b.rotation, shapes: [rect({ size: [110, 80], fill: k % 2 ? '#e5e7eb' : '#9ca3af', radius: 4 })] });
  }
  // a heavy wrecking ball launched at the tower
  const w = world.body({ shape: 'circle', radius: 55, position: [900, 700], velocity: [1500, -500], density: 6, spawn: '2s', restitution: 0.2 });
  c.shape({ name: 'wrecker', position: w.position, rotation: w.rotation, opacity: w.visible, shapes: [circle(55, { fill: '#fafafa' })] });
  // confetti burst that lands and bounces on the floor
  c.particles({ name: 'confetti', position: [960, 300], burst: 160, speed: [500, 1300], direction: -90, spread: 120, gravity: [0, 2200], floor: 700, bounce: 0.35, life: 5, size: [6, 12], shape: 'square', spin: [-400, 400], colors: ['#f43f5e', '#facc15', '#22c55e', '#38bdf8'], emitFrom: '0.2s' });
  // a triangle
  const tri = world.body({ shape: 'polygon', points: [[0, -60], [60, 50], [-60, 50]], position: [1100, -100], angularVelocity: 90, spawn: '0.6s' });
  c.shape({ name: 'tri', position: tri.position, rotation: tri.rotation, opacity: tri.visible, shapes: [path(tri.path!, { fill: '#06b6d4' })] });
});
