import { describe, it, expect } from 'vitest';
import { speedRamp, parseSubtitles, chunkCues, bpmGrid, everyNth } from '../../src/core/edit.ts';
import { toGain } from '../../src/core/timeline.ts';
import { parseCube } from '../../node/lut.ts';
import { comp } from '../../src/index.ts';

describe('speedRamp', () => {
  it('constant speed integrates linearly', () => {
    const r = speedRamp([[0, 2]]);
    expect(r.sourceAt(1.5)).toBeCloseTo(3, 6);
  });
  it('is continuous and monotonic through a slow-mo ramp', () => {
    const r = speedRamp([[0, 1], ['1s', 1], ['1.5s', 0.2], ['3s', 0.2], ['3.2s', 3]]);
    let prev = -1e-9;
    for (let t = 0; t <= 4; t += 1 / 120) { const s = r.sourceAt(t); expect(s).toBeGreaterThan(prev); expect(s - prev).toBeLessThan(0.03); prev = s; }
    expect(r.sourceAt(1)).toBeCloseTo(1, 5);
    // during the 0.2x hold, 1.5 s of layer time plays 0.3 s of footage
    expect(r.sourceAt(3) - r.sourceAt(1.5)).toBeCloseTo(0.3, 5);
    expect(r.durationFor(r.sourceAt(2.2))).toBeCloseTo(2.2, 3);
  });
  it('is deterministic regardless of evaluation order', () => {
    const a = speedRamp([[0, 1], ['1s', 0.3, 'expoOut'], ['2s', 2]]), b = speedRamp([[0, 1], ['1s', 0.3, 'expoOut'], ['2s', 2]]);
    const x = a.sourceAt(1.7); b.sourceAt(0.1); b.sourceAt(3);
    expect(b.sourceAt(1.7)).toBe(x);
  });
});

describe('subtitles', () => {
  it('parses SRT and VTT', () => {
    const srt = parseSubtitles('1\n00:00:01,500 --> 00:00:03,000\nHello <b>there</b>\nfriend\n\n2\n00:00:04,000 --> 00:00:05,250\nBye');
    expect(srt).toEqual([{ start: 1.5, end: 3, text: 'Hello there\nfriend' }, { start: 4, end: 5.25, text: 'Bye' }]);
    const vtt = parseSubtitles('WEBVTT\n\n00:01.000 --> 00:02.500 align:center\nHi');
    expect(vtt).toEqual([{ start: 1, end: 2.5, text: 'Hi' }]);
  });
  it('chunks long cues by words, preserving the time span', () => {
    const c = chunkCues([{ start: 0, end: 3, text: 'one two three four five six' }], 2);
    expect(c.map((x) => x.text)).toEqual(['one two', 'three four', 'five six']);
    expect(c[0].start).toBe(0);
    expect(c[2].end).toBeCloseTo(3);
  });
});

describe('beats + gain', () => {
  it('bpm grid and downbeats', () => {
    expect(bpmGrid(120, { count: 4 })).toEqual([0, 0.5, 1, 1.5]);
    expect(everyNth([0, 1, 2, 3, 4, 5, 6, 7, 8], 4)).toEqual([0, 4, 8]);
  });
  it('dB volumes', () => {
    expect(toGain('-6dB')).toBeCloseTo(0.501, 3);
    expect(toGain(0.3)).toBe(0.3);
    expect(() => toGain('loud')).toThrow();
  });
});

describe('cube LUT', () => {
  it('parses identity LUT with domain', () => {
    let s = 'TITLE "id"\nLUT_3D_SIZE 2\nDOMAIN_MIN 0 0 0\nDOMAIN_MAX 1 1 1\n';
    for (let b = 0; b < 2; b++) for (let g = 0; g < 2; g++) for (let r = 0; r < 2; r++) s += `${r} ${g} ${b}\n`;
    const l = parseCube(s);
    expect(l.size).toBe(2);
    expect(l.title).toBe('id');
    expect(l.data.slice(3, 6)).toEqual([1, 0, 0]); // red fastest
  });
  it('rejects truncated LUTs', () => {
    expect(() => parseCube('LUT_3D_SIZE 2\n0 0 0\n')).toThrow(/expected 8/);
  });
});

describe('sequence', () => {
  it('overlaps clips by transition length and reports cuts', () => {
    let res: any;
    comp({ width: 640, height: 360, fps: 30, duration: '5s' }, (c) => {
      res = c.sequence([{ image: 'a.png', duration: '2s' }, { image: 'b.png', duration: '2s', transition: 'cut' }, { image: 'c.png', duration: '1s' }], { transition: 'crossfade', transitionDuration: '0.5s' });
    });
    expect(res.clips.map((x: any) => x.start)).toEqual([0, 45, 105]);
    expect(res.duration).toBe(135);
    expect(res.cuts).toEqual([52.5, 105]);
  });
  it('rejects unknown transitions with a hint', () => {
    expect(() => comp({ duration: '1s' }, (c) => { c.sequence([{ image: 'a.png', duration: 10, transition: 'wobble' as any }, { image: 'b.png', duration: 10 }]); })).toThrow(/Unknown transition/);
  });
});

describe('transcript → captions', async () => {
  const { wordsToCues, toSrt, toVtt } = await import('../../node/transcribe.ts');
  it('groups words on punctuation and pauses, round-trips SRT/VTT', () => {
    const w = [['Hello', 0, 0.3], ['world.', 0.35, 0.7], ['This', 1.5, 1.7], ['is', 1.72, 1.8], ['fine', 1.82, 2.1]].map(([text, start, end]) => ({ text: text as string, start: start as number, end: end as number }));
    const cues = wordsToCues(w);
    expect(cues.map((c) => c.text)).toEqual(['Hello world.', 'This is fine']);
    expect(parseSubtitles(toSrt(cues))).toEqual(cues);
    expect(parseSubtitles(toVtt(cues))).toEqual(cues);
  });
});
