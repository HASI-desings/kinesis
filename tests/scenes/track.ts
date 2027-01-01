import { comp, circle, fx } from 'kinesis';

// Motion tracking: left = stabilised plate (the shot is locked), right = a label stuck to a feature.
export default comp({ width: 1280, height: 360, fps: 30, duration: '3s', background: '#000' }, (c) => {
  const t = c.track('assets/shaky.mp4', { points: [[150, 90], [500, 280]] });
  const stab = c.video('assets/shaky.mp4', { name: 'stabilised', position: [320, 180], width: 640, height: 360, fit: 'cover' });
  t.stabilize(stab, { zoom: 1.2 });
  const plate = c.video('assets/shaky.mp4', { name: 'plate', position: [960, 180], width: 640, height: 360, fit: 'cover' });
  const single = c.track('assets/shaky.mp4', { point: [320, 180] });
  c.shape({ name: 'pin', position: single.follow(plate), shapes: [circle(14, { fill: null, stroke: '#facc15', strokeWidth: 4 })] });
  // tracked roto mask: a circle drawn on frame 0 (video px) that follows the feature, revealing a graded copy
  c.video('assets/shaky.mp4', { name: 'roto', position: [960, 180], width: 640, height: 360, fit: 'cover', effects: [fx.colorGrade({ look: 'noir' }), fx.exposure({ exposure: 0.6 })], masks: [{ path: single.mask(plate, 'M260 180 A60 60 0 1 0 380 180 A60 60 0 1 0 260 180 Z'), feather: 8, inverted: true }] });
  c.text('TRACKED', { name: 'label', position: single.follow(plate, { offset: [0, -40] }), size: 30, font: 'Inter', weight: 800, color: '#facc15', tags: ['decorative'] });
});
