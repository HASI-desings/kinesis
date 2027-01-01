import { comp, circle, rect } from 'kinesis';

/**
 * Tracked callout on handheld footage: stabilise the shot a little, then pin a ring, a leader line
 * and a label to a feature so they ride with the camera shake.
 */
export default comp({ width: 1280, height: 720, fps: 30, duration: '3s', background: '#000' }, (c) => {
  const plate = c.video('assets/shaky.mp4', { name: 'plate', width: 1280, height: 720, fit: 'cover' });
  const t = c.track('assets/shaky.mp4', { point: [320, 180] });
  c.shape({ name: 'ring', position: t.follow(plate), shapes: [circle(26, { fill: null, stroke: '#fff', strokeWidth: 4 })] });
  c.shape({ name: 'leader', position: t.follow(plate, { offset: [26, -26] }), shapes: [rect({ size: [150, 3], fill: '#fff', position: [75, 0] })], rotation: -20 });
  c.text('Control panel', { name: 'label', position: t.follow(plate, { offset: [240, -80] }), size: 34, weight: 700, color: '#fff', shadow: { color: '#000a', blur: 12 } });
});
