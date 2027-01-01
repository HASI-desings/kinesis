/** Lint every preset example in a format. npx tsx scripts/preset-lint.mts [--format 9:16] */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { listPresets } from '../presets/index.ts';
import { lint } from '../node/lint.ts';
const fi = process.argv.indexOf('--format');
const format = fi >= 0 ? process.argv[fi + 1] : undefined;
const dir = resolve('.kinesis-cache/preset-lint', (format ?? 'default').replace(':', 'x'));
mkdirSync(dir, { recursive: true });
let bad = 0;
for (const p of listPresets()) {
  const file = join(dir, `${p.name}.ts`);
  writeFileSync(file, format ? p.example.replace(/format: '[^']+'/, `format: '${format}'`) : p.example);
  const r: any = await lint(file, {});
  const issues = (r.issues ?? r).filter((i: any) => i.severity !== 'hint');
  if (issues.length) bad++;
  console.log(`${issues.length ? '✗' : '✓'} ${p.name.padEnd(16)} ${issues.map((i: any) => `${i.severity[0].toUpperCase()}:${i.code}(${(i.message ?? '').slice(0, 60)})`).join('  ')}`);
}
console.log(`${bad} presets with findings`);
