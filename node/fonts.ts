/**
 * Font resolution: vendored (assets/fonts) → user cache → Google Fonts download → explicit file.
 * Every face is registered in the page with the FontFace API and awaited BEFORE frame 0,
 * so there is never a font flash and renders are reproducible offline once cached.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve, extname } from 'node:path';
import { ROOT } from './bundle.ts';
import { KinesisError } from '../src/core/errors.ts';

export interface FontFaceFile { family: string; weight: string; style: string; file: string; unicodeRange?: string; /** CSS font-stretch range of a variable width axis, e.g. '50% 150%' */ stretch?: string }

const VENDORED = join(ROOT, 'assets/fonts');
const USER_CACHE = join(process.env.KINESIS_FONT_CACHE ?? join(homedir(), '.cache/kinesis/fonts'));

const slug = (f: string) => f.toLowerCase().replace(/[^a-z0-9]+/g, '-');

const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';

/** Families that exist on most systems and need no download. */
const SYSTEM = new Set(['system-ui', 'sans-serif', 'serif', 'monospace', 'Arial', 'Helvetica', 'Times New Roman', 'Courier New', 'Georgia', 'Menlo', 'SF Pro Display', 'Helvetica Neue']);

function readManifest(dir: string): FontFaceFile[] | null {
  const m = join(dir, 'faces.json');
  if (!existsSync(m)) return null;
  const faces: FontFaceFile[] = JSON.parse(readFileSync(m, 'utf8'));
  return faces.map((f) => ({ ...f, file: join(dir, f.file) }));
}

/** Download a family's faces (latin + latin-ext subsets) from Google Fonts into `dir`. */
/** Google Fonts rejects an axis range wider than the family's; try the common wdth ranges widest first. */
const WDTH_RANGES = ['25..200', '50..200', '50..150', '62.5..150', '75..150', '75..125', '100..150', '100..200', '75..100', '50..100'];

export async function downloadGoogleFont(family: string, weights: string[], italic: boolean, dir: string, opts: { strict?: boolean; stretch?: boolean } = {}): Promise<FontFaceFile[]> {
  const fam = encodeURIComponent(family).replace(/%20/g, '+');
  let css: string | undefined;
  if (opts.stretch) {
    // variable width + weight: one file covers every width/weight the scene asks for
    for (const w of WDTH_RANGES) {
      const r = await fetch(`https://fonts.googleapis.com/css2?family=${fam}:${italic ? 'ital,' : ''}wdth,wght@${italic ? '0,' : ''}${w},100..900${italic ? `;1,${w},100..900` : ''}&display=block`, { headers: { 'user-agent': UA } }).catch(() => null);
      if (r?.ok) { css = await r.text(); dir = dir + '-wdth'; break; }
    }
    if (!css) console.warn(`kinesis: "${family}" has no width axis on Google Fonts; stretch will be ignored`);
  }
  const axis = italic ? `ital,wght@${weights.flatMap((w) => [`0,${w}`, `1,${w}`]).join(';')}` : `wght@${weights.join(';')}`;
  const url = `https://fonts.googleapis.com/css2?family=${fam}:${axis}&display=block`;
  if (!css) try {
    const r = await fetch(url, { headers: { 'user-agent': UA } });
    if (!r.ok && opts.strict) throw new Error(`HTTP ${r.status}`);
    if (!r.ok) {
      // some families have a fixed weight set; retry without axis
      const r2 = await fetch(`https://fonts.googleapis.com/css2?family=${encodeURIComponent(family).replace(/%20/g, '+')}&display=block`, { headers: { 'user-agent': UA } });
      if (!r2.ok) throw new Error(`HTTP ${r.status}`);
      css = await r2.text();
    } else css = await r.text();
  } catch (e: any) {
    throw new KinesisError('E_FONT', `Could not load Google Font "${family}": ${e.message}`, { hint: `Check the family name at fonts.google.com, or ship the file: c.font('${family}', { src: './fonts/${slug(family)}.woff2' })` });
  }
  mkdirSync(dir, { recursive: true });
  const faces: FontFaceFile[] = [];
  const blocks = css.split('@font-face').slice(1);
  let prevComment = '';
  const comments = [...css.matchAll(/\/\*\s*([\w-]+)\s*\*\/\s*@font-face/g)].map((m) => m[1]);
  let i = 0;
  for (const b of blocks) {
    const subset = comments[i++] ?? prevComment;
    prevComment = subset;
    if (subset && subset !== 'latin' && subset !== 'latin-ext') continue;
    const weight = /font-weight:\s*([\d ]+);/.exec(b)?.[1]?.trim() ?? '400';
    const stretch = /font-stretch:\s*([\d.% ]+);/.exec(b)?.[1]?.trim();
    const style = /font-style:\s*(\w+);/.exec(b)?.[1] ?? 'normal';
    const src = /url\((https:[^)]+)\)/.exec(b)?.[1];
    const range = /unicode-range:\s*([^;]+);/.exec(b)?.[1];
    if (!src) continue;
    const name = `${slug(family)}-${weight.replace(' ', '_')}${stretch ? '-w' + stretch.replace(/[% ]+/g, '_') : ''}-${style}-${subset || 'all'}${extname(new URL(src).pathname) || '.woff2'}`;
    const out = join(dir, name);
    if (!existsSync(out)) {
      const r = await fetch(src);
      if (!r.ok) throw new KinesisError('E_FONT', `Font download failed for ${family}: HTTP ${r.status}`);
      writeFileSync(out, Buffer.from(await r.arrayBuffer()));
    }
    faces.push({ family, weight, style, file: name, unicodeRange: range, ...(stretch && stretch.includes(' ') ? { stretch } : {}) });
  }
  if (!faces.length) throw new KinesisError('E_FONT', `Google Fonts returned no faces for "${family}"`);
  writeFileSync(join(dir, 'faces.json'), JSON.stringify(faces, null, 1));
  return faces.map((f) => ({ ...f, file: join(dir, f.file) }));
}

const memo = new Map<string, Promise<FontFaceFile[]>>();

/**
 * Resolve a family to local font files. `weights` are the weights the scene uses (only matters for
 * downloads; vendored/variable fonts cover their range).
 */
export function resolveFont(family: string, weights: string[] = ['400', '700'], italic = false, src?: string, baseDir = process.cwd(), stretch = false): Promise<FontFaceFile[]> {
  const key = `${family}|${weights.join(',')}|${italic}|${src ?? ''}|${stretch}`;
  let p = memo.get(key);
  if (p) return p;
  p = (async () => {
    if (src) {
      const abs = resolve(baseDir, src);
      if (!existsSync(abs)) throw new KinesisError('E_FONT', `Font file not found: ${abs}`, { hint: 'Paths are relative to the scene file.' });
      return [{ family, weight: '100 900', style: italic ? 'italic' : 'normal', file: abs, ...(stretch ? { stretch: '25% 200%' } : {}) }];
    }
    if (SYSTEM.has(family)) return [];
    if (stretch) {
      const dir = join(USER_CACHE, slug(family));
      const m = readManifest(dir + '-wdth');
      if (m) return m;
      return downloadGoogleFont(family, weights, italic, dir, { stretch: true });
    }
    for (const dir of [join(VENDORED, slug(family)), join(USER_CACHE, slug(family))]) {
      const m = readManifest(dir);
      if (m && coversWeights(m, weights, italic)) return m;
    }
    // download (union with previously cached weights)
    const dir = join(USER_CACHE, slug(family));
    const prev = readManifest(dir) ?? [];
    const all = [...new Set([...weights, ...prev.map((f) => f.weight.split(' ')[0])])].sort();
    return downloadGoogleFont(family, all, italic || prev.some((f) => f.style === 'italic'), dir);
  })();
  memo.set(key, p);
  return p;
}

function coversWeights(faces: FontFaceFile[], weights: string[], italic: boolean): boolean {
  return weights.every((w) => faces.some((f) => {
    if (italic && f.style !== 'italic') return false;
    const [a, b] = f.weight.split(' ').map(Number);
    const n = Number(w);
    return b ? n >= a && n <= b : n === a;
  }));
}
