import { comp, key, rect, ellipse, fx } from 'kinesis';

export default comp({ width: 1920, height: 1080, fps: 30, duration: '3s', background: '#0b0b0f' }, (c) => {
  c.solid({ color: '#1a1a22', width: 1600, height: 800, opacity: 0.6 });
  c.shape({
    position: c.center,
    rotation: key([[0, 0], ['3s', 180, 'linear']]),
    shapes: [rect({ size: [420, 420], radius: 48, fill: '#d4af37' })],
    effects: [fx.glow({ radius: 40, threshold: 0.5 })],
  });
  c.shape({ position: [400, 300], shapes: [ellipse({ size: [200, 200], fill: null, stroke: '#7dd3fc', strokeWidth: 10, trim: { end: key([[0, 0], ['2s', 1, 'expoOut']]) } })] });
  c.text('KINESIS', { font: 'Inter', weight: 800, size: 140, position: [960, 880], color: '#ffffff', tracking: 18,
    opacity: key([[0, 0], ['1s', 1]]), scale: key([[0, 0.8], ['1s', 1, 'expoOut']]) });
});
