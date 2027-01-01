/**
 * Scene loading. The same TypeScript scene file is bundled twice with esbuild:
 *   - for Node (lint, graphs, asset discovery, timing) — imported directly
 *   - for the browser (rendering) — an IIFE that boots the WebGL runtime
 * 'kinesis' imports resolve to this repo, so scenes can live anywhere.
 */
import { build, type BuildFailure } from 'esbuild';
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { KinesisError } from '../src/core/errors.ts';
import type { Comp } from '../src/core/comp.ts';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const CACHE = join(ROOT, '.kinesis-cache');

/** subtitle and LUT files import as strings: import subs from './talk.srt' */
const TEXT_LOADERS = { '.srt': 'text', '.vtt': 'text', '.cube': 'text', '.txt': 'text' } as const;

const alias = {
  kinesis: join(ROOT, 'src/index.ts'),
  'kinesis/presets': join(ROOT, 'presets/index.ts'),
  'kinesis/styles': join(ROOT, 'styles/index.ts'),
};

function toKinesisError(e: unknown, file: string): never {
  const f = e as BuildFailure;
  if (f.errors?.length) {
    const er = f.errors[0];
    const site = er.location ? `${er.location.file}:${er.location.line}` : file;
    throw new KinesisError('E_BUILD', er.text, { site, hint: er.notes?.[0]?.text ?? 'Fix the TypeScript syntax error at the reported location.' });
  }
  throw e;
}

/** Import a scene module in Node and return its default Comp. */
export async function loadSceneNode(file: string): Promise<{ comp: Comp; file: string; dir: string }> {
  const abs = resolve(file);
  if (!existsSync(abs)) throw new KinesisError('E_NOFILE', `Scene file not found: ${abs}`, { hint: 'Pass the path to a .ts scene file, e.g. examples/01-logo-reveal.ts' });
  process.setSourceMapsEnabled?.(true);
  // stable output path per scene so inline source maps resolve back to the real file:line
  const dir = join(CACHE, 'node');
  mkdirSync(dir, { recursive: true });
  const out = join(dir, `${createHash('sha1').update(abs).digest('hex').slice(0, 16)}.mjs`);
  let code: string;
  try {
    const r = await build({
      entryPoints: [abs], bundle: true, platform: 'node', format: 'esm', write: false, sourcemap: 'inline', outfile: out,
      alias, logLevel: 'silent', target: 'node20', packages: 'bundle', loader: TEXT_LOADERS,
    });
    code = r.outputFiles[0].text;
  } catch (e) {
    toKinesisError(e, abs);
  }
  writeFileSync(out, code!);
  const hash = createHash('sha1').update(code!).digest('hex').slice(0, 16);
  let mod: any;
  try {
    mod = await import(pathToFileURL(out).href + `?v=${hash}`);
  } catch (e: any) {
    throw remapError(e, abs);
  }
  const comp = mod.default;
  if (!comp || !comp.__comp) throw new KinesisError('E_SCENE', `${abs} must "export default comp({...}, (c) => {...})"`, { site: `${abs}:1`, hint: "import { comp } from 'kinesis'; export default comp({ duration: '5s' }, (c) => { ... })" });
  return { comp, file: abs, dir: dirname(abs) };
}

function remapError(e: any, file: string) {
  if (e instanceof KinesisError) return e;
  const err = new KinesisError(e?.code && String(e.code).startsWith('E_') ? e.code : 'E_SCENE', String(e?.message ?? e), { site: e?.site, hint: e?.hint });
  if (!err.site && e?.stack) {
    const m = new RegExp(`(${file.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}):(\\d+)`).exec(e.stack);
    if (m) err.site = `${m[1]}:${m[2]}`;
  }
  (err as any).stack = e?.stack;
  return err;
}

/** Bundle scene + runtime for the browser. */
export async function bundleBrowser(file: string): Promise<string> {
  const abs = resolve(file);
  const entry = `import * as scene from ${JSON.stringify(abs)};\nimport { boot } from ${JSON.stringify(join(ROOT, 'runtime/index.ts'))};\ntry { boot(scene); window.__KINESIS_BOOT_ERROR__ = null; } catch (e) { window.__KINESIS_BOOT_ERROR__ = { message: String(e && e.message || e), code: e && e.code, site: e && e.site, stack: e && e.stack }; }`;
  try {
    const r = await build({
      stdin: { contents: entry, resolveDir: dirname(abs), sourcefile: 'kinesis-entry.ts', loader: 'ts' },
      bundle: true, platform: 'browser', format: 'iife', write: false, sourcemap: 'inline', alias, logLevel: 'silent', target: 'chrome120', loader: TEXT_LOADERS,
    });
    return r.outputFiles[0].text;
  } catch (e) {
    toKinesisError(e, abs);
  }
}

export function readText(p: string) {
  return readFileSync(p, 'utf8');
}
