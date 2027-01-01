import { comp, fx } from 'kinesis';

/**
 * Photoshop-style poster: cut the subject out of its background, dodge & burn it, tilt-shift the
 * backdrop, and set a headline with layer styles (gradient overlay, bevel, stroke, glow, shadow).
 */
export default comp({ width: 1080, height: 1350, fps: 30, duration: '3s', background: '#111' }, (c) => {
  c.image('assets/night.png', { name: 'backdrop', width: 1080, height: 1350, fit: 'cover', effects: [fx.tiltShift({ center: [540, 900], width: 160, blur: 14 }), fx.colorGrade({ look: 'moody' })] });
  c.image('assets/studio.png', {
    name: 'subject', width: 1000, height: 700, fit: 'contain', position: [540, 880],
    effects: [fx.removeBackground({ tolerance: 0.12, refine: true }), fx.dodgeBurn({ regions: [{ center: [420, 300], radius: 140, amount: 0.35 }, { center: [600, 520], radius: 160, amount: -0.3 }] }), fx.dropShadow({ distance: 30, blur: 40, opacity: 0.6 })],
  });
  c.text('MIDNIGHT', {
    name: 'headline', size: 170, weight: 900, color: '#fff', stroke: '#1a0b2e', strokeWidth: 12, position: [540, 250],
    effects: [fx.gradientOverlay({ colors: ['#ffe29a', '#ff6a88'], angle: 90 }), fx.bevel({ size: 10, depth: 1.2, style: 'smooth' }), fx.outerGlow({ size: 40, color: '#ff6a88', opacity: 0.6 })],
  });
  c.text('LIVE · 12.09 · WAREHOUSE 9', { name: 'details', size: 38, weight: 700, tracking: 6, color: '#ffe29a', stroke: '#1a0b2e', strokeWidth: 6, position: [540, 380] });
});
