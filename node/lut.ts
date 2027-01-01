/**
 * Adobe/Resolve .cube 3D LUT parser. Output: { size N, data: N³ RGB triplets, red fastest }
 * with DOMAIN_MIN/MAX folded in so the shader always samples 0..1.
 */
import { KinesisError } from '../src/core/errors.ts';

export interface Lut3D { size: number; data: number[]; title?: string }

export function parseCube(text: string, name = 'lut'): Lut3D {
  let size = 0, title: string | undefined;
  let min = [0, 0, 0], max = [1, 1, 1];
  const data: number[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const [k, ...rest] = line.split(/\s+/);
    if (k === 'TITLE') { title = line.slice(5).trim().replace(/^"|"$/g, ''); continue; }
    if (k === 'LUT_3D_SIZE') { size = parseInt(rest[0], 10); continue; }
    if (k === 'LUT_1D_SIZE') throw new KinesisError('E_ASSET', `${name}: 1D LUTs are not supported`, { hint: 'Export a 3D .cube (LUT_3D_SIZE) from your grading tool.' });
    if (k === 'DOMAIN_MIN') { min = rest.map(Number); continue; }
    if (k === 'DOMAIN_MAX') { max = rest.map(Number); continue; }
    if (/^[A-Z_]+$/.test(k)) continue; // unknown keyword (LUT_3D_INPUT_RANGE etc.)
    const v = line.split(/\s+/).map(Number);
    if (v.length < 3 || v.some((x) => !Number.isFinite(x))) throw new KinesisError('E_ASSET', `${name}: bad LUT line "${line}"`);
    data.push(v[0], v[1], v[2]);
  }
  if (!size) throw new KinesisError('E_ASSET', `${name}: missing LUT_3D_SIZE`);
  if (data.length !== size ** 3 * 3) throw new KinesisError('E_ASSET', `${name}: expected ${size ** 3} entries, found ${data.length / 3}`);
  // outputs are in the same domain as inputs in practice; normalise so the shader can stay 0..1
  for (let i = 0; i < data.length; i++) { const c = i % 3; data[i] = (data[i] - min[c]) / (max[c] - min[c] || 1); }
  return { size, data, title };
}
