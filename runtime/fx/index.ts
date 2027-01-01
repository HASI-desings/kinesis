/**
 * Effect modules beyond the core stack. Each entry is a GPU effect applied by Effects.apply() when the
 * core switch doesn't know the type. Modules are grouped by craft:
 *
 *   studio   — bloom, anamorphic streaks, halation, lens flare, light leaks, colour grade, 3D LUTs
 *   distort  — ripple, twirl, bulge, lens distortion, displacement map, mesh warp, puppet pins
 *   keying   — chroma key, luma key, spill suppression, choke
 *   layerStyles — Photoshop-style stroke, glows, inner shadow, bevel & emboss, overlays, clone/heal, dodge/burn
 *   funk     — VHS, datamosh-style block smear, speed lines, halftone, posterize, scanlines, camera shake, mirror
 *   sim      — procedural fire, smoke, gooey (metaball liquid), caustics
 */
import type { Tex } from '../gl.ts';
import type { Effects, FxCtx } from '../effects.ts';
import { studio } from './studio.ts';
import { distort } from './distort.ts';
import { keying } from './keying.ts';
import { layerStyles } from './layerStyles.ts';
import { funk } from './funk.ts';
import { sim } from './sim.ts';

export interface ExtraFx {
  apply(e: Effects, src: Tex, p: any, c: FxCtx): Tex;
  /** layer-space padding so the effect isn't clipped */
  pad?(p: any): number;
  /** output changes with time even when params are static */
  time?(p: any): boolean;
  /** draws outside the layer's pixels: render on a comp-sized buffer */
  generator?: boolean;
}

export const EXTRA: Record<string, ExtraFx> = { ...studio, ...distort, ...keying, ...layerStyles, ...funk, ...sim };

/** Layer-space point → texture uv. */
export const toUV = (p: number[], r: [number, number, number, number]) => [(p[0] - r[0]) / r[2], (p[1] - r[1]) / r[3]];
