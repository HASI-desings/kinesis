import { comp, key, rect, star, fx } from 'kinesis';

// a 2s looping precomp: spinning star
const spinner = comp({ width: 400, height: 400, fps: 30, duration: '2s', background: null }, (c) => {
  c.shape({ position: c.center, rotation: key([[0, 0], ['2s', 144, 'linear']]), shapes: [star({ points: 5, outerRadius: 150, innerRadius: 60, fill: '#f472b6', roundness: 6 })] });
});

export default comp({ width: 1920, height: 1080, fps: 30, duration: '4s', background: '#0e0e12' }, (c) => {
  // parenting: a null orbits; children follow
  const rig = c.null({ name: 'rig', position: [480, 540], rotation: key([[0, 0], ['4s', 360, 'linear']]) });
  c.shape({ name: 'moon', parent: rig, position: [180, 0], shapes: [rect({ size: [80, 80], radius: 12, fill: '#60a5fa' })] });
  c.shape({ name: 'moon2', parent: rig, position: [-180, 0], scale: 0.6, shapes: [rect({ size: [80, 80], radius: 40, fill: '#34d399' })] });
  c.text('parent', { parent: rig, position: [0, 0], size: 36, color: '#aaa' });

  // precomp with time remap (plays at half speed, loops via timeRemap expression)
  c.precomp(spinner, { name: 'spinner', position: [1440, 300], scale: 0.7, timeRemap: ({ time }) => (time * 0.5) % 2 });
  // precomp with stretch
  c.precomp(spinner, { name: 'spinnerFast', position: [1440, 780], scale: 0.5, stretch: 0.5 });

  // images / svg / video
  c.image('assets/photo.png', { position: [960, 260], width: 240, opacity: 0.9 });
  c.svg('assets/logo.svg', { position: [960, 540], width: 220 });
  c.video('assets/clip.mp4', { position: [960, 860], width: 400 });

  // 3D camera dolly + layer rotations
  c.camera({ position: key([[0, [960, 540, -1700]], ['4s', [1100, 480, -1300]]]), pointOfInterest: [960, 540, 0] });
  c.solid({ name: 'card3d', color: '#d4af37', width: 300, height: 180, position: [480, 900, 200], rotationY: key([[0, -50], ['4s', 50]]), threeD: true, opacity: 0.85 });
});
