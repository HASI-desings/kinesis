import { comp, key, reveal, exit, typewriter, decode, ellipsePath, toSvgPath } from 'kinesis';

export default comp({ width: 1920, height: 1080, fps: 30, duration: '3s', background: '#0c0c10' }, (c) => {
  c.font('Playfair Display', { weights: [400, 700], italic: true });
  // per-char rise + blur + scale
  c.text('Per character reveal', { font: 'Playfair Display', weight: 700, size: 84, position: [960, 130], color: '#f5e6c8',
    animators: [reveal({ from: { opacity: 0, y: 60, blur: 12, scale: 0.6 }, each: '30ms', duration: '0.8s', ease: 'expoOut' })] });
  // per word from the center
  c.text('words arrive from the middle out', { font: 'Inter', weight: 600, size: 56, position: [960, 270], color: '#a5b4fc',
    animators: [reveal({ by: 'word', order: 'center', from: { opacity: 0, y: 30, rotation: -8 }, each: '90ms' })] });
  // AE range selector with animated offset (wave of color + lift)
  c.text('RANGE SELECTOR WAVE', { font: 'Inter', weight: 800, size: 70, tracking: 6, position: [960, 400], color: '#e5e7eb',
    animators: [{ by: 'char', range: { start: 0, end: 0.25, shape: 'smooth', offset: key([[0, -0.3], ['3s', 1.1, 'linear']]) }, props: { y: -36, color: '#f59e0b', scale: 1.25 } }] });
  // typewriter + decode
  c.text('> typewriter effect_', { font: 'JetBrains Mono', size: 44, position: [600, 530], color: '#4ade80', align: 'left', animators: [typewriter({ cps: 14 })] });
  c.text('DECODING SIGNAL', { font: 'JetBrains Mono', weight: 700, size: 52, position: [1400, 530], color: '#f472b6', animators: [decode({ each: '70ms' })] });
  // multi-line wrap by line + exit
  c.text('Lines stagger in one after another, wrapped to a box and centred.', { font: 'Inter', size: 40, box: 760, lineHeight: 1.3, position: [560, 760], color: '#d4d4d8',
    animators: [reveal({ by: 'line', each: '150ms', from: { opacity: 0, x: -40 } }), exit({ by: 'char', start: '2.2s', each: '8ms', to: { opacity: 0, y: -20 } })] });
  // text on a path
  c.text('TEXT ON A CIRCULAR PATH • ', { font: 'Inter', weight: 700, size: 30, tracking: 4, position: [1420, 800], color: '#fbbf24',
    path: toSvgPath(ellipsePath(300, 300)), pathOffset: key([[0, 0], ['3s', 0.5, 'linear']]) });
  // auto-fit
  c.text('Auto-fit shrinks long headlines into a box', { font: 'Playfair Display', italic: true, size: 120, fit: [700, 80], position: [560, 960], color: '#fda4af' });
});
