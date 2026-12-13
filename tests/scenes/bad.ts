import { comp, key } from 'kinesis';
// Deliberately broken scene for lint tests.
export default comp({ width: 1920, height: 1080, fps: 30, duration: '6s', background: '#777777' }, (c) => {
  const jitter = Math.random() * 10;
  c.text('THIS HEADLINE IS FAR TOO WIDE FOR THE FRAME', { size: 140, weight: 800, position: [960, 300], color: '#ffffff' });
  c.text('low contrast grey on grey', { size: 60, position: [960, 600], color: '#888888' });
  c.text('overlapping', { size: 60, position: [960, 610], color: '#000000' });
  c.text('tiny caption', { size: 18, position: [960, 1000], color: '#000' });
  c.solid({ name: 'lost', width: 100, height: 100, color: '#f00', position: [4000, 4000] });
  c.solid({ name: 'late', width: 100, height: 100, color: '#0f0', opacity: key([[0, 0], ['9s', 1, 'linear']]) });
  c.text('Quick flash of a long sentence nobody can read', { size: 50, position: [960, 800], color: '#000', in: '1s', out: '1.6s' });
});
