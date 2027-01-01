import { comp, rect } from 'kinesis';

/**
 * Physics title: each letter is a rigid body that drops, bounces and settles into a pile, then a
 * confetti burst lands on the floor. Deterministic: every render is identical.
 */
export default comp({ width: 1920, height: 1080, fps: 30, duration: '4s', background: '#f4efe6' }, (c) => {
  const world = c.physics({ gravity: 2600, bounds: [330, -3000, 1260, 3900] });
  c.solid({ name: 'floor', color: '#1f2937', width: 1920, height: 180, position: [960, 990] });
  const word = 'BOUNCE';
  [...word].forEach((ch, i) => {
    const b = world.body({ shape: 'box', size: [170, 190], position: [620 + i * 136, -200 - i * 140], rotation: (i % 2 ? 12 : -9), restitution: 0.35, friction: 0.6, spawn: `${i * 0.12}s` });
    c.shape({ name: `tile${i}`, position: b.position, rotation: b.rotation, opacity: b.visible, shapes: [rect({ size: [170, 190], radius: 18, fill: ['#dc2626', '#c2410c', '#047857', '#1d4ed8', '#6d28d9', '#be185d'][i] })] });
    c.text(ch, { name: `ch${i}`, position: b.position, rotation: b.rotation, opacity: b.visible, size: 150, weight: 900, color: '#fff' });
  });
  c.particles({ name: 'confetti', position: [960, 400], burst: 180, speed: [700, 1500], direction: -90, spread: 110, gravity: [0, 2400], floor: 500, bounce: 0.3,
    life: 4, size: [8, 14], shape: 'square', spin: [-500, 500], colors: ['#ef4444', '#f59e0b', '#10b981', '#3b82f6'], emitFrom: '1.8s' });
});
