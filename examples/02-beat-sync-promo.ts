import { comp, fx } from 'kinesis';

/**
 * Beat-synced promo ("funk edit"): cuts land on the music, every kick punches the zoom,
 * flashes and splits RGB; words slam in on the beat. Replace beat.wav and the images with yours.
 */
export default comp({ width: 1920, height: 1080, fps: 30, duration: '6s', background: '#000' }, (c) => {
  const music = c.audio('assets/beat.wav');
  c.sound('assets/beat.wav', { name: 'music', fadeOut: 0.6 });
  c.sequence([
    { image: 'assets/photo.png', duration: '1.75s', kenBurns: 1.2 },
    { image: 'assets/night.png', duration: '1.75s', transition: 'whip' },
    { image: 'assets/studio.png', duration: '1.75s', transition: 'glitch', effects: [fx.colorGrade({ look: 'tealOrange' })] },
    { image: 'assets/photo.png', duration: '1.75s', transition: 'zoom', effects: [fx.halftone({ size: 10, mode: 'color' })] },
  ], { transitionDuration: '0.3s' });
  const words = ['DROP', 'THE', 'NEW', 'SEASON'];
  words.forEach((w, i) => {
    c.at(`${i * 1.5 + 0.2}s`, () => c.text(w, { size: 220, weight: 900, color: '#fff', stroke: '#000', strokeWidth: 16, position: c.center, out: '1.2s', effects: [fx.dropShadow({ distance: 0, blur: 30, opacity: 0.7 })] }));
  });
  c.adjustment({
    name: 'beat-fx',
    effects: [
      fx.zoomPunch({ hits: () => music.beatTimes, amount: 0.08, decay: 0.18, motionBlur: 0.6 }),
      fx.rgbSplit({ amount: 0, hits: () => music.beatTimes, hitAmount: 14, decay: 0.15 }),
      fx.flash({ hits: () => music.beatTimes.filter((_, i) => i % 4 === 0), decay: 0.12, intensity: 0.6 }),
      fx.vignette({ amount: 0.6 }),
    ],
  });
});
