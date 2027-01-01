import { comp, fx, parseSubtitles } from 'kinesis';
import SRT from './assets/subs.srt';

/**
 * Vertical social clip (9:16): footage with a slow push, TikTok-style karaoke captions from an SRT
 * (generate one with `kinesis transcribe talk.mp4 --out subs.srt`), voice over music that ducks.
 */
export default comp({ width: 1080, height: 1920, fps: 30, duration: '4s', background: '#000' }, (c) => {
  c.sound('assets/voice.wav', { name: 'voice', start: '0.3s' });
  c.sound('assets/beat.wav', { name: 'music', volume: 0.6, duckUnder: ['voice'], duckTo: 0.25, fadeOut: 0.5 });
  c.video('assets/clip.mp4', { name: 'footage', width: 1080, height: 1920, fit: 'cover', loop: true,
    scale: (x) => 1.05 + x.time * 0.03, effects: [fx.colorGrade({ look: 'warm', amount: 0.7 }), fx.vignette({ amount: 0.5 })] });
  c.captions(parseSubtitles(SRT), { words: 3, highlight: '#ffe14d', size: 92, uppercase: true });
});
