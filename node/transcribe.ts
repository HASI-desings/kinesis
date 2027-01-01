/**
 * Auto captions: speech → word-timed cues → .srt / .vtt / .json.
 *
 * Engines (first one available wins, or pick with --engine):
 *   transformers  Whisper in ONNX via @huggingface/transformers (npm i @huggingface/transformers).
 *                 Runs locally on CPU; the model downloads once from huggingface.co and is cached.
 *   whisper       the openai-whisper Python CLI, if it is on PATH.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { KinesisError } from '../src/core/errors.ts';
import { parseSubtitles, chunkCues, type Cue } from '../src/core/edit.ts';
import { CACHE } from './bundle.ts';

export interface TranscribeOptions { out?: string; model?: string; language?: string; words?: number; engine?: 'transformers' | 'whisper' }

/** 16 kHz mono float32 PCM, what Whisper expects. */
function decode16k(abs: string): Float32Array {
  const r = spawnSync('ffmpeg', ['-v', 'error', '-i', abs, '-ac', '1', '-ar', '16000', '-f', 'f32le', '-'], { maxBuffer: 1 << 30 });
  if (r.status !== 0) throw new KinesisError('E_SOUND', `ffmpeg could not decode ${abs}: ${r.stderr}`);
  const b = r.stdout as Buffer;
  return new Float32Array(b.buffer, b.byteOffset, b.byteLength / 4).slice();
}

const stamp = (t: number, sep: ',' | '.') => {
  const ms = Math.round(t * 1000), h = Math.floor(ms / 3600000), m = Math.floor(ms / 60000) % 60, s = Math.floor(ms / 1000) % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}${sep}${String(ms % 1000).padStart(3, '0')}`;
};
export const toSrt = (cues: Cue[]) => cues.map((c, i) => `${i + 1}\n${stamp(c.start, ',')} --> ${stamp(c.end, ',')}\n${c.text}\n`).join('\n');
export const toVtt = (cues: Cue[]) => 'WEBVTT\n\n' + cues.map((c) => `${stamp(c.start, '.')} --> ${stamp(c.end, '.')}\n${c.text}\n`).join('\n');

/** Group word timestamps into caption cues: break on punctuation, pauses and length. */
export function wordsToCues(words: { text: string; start: number; end: number }[], maxWords = 6): Cue[] {
  const cues: Cue[] = [];
  let cur: typeof words = [];
  const flush = () => { if (cur.length) cues.push({ start: cur[0].start, end: cur[cur.length - 1].end, text: cur.map((w) => w.text.trim()).join(' ').replace(/\s+([,.!?;:])/g, '$1') }); cur = []; };
  for (const w of words) {
    if (cur.length && (w.start - cur[cur.length - 1].end > 0.45 || cur.length >= maxWords)) flush();
    cur.push(w);
    if (/[.!?]$/.test(w.text.trim())) flush();
  }
  flush();
  return cues;
}

async function viaTransformers(abs: string, o: TranscribeOptions) {
  let tf: any;
  try { tf = await import('@huggingface/transformers' as string); } catch {
    throw new KinesisError('E_TRANSCRIBE', 'Auto captions need the Whisper runtime', { hint: 'npm i @huggingface/transformers   (or install openai-whisper and pass --engine whisper)' });
  }
  tf.env.cacheDir = join(CACHE, 'models');
  const model = o.model ?? (o.language && o.language !== 'en' ? 'onnx-community/whisper-base_timestamped' : 'onnx-community/whisper-base.en_timestamped'); // _timestamped exports carry the cross-attentions word timing needs
  let asr: any;
  try { asr = await tf.pipeline('automatic-speech-recognition', model, { dtype: 'q8' }); } catch (e: any) {
    throw new KinesisError('E_TRANSCRIBE', `Could not load Whisper model "${model}": ${e?.message ?? e}`, { hint: 'The first run downloads the model from huggingface.co; check the network, or pass --model with a local path.' });
  }
  const audio = decode16k(abs);
  const r = await asr(audio, { return_timestamps: 'word', chunk_length_s: 30, stride_length_s: 5, ...(o.language && !/\.en(_timestamped)?$/.test(model) ? { language: o.language, task: 'transcribe' } : {}) });
  const words = (r.chunks ?? []).map((c: any) => ({ text: c.text, start: c.timestamp[0] ?? 0, end: c.timestamp[1] ?? c.timestamp[0] ?? 0 }));
  return { text: String(r.text ?? '').trim(), words };
}

function viaWhisperCli(abs: string, o: TranscribeOptions) {
  const dir = join(tmpdir(), `kinesis-whisper-${process.pid}`);
  mkdirSync(dir, { recursive: true });
  const r = spawnSync('whisper', [abs, '--model', o.model ?? 'base', '--output_format', 'srt', '--output_dir', dir, '--word_timestamps', 'True', ...(o.language ? ['--language', o.language] : [])], { encoding: 'utf8' });
  if (r.status !== 0) throw new KinesisError('E_TRANSCRIBE', `whisper failed: ${(r.stderr || r.error?.message || '').trim().split('\n').pop()}`, { hint: 'pip install openai-whisper, or use the default engine (npm i @huggingface/transformers)' });
  const cues = parseSubtitles(readFileSync(join(dir, basename(abs, extname(abs)) + '.srt'), 'utf8'));
  return { text: cues.map((c) => c.text).join(' '), cues };
}

export async function transcribe(file: string, o: TranscribeOptions = {}) {
  const abs = resolve(file);
  if (!existsSync(abs)) throw new KinesisError('E_NOFILE', `Audio/video file not found: ${abs}`);
  const engine = o.engine ?? (spawnSync('which', ['whisper']).status === 0 && !(await hasTransformers()) ? 'whisper' : 'transformers');
  let cues: Cue[], text: string, words: any[] | undefined;
  if (engine === 'whisper') ({ text, cues } = viaWhisperCli(abs, o));
  else { const r = await viaTransformers(abs, o); text = r.text; words = r.words; cues = wordsToCues(r.words); }
  if (o.words) cues = chunkCues(cues, o.words);
  const out = resolve(o.out ?? join(dirname(abs), basename(abs, extname(abs)) + '.srt'));
  const ext = extname(out).toLowerCase();
  writeFileSync(out, ext === '.vtt' ? toVtt(cues) : ext === '.json' ? JSON.stringify({ text, cues, words }, null, 1) : toSrt(cues));
  return { out, engine, cues: cues.length, text };
}

async function hasTransformers() { try { await import('@huggingface/transformers' as string); return true; } catch { return false; } }
