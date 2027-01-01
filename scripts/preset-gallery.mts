/**
 * Render a contact sheet for presets, to review them visually.
 *   npx tsx scripts/preset-gallery.mts [nameFilter] [--format 9:16]
 * Writes out/presets/<name>.png
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { listPresets } from '../presets/index.ts';
import { contactSheet } from '../node/contact.ts';

const args = process.argv.slice(2);
const fi = args.indexOf('--format');
const format = fi >= 0 ? args[fi + 1] : undefined;
const filter = args.find((a, i) => !a.startsWith('--') && args[i - 1] !== '--format');
const dir = resolve('.kinesis-cache/gallery');
mkdirSync(dir, { recursive: true });
mkdirSync('out/presets', { recursive: true });
for (const p of listPresets()) {
  if (filter && !p.name.toLowerCase().includes(filter.toLowerCase())) continue;
  const file = join(dir, `${p.name}.ts`);
  writeFileSync(file, format ? p.example.replace(/format: '[^']+'/, `format: '${format}'`) : p.example);
  const t0 = performance.now();
  try {
    const r = await contactSheet(file, { out: `out/presets/${p.name}${format ? '-' + format.replace(':', 'x') : ''}.png`, count: 12, format, scale: 0.5 });
    console.log(`✓ ${p.name.padEnd(18)} ${((performance.now() - t0) / 1000).toFixed(1)}s  ${(r as any).out ?? ''}`);
  } catch (e: any) {
    console.log(`✗ ${p.name.padEnd(18)} ${e.code ?? ''} ${e.message}\n    ${e.site ?? ''}`);
  }
}
