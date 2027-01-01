/**
 * Golden-image tests: key frames of representative scenes, rendered at quarter resolution and
 * compared with checked-in references. Catches any change to what pixels come out — shaders,
 * layout, easing, physics, 3D — not just whether the code runs.
 *
 *   npm run test:golden                          compare
 *   KINESIS_UPDATE_GOLDEN=1 npm run test:golden  re-bless after an intended visual change
 *
 * Tolerance: mean absolute difference ≤ 1.2/255 and ≤ 0.5% of pixels off by more than 24/255
 * (GPU drivers differ in the last bit of blur/noise, never by a visible amount).
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { renderStill } from '../../node/render.ts';
import { decodePNG } from '../../node/png.ts';

const ROOT = resolve(import.meta.dirname, '../..');
const REFS = join(ROOT, 'tests/golden/refs');
const TMP = join(ROOT, '.kinesis-cache/golden');
const UPDATE = !!process.env.KINESIS_UPDATE_GOLDEN;

const CASES: [name: string, scene: string, frame: number | string][] = [
  ['smoke', 'tests/scenes/smoke.ts', 30],
  ['text', 'tests/scenes/text.ts', 45],
  ['shapes', 'tests/scenes/shapes.ts', 30],
  ['effects', 'tests/scenes/effects.ts', 30],
  ['fx-gallery', 'tests/scenes/fx2.ts', 0],
  ['camera', 'tests/scenes/camera.ts', 40],
  ['scene3d', 'tests/scenes/scene3d.ts', 60],
  ['materials3d', 'tests/scenes/materials3d.ts', 0],
  ['physics', 'tests/scenes/physics.ts', 90],
  ['timeline', 'tests/scenes/timeline.ts', 80],
  ['track', 'tests/scenes/track.ts', 45],
  ['brand', 'tests/scenes/brand.ts', 60],
  ['ex-chrome-logo', 'examples/01-chrome-logo-reveal.ts', 75],
  ['ex-greenscreen', 'examples/05-greenscreen-composite.ts', 30],
  ['ex-poster', 'examples/09-poster-retouch.ts', 0],
];

function compare(a: Uint8Array, b: Uint8Array) {
  let sum = 0, bad = 0;
  for (let i = 0; i < a.length; i++) { const d = Math.abs(a[i] - b[i]); sum += d; if (d > 24) bad++; }
  return { mean: sum / a.length, badFrac: bad / a.length };
}

describe('golden frames', () => {
  mkdirSync(TMP, { recursive: true });
  mkdirSync(REFS, { recursive: true });
  for (const [name, scene, frame] of CASES) {
    it(`${name} @ ${frame}`, async () => {
      const out = join(TMP, `${name}.png`);
      await renderStill(join(ROOT, scene), frame, out, { scale: 0.25 });
      const ref = join(REFS, `${name}.png`);
      if (UPDATE || !existsSync(ref)) {
        writeFileSync(ref, readFileSync(out));
        if (!UPDATE) console.warn(`golden: created missing reference ${name}.png`);
        return;
      }
      const A = decodePNG(readFileSync(out)), B = decodePNG(readFileSync(ref));
      expect([A.w, A.h], 'size').toEqual([B.w, B.h]);
      const d = compare(A.data, B.data);
      expect(d.mean, `mean abs diff for ${name} (see ${out} vs ${ref})`).toBeLessThanOrEqual(1.2);
      expect(d.badFrac, `fraction of strongly different pixels for ${name}`).toBeLessThanOrEqual(0.005);
    }, 120_000);
  }
});
