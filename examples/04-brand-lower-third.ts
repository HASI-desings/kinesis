import { comp, fx, rect, gradient } from 'kinesis';
import { brand } from 'kinesis/styles';
import { lowerThirdBar } from 'kinesis/presets';

/**
 * Broadcast package from one brand kit: graded interview footage, a lower third in brand colours
 * and fonts, and a corner logo bug. Change the kit and everything follows.
 */
const kit = brand({
  name: 'HALO NEWS', mood: 'tech', colors: { primary: '#e11d48', secondary: '#fde68a', background: '#0b0d12' },
  fonts: { display: 'Space Grotesk', text: 'Inter' },
});

export default comp({ width: 1920, height: 1080, fps: 30, duration: '5s', background: '#000' }, (c) => {
  c.video('assets/clip.mp4', { name: 'interview', width: 1920, height: 1080, fit: 'cover', loop: true, effects: [fx.colorGrade({ look: 'film', amount: 0.8 })] });
  // scrim: broadcast lower thirds sit on a soft dark gradient so the type reads over any footage
  c.shape({ name: 'scrim', position: [960, 860], tags: ['decorative'], opacity: (x) => Math.min(1, x.time / 0.4),
    shapes: [rect({ size: [1920, 440], fill: gradient.linear([[0, 'rgba(0,0,0,0)'], [0.45, 'rgba(0,0,0,0.85)'], [1, 'rgba(0,0,0,0.92)']], [0, -220], [0, 220]) })] });
  c.at('0.4s', () => lowerThirdBar(c, { style: kit, name: 'Maya Okafor', title: 'Climate correspondent' }));
  c.svg('assets/logo.svg', { name: 'bug', position: [1800, 96], width: 96, height: 96, opacity: 0.85, tags: ['decorative'] });
});
