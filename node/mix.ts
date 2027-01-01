/**
 * Multi-track audio mix: the comp's soundtrack (c.audio) plus c.sound() tracks, with trims, gain,
 * fades, loops and voice-over ducking, rendered to one 48 kHz WAV by ffmpeg. Deterministic.
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { KinesisError } from '../src/core/errors.ts';
import type { Comp } from '../src/core/comp.ts';
import type { SoundTrack } from '../src/core/timeline.ts';
import { CACHE } from './bundle.ts';

export function probeDuration(abs: string): number {
  const r = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', abs], { encoding: 'utf8' });
  const d = parseFloat(r.stdout);
  if (!Number.isFinite(d)) throw new KinesisError('E_SOUND', `Could not read audio file ${abs}`, { hint: 'Use wav, mp3, m4a, ogg or flac.' });
  return d;
}

interface Track extends SoundTrack { abs: string; at: number; len: number }

/** Returns the mixed WAV path, or null when the comp has no sound at all. */
export function mixAudio(comp: Comp, dir: string): string | null {
  const tracks: Track[] = [];
  if (comp.audioSrc) { const abs = resolve(dir, comp.audioSrc); tracks.push({ src: comp.audioSrc, name: 'music', start: 0, gain: 1, abs, at: 0, len: probeDuration(abs) }); }
  for (const t of comp.sounds) {
    const abs = resolve(dir, t.src);
    if (!existsSync(abs)) throw new KinesisError('E_SOUND', `Missing sound file "${t.src}" (resolved to ${abs})`, { hint: 'Sound paths are relative to the scene file.' });
    const fileLen = probeDuration(abs) - (t.trimStart ?? 0);
    const compLeft = comp.duration / comp.fps - t.start / comp.fps;
    const len = Math.max(0, Math.min(t.length ?? (t.loop ? compLeft : fileLen), t.loop ? compLeft : fileLen, compLeft));
    tracks.push({ ...t, abs, at: t.start / comp.fps, len });
  }
  if (!tracks.length) return null;
  if (tracks.length === 1 && !comp.sounds.length) return tracks[0].abs; // plain soundtrack: no re-encode

  const key = createHash('sha1').update('duck-v2' + JSON.stringify(tracks.map((t) => [t.abs, statSync(t.abs).mtimeMs, t.at, t.len, t.gain, t.trimStart, t.fadeIn, t.fadeOut, t.duckUnder, t.duckTo, t.loop])) + comp.duration / comp.fps).digest('hex').slice(0, 16);
  const outDir = join(CACHE, 'mix');
  mkdirSync(outDir, { recursive: true });
  const out = join(outDir, `${key}.wav`);
  if (existsSync(out)) return out;

  const args = ['-v', 'error', '-y'];
  tracks.forEach((t) => { if (t.loop) args.push('-stream_loop', '-1'); args.push('-i', t.abs); });
  const R = 0.18; // duck ramp seconds
  const chains = tracks.map((t, i) => {
    const f: string[] = [`[${i}:a]aresample=48000`, 'aformat=channel_layouts=stereo', `atrim=start=${t.trimStart ?? 0}:duration=${t.len.toFixed(4)}`, 'asetpts=PTS-STARTPTS'];
    if (t.gain !== 1) f.push(`volume=${t.gain.toFixed(5)}`);
    if (t.fadeIn) f.push(`afade=t=in:st=0:d=${t.fadeIn}`);
    if (t.fadeOut) f.push(`afade=t=out:st=${Math.max(0, t.len - t.fadeOut).toFixed(4)}:d=${t.fadeOut}`);
    if (t.at > 0) f.push(`adelay=${Math.round(t.at * 1000)}:all=1`);
    // ducking: while any named track plays, ramp this one down to duckTo
    const under = tracks.filter((o) => o !== t && (t.duckUnder ?? []).includes(o.name));
    if (under.length) {
      // duck only where the other track actually has sound (speech, not the silence between lines) — a real sidechain
      const spans = under.flatMap((o) => activity(o.abs, o.trimStart ?? 0, o.len).map(([a, b]) => [o.at + a, o.at + b] as [number, number]));
      const env = spans.length
        ? spans.map(([a, b]) => `clip(min((t-${a.toFixed(3)}+${R})/${R}\\,(${b.toFixed(3)}+${R}-t)/${R})\\,0\\,1)`).reduce((x, y) => `max(${x}\\,${y})`)
        : '0';
      f.push(`volume='1-${(1 - (t.duckTo ?? 0.25)).toFixed(3)}*${env}':eval=frame`);
    }
    return f.join(',') + `[a${i}]`;
  });
  const mix = `${tracks.map((_, i) => `[a${i}]`).join('')}amix=inputs=${tracks.length}:normalize=0:duration=longest,apad,atrim=duration=${(comp.duration / comp.fps).toFixed(4)},alimiter=limit=0.97[out]`;
  args.push('-filter_complex', [...chains, mix].join(';'), '-map', '[out]', '-ar', '48000', '-c:a', 'pcm_s16le', out);
  const r = spawnSync('ffmpeg', args, { encoding: 'utf8' });
  if (r.status !== 0) throw new KinesisError('E_SOUND', `Audio mix failed: ${r.stderr.trim().split('\n').pop()}`);
  return out;
}

/**
 * Where a track is audible: 20 ms RMS windows over a gate (12% of the track's loud level),
 * gaps under 0.35 s bridged and 0.12 s of hold on each side, so ducking breathes with the
 * speech instead of sitting down for the whole file.
 */
export function activity(abs: string, trimStart: number, len: number): [number, number][] {
  const SR = 8000;
  const r = spawnSync('ffmpeg', ['-v', 'error', '-ss', String(trimStart), '-t', len.toFixed(4), '-i', abs, '-ac', '1', '-ar', String(SR), '-f', 'f32le', '-'], { maxBuffer: 1 << 30 });
  if (r.status !== 0 || !r.stdout?.length) return [[0, len]];
  const x = new Float32Array(r.stdout.buffer, r.stdout.byteOffset, Math.floor(r.stdout.length / 4));
  const W = SR / 50, rms: number[] = [];
  for (let i = 0; i + W <= x.length; i += W) { let e = 0; for (let j = i; j < i + W; j++) e += x[j] * x[j]; rms.push(Math.sqrt(e / W)); }
  const loud = [...rms].sort((a, b) => a - b)[Math.floor(rms.length * 0.95)] ?? 0;
  const gate = Math.max(0.004, loud * 0.12);
  const spans: [number, number][] = [];
  rms.forEach((v, k) => {
    if (v < gate) return;
    const t = k / 50;
    const last = spans[spans.length - 1];
    if (last && t - last[1] < 0.35) last[1] = t + 0.02; else spans.push([t, t + 0.02]);
  });
  return spans.map(([a, b]) => [Math.max(0, a - 0.12), Math.min(len, b + 0.12)]);
}

/**
 * Two-pass EBU R128 loudness normalisation (ffmpeg loudnorm): measure, then apply a single linear
 * gain so dynamics are untouched, with a true-peak ceiling. -14 LUFS is what social feeds play at.
 */
export function normalizeLoudness(abs: string, lufs = -14, truePeak = -1): string {
  const out = join(CACHE, 'mix', `${createHash('sha1').update(abs + statSync(abs).mtimeMs + lufs + truePeak).digest('hex').slice(0, 16)}-lufs.wav`);
  if (existsSync(out)) return out;
  const target = `I=${lufs}:TP=${truePeak}:LRA=11`;
  const m = spawnSync('ffmpeg', ['-hide_banner', '-i', abs, '-af', `loudnorm=${target}:print_format=json`, '-f', 'null', '-'], { encoding: 'utf8' });
  const j = /\{[\s\S]*\}/.exec(m.stderr ?? '');
  if (!j) throw new KinesisError('E_SOUND', 'Loudness measurement failed');
  const v = JSON.parse(j[0]);
  const r = spawnSync('ffmpeg', ['-v', 'error', '-y', '-i', abs, '-af', `loudnorm=${target}:measured_I=${v.input_i}:measured_TP=${v.input_tp}:measured_LRA=${v.input_lra}:measured_thresh=${v.input_thresh}:offset=${v.target_offset}:linear=true,aresample=48000`, '-c:a', 'pcm_s16le', out], { encoding: 'utf8' });
  if (r.status !== 0) throw new KinesisError('E_SOUND', `Loudness normalisation failed: ${r.stderr.trim().split('\n').pop()}`);
  return out;
}
