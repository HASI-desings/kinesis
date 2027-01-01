import { comp, fx, speedRamp, parseSubtitles } from 'kinesis';

const SRT = `1
00:00:00,300 --> 00:00:01,800
every frame is a function

2
00:00:02,000 --> 00:00:03,600
cut on the beat, ramp the speed`;

// Editing timeline: clip sequence with transitions, speed ramp, beat shake, captions, sound mix + ducking.
export default comp({ width: 1280, height: 720, fps: 30, duration: '5.1s', background: '#000' }, (c) => {
  const music = c.audio('assets/beat.wav');
  c.sound('assets/voice.wav', { start: '2s', name: 'voice', volume: '-3dB' });
  c.sound('assets/beat.wav', { name: 'bed', volume: 0.5, duckUnder: ['voice'], duckTo: 0.2, fadeOut: 0.5 });
  c.sequence([
    { video: 'assets/clip.mp4', duration: '1.5s', timeRemap: speedRamp([[0, 1], ['0.5s', 1], ['0.8s', 0.2], ['1.5s', 2]]) },
    { image: 'assets/photo.png', duration: '1.2s', kenBurns: 1.15, transition: 'zoom' },
    { image: 'assets/night.png', duration: '1.2s', transition: 'glitch', effects: [fx.colorGrade({ look: 'tealOrange' })] },
    { render: (c) => c.text('KINESIS', { size: 150, font: 'Inter', weight: 900, color: '#fff', position: c.center }), duration: '1.6s', transition: 'flash' },
    { image: 'assets/photo.png', duration: '1.2s' },
  ], { transition: 'whip', transitionDuration: '0.4s' });
  c.adjustment({ effects: [fx.cameraShake({ amount: 0, hitAmount: 14, hits: () => music.beatTimes, decay: 0.15 }), fx.vignette({ amount: 0.6 })] });
  c.captions(parseSubtitles(SRT), { words: 3, highlight: '#facc15', size: 54 });
});
