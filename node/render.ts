/**
 * Video rendering: browser pages render frames → raw RGBA over HTTP → ffmpeg stdin. No temp PNGs.
 * With --workers N, the frame range is split into N contiguous chunks; each worker encodes its own
 * segment in parallel and the segments are concatenated losslessly (stream copy).
 */
import { spawn } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, extname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { Session, ensureFfmpeg, type SessionOptions } from './session.ts';
import { encodePNG } from './png.ts';
import { mixAudio, normalizeLoudness } from './mix.ts';
import { KinesisError } from '../src/core/errors.ts';
import { toFrames } from '../src/core/time.ts';

export type Codec = 'h264' | 'prores' | 'webm' | 'gif' | 'png';

export interface RenderVideoOptions extends SessionOptions {
  out: string;
  /** draft = fast preview · high = master (near-lossless) · social = feed delivery (capped bitrate, -14 LUFS) */
  quality?: 'draft' | 'high' | 'social';
  /** normalise the mix to this integrated loudness (LUFS, EBU R128). social default -14 */
  loudness?: number;
  fps?: number;
  from?: string | number;
  to?: string | number;
  codec?: Codec;
  crf?: number;
  onProgress?: (done: number, total: number) => void;
}

export function codecFor(out: string, codec?: Codec): Codec {
  if (codec) return codec;
  const e = extname(out).toLowerCase();
  if (out.includes('%0') || out.endsWith('/') || e === '.png') return 'png';
  if (e === '.mov') return 'prores';
  if (e === '.webm') return 'webm';
  if (e === '.gif') return 'gif';
  return 'h264';
}

function encoderArgs(codec: Codec, q: 'draft' | 'high' | 'social', crf?: number): string[] {
  if (codec === 'h264' && q === 'social') return ['-c:v', 'libx264', '-preset', 'slow', '-crf', String(crf ?? 20), '-maxrate', '12M', '-bufsize', '24M', '-profile:v', 'high', '-level', '4.2', '-pix_fmt', 'yuv420p', '-movflags', '+faststart'];
  switch (codec) {
    case 'h264': return ['-c:v', 'libx264', '-preset', q === 'draft' ? 'veryfast' : 'slow', '-crf', String(crf ?? (q === 'draft' ? 23 : 14)), '-pix_fmt', 'yuv420p', '-tune', 'animation', '-movflags', '+faststart'];
    case 'prores': return ['-c:v', 'prores_ks', '-profile:v', '4', '-pix_fmt', 'yuva444p10le', '-vendor', 'apl0'];
    case 'webm': return ['-c:v', 'libvpx-vp9', '-pix_fmt', 'yuva420p', '-b:v', '0', '-crf', String(crf ?? (q === 'draft' ? 36 : 24)), '-row-mt', '1', '-deadline', q === 'draft' ? 'realtime' : 'good', '-auto-alt-ref', '0'];
    case 'gif': return ['-c:v', 'ffv1', '-pix_fmt', 'rgba'];
    case 'png': return ['-c:v', 'png', '-pix_fmt', 'rgba'];
  }
}

class Encoder {
  proc: ReturnType<typeof spawn>;
  err = '';
  done: Promise<void>;
  constructor(args: string[]) {
    this.proc = spawn('ffmpeg', args, { stdio: ['pipe', 'ignore', 'pipe'] });
    this.proc.stderr!.on('data', (d) => (this.err += d));
    this.done = new Promise((res, rej) => {
      this.proc.on('error', (e) => rej(new KinesisError('E_FFMPEG', `ffmpeg failed to start: ${e.message}`, { hint: 'brew install ffmpeg' })));
      this.proc.on('close', (code) => (code === 0 ? res() : rej(new KinesisError('E_FFMPEG', `ffmpeg exited with ${code}: ${this.err.trim().split('\n').slice(-3).join(' | ')}`))));
    });
  }
  async write(buf: Buffer) {
    if (!this.proc.stdin!.write(buf)) await new Promise((r) => this.proc.stdin!.once('drain', r));
  }
  async end() {
    this.proc.stdin!.end();
    await this.done;
  }
}

export async function renderVideo(file: string, o: RenderVideoOptions) {
  ensureFfmpeg();
  const quality = o.quality ?? 'high';
  const scale = o.scale ?? (quality === 'draft' ? 0.5 : 1);
  const workers = Math.max(1, o.workers ?? 1);
  const codec = codecFor(o.out, o.codec);
  const t0 = Date.now();
  const s = await Session.open(file, { ...o, scale, workers, transparent: o.transparent ?? (codec === 'prores' || codec === 'webm' || codec === 'png' ? undefined : false) });
  try {
    const comp = s.comp;
    const outFps = o.fps ?? (quality === 'draft' ? Math.min(30, comp.fps) : comp.fps);
    const step = comp.fps / outFps;
    const tctx = { fps: comp.fps, duration: comp.duration, marker: (n: string) => comp.markers.get(n) };
    const from = o.from != null ? toFrames(o.from, tctx) : 0;
    const to = o.to != null ? toFrames(o.to, tctx) : comp.duration;
    const frames: number[] = [];
    for (let k = 0; from + k * step < to - 1e-6; k++) frames.push(from + k * step);
    const [W, H] = s.outSize;
    const out = resolve(o.out);
    mkdirSync(codec === 'png' && !out.includes('%') ? out : dirname(out), { recursive: true });
    const rawIn = ['-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${W}x${H}`, '-r', String(outFps), '-i', '-'];
    const mixed = codec !== 'gif' && codec !== 'png' ? mixAudio(s.comp, s.dir) : null;
    const lufs = o.loudness ?? (quality === 'social' ? -14 : undefined);
    // lossy codecs (AAC/Opus) overshoot the PCM peak by ~1 dB, so leave more true-peak headroom for them
    const audio = mixed && lufs != null ? normalizeLoudness(mixed, lufs, codec === 'prores' ? -1 : -2) : mixed;
    const durSec = frames.length / outFps;
    const audioArgs = (inputIdx: number) => audio && codec !== 'gif' && codec !== 'png'
      ? ['-map', '0:v', '-map', `${inputIdx}:a`, '-c:a', codec === 'webm' ? 'libopus' : codec === 'prores' ? 'pcm_s16le' : 'aac', '-b:a', quality === 'social' ? '192k' : '256k', '-t', String(durSec)]
      : [];
    const audioIn = audio && codec !== 'gif' && codec !== 'png' ? ['-ss', String(from / comp.fps), '-i', audio] : [];

    let done = 0;
    const tick = () => o.onProgress?.(++done, frames.length);
    const chunks = splitRange(frames, workers);
    const tmp = join(tmpdir(), `kinesis-${s.token}`);
    mkdirSync(tmp, { recursive: true });
    const pngDir = codec === 'png' ? (out.includes('%') ? dirname(out) : out) : '';
    const pngPattern = codec === 'png' ? (out.includes('%') ? out : join(out, 'frame_%05d.png')) : '';

    if (workers === 1 && codec !== 'gif') {
      const args = codec === 'png'
        ? ['-y', '-v', 'error', ...rawIn, '-start_number', '0', ...encoderArgs('png', quality), pngPattern]
        : ['-y', '-v', 'error', ...rawIn, ...audioIn, ...encoderArgs(codec, quality, o.crf), ...audioArgs(1), out];
      const enc = new Encoder(args);
      for (const f of frames) {
        await enc.write(await s.capture(f));
        tick();
      }
      await enc.end();
    } else {
      const segExt = codec === 'h264' ? '.mp4' : codec === 'prores' ? '.mov' : codec === 'webm' ? '.webm' : '.mkv';
      const segs: string[] = [];
      let startIndex = 0;
      await Promise.all(chunks.map(async (chunk, wi) => {
        const myStart = startIndex;
        startIndex += chunk.length;
        if (!chunk.length) return;
        const seg = join(tmp, `seg${String(wi).padStart(3, '0')}${segExt}`);
        segs[wi] = seg;
        const args = codec === 'png'
          ? ['-y', '-v', 'error', ...rawIn, '-start_number', String(myStart), ...encoderArgs('png', quality), pngPattern]
          : ['-y', '-v', 'error', ...rawIn, ...encoderArgs(codec === 'gif' ? 'gif' : codec, quality, o.crf), seg];
        const enc = new Encoder(args);
        for (const f of chunk) {
          await enc.write(await s.capture(f, s.pages[wi]));
          tick();
        }
        await enc.end();
      }));
      if (codec !== 'png') {
        const list = join(tmp, 'list.txt');
        writeFileSync(list, segs.filter(Boolean).map((p) => `file '${p}'`).join('\n'));
        const concat = ['-y', '-v', 'error', '-f', 'concat', '-safe', '0', '-i', list];
        if (codec === 'gif') await gifFromConcat(concat, out, outFps, W);
        else {
          const enc = new Encoder([...concat, ...audioIn, '-c:v', 'copy', ...audioArgs(1), out]);
          await enc.end();
        }
      }
    }
    rmSync(tmp, { recursive: true, force: true });
    const secs = (Date.now() - t0) / 1000;
    return { out: codec === 'png' ? pngDir : out, frames: frames.length, width: W, height: H, fps: outFps, codec, seconds: +secs.toFixed(2), fpsRendered: +(frames.length / secs).toFixed(2), audio: !!audio && codec !== 'gif' && codec !== 'png', consoleErrors: s.consoleErrors.slice(0, 5) };
  } finally {
    await s.close();
  }
}

async function gifFromConcat(concat: string[], out: string, fps: number, width: number) {
  const w = Math.min(width, 960);
  const enc = new Encoder([...concat, '-vf', `fps=${Math.min(fps, 30)},scale=${w}:-1:flags=lanczos,split[a][b];[a]palettegen=stats_mode=diff:max_colors=256[p];[b][p]paletteuse=dither=sierra2_4a`, out]);
  await enc.end();
}

function splitRange<T>(arr: T[], n: number): T[][] {
  const out: T[][] = [];
  const size = Math.ceil(arr.length / n);
  for (let k = 0; k < n; k++) out.push(arr.slice(k * size, (k + 1) * size));
  return out;
}

/** Render one frame to PNG. */
export async function renderStill(file: string, frame: number | string, out: string, o: SessionOptions = {}) {
  const s = await Session.open(file, o);
  try {
    const f = typeof frame === 'number' ? frame : toFrames(frame, { fps: s.comp.fps, duration: s.comp.duration, marker: (n) => s.comp.markers.get(n) });
    const px = await s.capture(f);
    const [W, H] = s.outSize;
    mkdirSync(dirname(resolve(out)), { recursive: true });
    writeFileSync(out, encodePNG(px, W, H));
    return { out: resolve(out), frame: f, time: +(f / s.comp.fps).toFixed(3), width: W, height: H, consoleErrors: s.consoleErrors.slice(0, 5) };
  } finally {
    await s.close();
  }
}

export { existsSync };
