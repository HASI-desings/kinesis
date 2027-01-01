import { describe, it, expect } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { wordCues } from '../../src/core/edit.ts';
import { stretchKeyword, fontString } from '../../runtime/raster.ts';
import { activity } from '../../node/mix.ts';

describe('variable-width text (stretch)', () => {
  it('snaps a % width to the nearest CSS keyword canvas accepts', () => {
    expect(stretchKeyword(undefined)).toBe('');
    expect(stretchKeyword(100)).toBe('');
    expect(stretchKeyword(150)).toBe('extra-expanded');
    expect(stretchKeyword(50)).toBe('ultra-condensed');
    expect(stretchKeyword(120)).toBe('expanded');
    expect(fontString({ font: 'Anybody', weight: 900, stretch: 150 }, 80)).toBe('900 extra-expanded 80px "Anybody", "Inter", system-ui, sans-serif');
  });
});

describe('wordCues', () => {
  const words = 'Day four. Project four. And guess what?'.split(' ').map((text, i) => ({ text, start: i * 0.3, end: i * 0.3 + 0.25 }));
  it('breaks on sentence punctuation and keeps per-word timing', () => {
    const cues = wordCues(words, { maxWords: 3 });
    expect(cues.map((c) => c.text)).toEqual(['Day four.', 'Project four.', 'And guess what?']);
    expect(cues[2].words!.map((w) => +w.start.toFixed(3))).toEqual([1.2, 1.5, 1.8]);
  });
  it('breaks on pauses and respects maxWords', () => {
    const w2 = [{ text: 'a', start: 0, end: 0.2 }, { text: 'b', start: 0.25, end: 0.4 }, { text: 'c', start: 1.5, end: 1.7 }, { text: 'd', start: 1.75, end: 1.9 }, { text: 'e', start: 1.95, end: 2.1 }, { text: 'f', start: 2.15, end: 2.3 }];
    expect(wordCues(w2, { maxWords: 3 }).map((c) => c.text)).toEqual(['a b', 'c d e', 'f']);
  });
});

describe('speech-aware ducking', () => {
  it('finds the audible spans, not the whole file', () => {
    const dir = join(import.meta.dirname, '../../.kinesis-cache/test'); mkdirSync(dir, { recursive: true });
    const f = join(dir, 'gaps.wav');
    // 1 s tone, 1.5 s silence, 1 s tone
    spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'sine=f=300:d=1', '-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=mono:d=1.5', '-f', 'lavfi', '-i', 'sine=f=300:d=1', '-filter_complex', '[0][1][2]concat=n=3:v=0:a=1', f]);
    const s = activity(f, 0, 3.5);
    expect(s.length).toBe(2);
    expect(s[0][0]).toBeLessThan(0.05); expect(s[0][1]).toBeGreaterThan(0.95); expect(s[0][1]).toBeLessThan(1.3);
    expect(s[1][0]).toBeGreaterThan(2.2); expect(s[1][0]).toBeLessThan(2.55);
  });
});
