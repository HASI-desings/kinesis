/**
 * `kinesis showcase` — render every example in examples/ (lint first, then a contact sheet and/or
 * a video). It is the quickest end-to-end check that a machine can run KINESIS.
 *
 *   kinesis showcase                     contact sheets for all examples → out/showcase/*.png
 *   kinesis showcase --video             also render MP4s (draft quality unless --quality high)
 *   kinesis showcase --only 3d           examples whose file name contains "3d"
 */
import { readdirSync, mkdirSync } from 'node:fs';
import { join, resolve, basename } from 'node:path';

export async function showcase(flags: Record<string, any> = {}) {
  const dir = resolve(flags.dir ?? 'examples');
  const outDir = resolve(flags.out ?? 'out/showcase');
  mkdirSync(outDir, { recursive: true });
  const files = readdirSync(dir).filter((f) => f.endsWith('.ts') && (!flags.only || f.includes(String(flags.only)))).sort();
  if (!files.length) throw Object.assign(new Error(`No examples found in ${dir}`), { code: 'E_USAGE', hint: 'Run from the repository root or pass --dir' });
  const { lint } = await import('./lint.ts');
  const { contactSheet } = await import('./contact.ts');
  const { renderVideo } = await import('./render.ts');
  const results: any[] = [];
  for (const f of files) {
    const file = join(dir, f), name = basename(f, '.ts');
    const t0 = Date.now();
    const l = await lint(file);
    const sheet = await contactSheet(file, { out: join(outDir, `${name}.png`), count: 12 });
    let video: any = null;
    if (flags.video) video = await renderVideo(file, { out: join(outDir, `${name}.mp4`), quality: flags.quality ?? 'draft' });
    const r = { example: name, lint: { errors: l.errors, warnings: l.warnings }, sheet: sheet.out, video: video?.out ?? null, seconds: +((Date.now() - t0) / 1000).toFixed(1) };
    results.push(r);
    process.stderr.write(`${l.errors ? '✗' : '✓'} ${name.padEnd(28)} lint ${l.errors}E/${l.warnings}W  ${r.seconds}s${video ? `  ${video.fpsRendered} fps` : ''}\n`);
  }
  const failed = results.filter((r) => r.lint.errors > 0).length;
  if (failed) process.exitCode = 1;
  return { examples: results.length, failed, out: outDir, results };
}
