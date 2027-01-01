/**
 * Vendor the fonts used by /styles into assets/fonts so renders never need the network.
 * Variable fonts are fetched as one range face (e.g. "100 900") per subset.
 *   npx tsx scripts/vendor-fonts.mts
 */
import { downloadGoogleFont } from '../node/fonts.ts';
import { join } from 'node:path';
import { rmSync } from 'node:fs';
import { FONT_FAMILIES } from '../styles/index.ts';

const RANGES = ['100..900', '200..900', '100..800', '200..1000', '300..700', '300..900', '400..900', '200..800', '100..700', '300..800', '400..700'];
const root = join(import.meta.dirname, '..', 'assets/fonts');
for (const { family, italic } of FONT_FAMILIES) {
  const dir = join(root, family.toLowerCase().replace(/\s+/g, '-'));
  let ok = false;
  const tries: string[][] = [...RANGES.map((r) => [r]), ['300', '400', '500', '600', '700'], ['400', '500', '600', '700'], ['400', '700'], ['400']];
  for (const w of tries) for (const it of italic ? [true, false] : [false]) {
    if (ok) break;
    try {
      rmSync(dir, { recursive: true, force: true });
      const faces = await downloadGoogleFont(family, w, it, dir, { strict: true });
      console.log(`✓ ${family.padEnd(22)} ${w.join(',')}${it ? ' +italic' : ''}  ${faces.length} faces`);
      ok = true;
    } catch { /* try next range */ }
  }
  if (!ok) console.log(`✗ ${family}`);
}
