/**
 * Effect specs. Effects are applied in order, in layer space, on the GPU (WebGL2 shaders),
 * like AE's effect stack. Every param is animatable (static, key(), or expression).
 *
 *   effects: [fx.glow({ radius: 40, intensity: 1.2 }), fx.blur({ radius: key([[0, 30], ['0.5s', 0]]) })]
 *
 * On an adjustment layer the stack is applied to everything below it.
 */
import type { Prop } from './property.ts';
import type { Vec } from './comp.ts';

export interface EffectSpec { type: string; params: Record<string, any> }

const mk = <P extends Record<string, any>>(type: string) => (params: P = {} as P): EffectSpec => ({ type, params });

type N = Prop<number>;
type C = Prop<string>;
type V = Prop<Vec>;

export const fx = {
  /** Gaussian blur, radius in px. dimensions: 'both' | 'horizontal' | 'vertical' */
  blur: mk<{ radius?: N; dimensions?: 'both' | 'horizontal' | 'vertical' }>('blur'),
  /** Motion-streak blur along an angle (deg). */
  directionalBlur: mk<{ angle?: N; length?: N }>('directionalBlur'),
  /** Zoom or spin blur around a center (layer space px). amount 0..1 */
  radialBlur: mk<{ center?: V; amount?: N; type?: 'zoom' | 'spin' }>('radialBlur'),
  /** Bloom: bright areas bleed light. */
  glow: mk<{ threshold?: N; radius?: N; intensity?: N; color?: C }>('glow'),
  dropShadow: mk<{ color?: C; opacity?: N; angle?: N; distance?: N; blur?: N }>('dropShadow'),
  /** Input/output levels + gamma, values 0..1 */
  levels: mk<{ inBlack?: N; inWhite?: N; gamma?: N; outBlack?: N; outWhite?: N }>('levels'),
  /** Tone curve through control points [[in,out],...] (0..1), smooth monotone spline. */
  curves: mk<{ points?: Prop<[number, number][]>; red?: Prop<[number, number][]>; green?: Prop<[number, number][]>; blue?: Prop<[number, number][]> }>('curves'),
  /** hue in degrees, saturation/lightness -1..1 */
  hueSat: mk<{ hue?: N; saturation?: N; lightness?: N; colorize?: boolean; colorizeHue?: N }>('hueSat'),
  /** Map black→color A, white→color B */
  tint: mk<{ black?: C; white?: C; amount?: N }>('tint'),
  brightnessContrast: mk<{ brightness?: N; contrast?: N }>('brightnessContrast'),
  exposure: mk<{ exposure?: N; gamma?: N }>('exposure'),
  /** Generator: gradient in layer space. blend 0..1 with the original */
  gradientRamp: mk<{ from?: V; to?: V; startColor?: C; endColor?: C; type?: 'linear' | 'radial'; blend?: N; mode?: string }>('gradientRamp'),
  /** Generator: AE-like fractal noise. evolution animates (degrees-ish, any number). */
  fractalNoise: mk<{ scale?: N; contrast?: N; brightness?: N; evolution?: N; octaves?: number; seed?: number; opacity?: N; mode?: string; colorA?: C; colorB?: C; offset?: V }>('fractalNoise'),
  /** Warps pixels with animated noise. */
  turbulentDisplace: mk<{ amount?: N; size?: N; evolution?: N; seed?: number }>('turbulentDisplace'),
  chromaticAberration: mk<{ amount?: N; angle?: N; radial?: boolean }>('chromaticAberration'),
  /** Film grain, re-seeded every frame (deterministically). */
  filmGrain: mk<{ amount?: N; size?: N; seed?: number; fps?: number }>('filmGrain'),
  vignette: mk<{ amount?: N; softness?: N; roundness?: N; color?: C }>('vignette'),
  /** CC Light Rays style volumetric streaks from a center point. */
  lightRays: mk<{ center?: V; length?: N; intensity?: N; threshold?: N; color?: C }>('lightRays'),
  /** Replace color keeping alpha (AE Fill). */
  fill: mk<{ color?: C; opacity?: N }>('fill'),
  invert: mk<{ amount?: N }>('invert'),
  /** RGB-split block glitch. amount 0..1 */
  glitch: mk<{ amount?: N; seed?: number; blocks?: N; fps?: number }>('glitch'),
  pixelate: mk<{ size?: N }>('pixelate'),
  /** Wave warp (AE Wave Warp) */
  waveWarp: mk<{ amplitude?: N; wavelength?: N; speed?: N; angle?: N; phase?: N }>('waveWarp'),
  /** Sharpen 0..2 */
  sharpen: mk<{ amount?: N }>('sharpen'),
  /** Linear wipe transition: completion 0..1 */
  linearWipe: mk<{ completion?: N; angle?: N; feather?: N }>('linearWipe'),
  /** Radial (clock) wipe transition: completion 0..1 */
  radialWipe: mk<{ completion?: N; startAngle?: N; center?: V; feather?: N }>('radialWipe'),
};

export type EffectName = keyof typeof fx;
export const EFFECT_NAMES = Object.keys(fx) as EffectName[];
