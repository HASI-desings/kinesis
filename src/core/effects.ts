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
  // ── studio looks ──────────────────────────────────────────────────────────
  /** Multi-octave lens bloom with a soft knee (more natural than glow). mode 'screen' | 'add' */
  bloom: mk<{ threshold?: N; knee?: N; radius?: N; intensity?: N; color?: C; mode?: 'screen' | 'add' }>('bloom'),
  /** Horizontal anamorphic lens streaks from highlights. */
  anamorphicStreaks: mk<{ threshold?: N; length?: N; intensity?: N; color?: C }>('anamorphicStreaks'),
  /** Film halation: red glow bleeding off bright edges. */
  halation: mk<{ threshold?: N; radius?: N; intensity?: N; color?: C }>('halation'),
  /** Procedural lens flare: core, starburst, streak, halo, ghost chain. position in layer px (animate it!). */
  lensFlare: mk<{ position?: V; brightness?: N; color?: C; ghosts?: number; streak?: N; starburst?: N; halo?: N; chroma?: N; seed?: number }>('lensFlare'),
  /** Organic film light leaks drifting in from an edge. */
  lightLeak: mk<{ intensity?: N; colors?: string[]; speed?: N; scale?: N; seed?: number; side?: 'left' | 'right' | 'top' | 'bottom' | 'none' }>('lightLeak'),
  /** Colour grade: look presets (tealOrange, blockbuster, film, kodak, bleachBypass, noir, warm, cool, pastel, matrix, crossProcess, vintage, moody) + lift/gamma/gain, WB, split toning. */
  colorGrade: mk<{ look?: string; amount?: N; temperature?: N; tint?: N; lift?: Prop<number[]> | N; gamma?: Prop<number[]> | N; gain?: Prop<number[]> | N; contrast?: N; pivot?: N; saturation?: N; vibrance?: N; shadows?: C; highlights?: C; split?: N; balance?: N; fade?: N }>('colorGrade'),
  /** Apply a .cube 3D LUT (path relative to the scene). */
  lut: mk<{ src: string; amount?: N }>('lut'),
  // ── distortion ────────────────────────────────────────────────────────────
  /** Water ripples (continuous) or a one-shot shockwave ring (shockwave: true, start). */
  ripple: mk<{ center?: V; amplitude?: N; wavelength?: N; speed?: N; decay?: N; shockwave?: boolean; start?: number; life?: number; width?: N }>('ripple'),
  twirl: mk<{ center?: V; angle?: N; radius?: N }>('twirl'),
  /** Bulge (amount > 0) or pinch (amount < 0), -0.95..0.95. */
  bulge: mk<{ center?: V; radius?: N; amount?: N }>('bulge'),
  /** Barrel (amount < 0) or pincushion (> 0) with chromatic fringe. */
  lensDistortion: mk<{ amount?: N; zoom?: N; fringe?: N }>('lensDistortion'),
  /** Displace by an image map (path relative to the scene). channel 'luma'|'r'|'g'|'b'|'rg' */
  displacementMap: mk<{ src: string; amount?: N | Prop<Vec>; channel?: 'luma' | 'r' | 'g' | 'b' | 'rg'; tile?: boolean }>('displacementMap'),
  /** Mesh warp: grid[row][col] = [dx, dy] px offsets (animate with key()). */
  meshWarp: mk<{ grid: Prop<number[][][]> }>('meshWarp'),
  /** Puppet pins (AE Puppet tool): rigid as-possible deformation. pins: [{ from:[x,y], to: key(...) }] up to 16. */
  puppet: mk<{ pins: { from: Vec; to: Prop<Vec> }[]; stiffness?: N }>('puppet'),
  // ── keying ────────────────────────────────────────────────────────────────
  /** Green/blue screen key with spill suppression and choke. view: 'matte' to check the key. */
  chromaKey: mk<{ color?: C; tolerance?: N; softness?: N; spill?: N; choke?: N; view?: 'final' | 'matte' }>('chromaKey'),
  lumaKey: mk<{ threshold?: N; softness?: N; keyOut?: 'dark' | 'bright' }>('lumaKey'),
  /** Shrink (amount > 0) or spread (< 0) an alpha edge. */
  choke: mk<{ amount?: N }>('choke'),
  // ── layer styles (Photoshop) ─────────────────────────────────────────────
  stroke: mk<{ size?: N; color?: C; position?: 'outside' | 'inside' | 'center'; opacity?: N }>('stroke'),
  outerGlow: mk<{ size?: N; color?: C; spread?: N; opacity?: N }>('outerGlow'),
  innerGlow: mk<{ size?: N; color?: C; spread?: N; opacity?: N }>('innerGlow'),
  innerShadow: mk<{ size?: N; distance?: N; angle?: N; color?: C; opacity?: N }>('innerShadow'),
  /** Bevel & Emboss. style 'smooth' | 'emboss' | 'chisel'; angle/altitude like Photoshop. */
  bevel: mk<{ size?: N; depth?: N; angle?: N; altitude?: N; soften?: N; style?: 'smooth' | 'emboss' | 'chisel'; highlight?: C; highlightOpacity?: N; shadow?: C; shadowOpacity?: N }>('bevel'),
  gradientOverlay: mk<{ colors?: string[]; angle?: N; type?: 'linear' | 'radial'; opacity?: N }>('gradientOverlay'),
  // ── retouching ───────────────────────────────────────────────────────────
  /** Local exposure: regions [{ center, radius, amount }] — amount > 0 dodges (stops), < 0 burns. */
  dodgeBurn: mk<{ regions: { center: Vec; radius?: number; amount?: number }[] }>('dodgeBurn'),
  /** Clone stamp / healing brush: copy a patch from → to (heal matches colour). */
  clone: mk<{ from: V; to: V; radius?: N; feather?: N; heal?: boolean }>('clone'),
  /** Tilt-shift: sharp band, blurred outside. */
  tiltShift: mk<{ center?: V; angle?: N; width?: N; feather?: N; blur?: N }>('tiltShift'),
  /** Radial focus: sharp centre, blurred outside. */
  focusBlur: mk<{ center?: V; radius?: N; feather?: N; blur?: N }>('focusBlur'),
  /** Cut out subjects on plain/studio backgrounds (samples the border), or key a given colour. */
  removeBackground: mk<{ tolerance?: N; softness?: N; color?: C; refine?: boolean }>('removeBackground'),
  // ── edit styles ──────────────────────────────────────────────────────────
  /** Full-frame move/scale/rotate (edges mirror). Use on an adjustment layer for camera moves. */
  transform: mk<{ position?: V; scale?: N; rotation?: N; anchor?: V; edges?: 'mirror' | 'clamp' | 'transparent'; motionBlur?: N }>('transform'),
  /** Handheld / impact shake. hits: seconds (e.g. music.beats) that kick it. */
  cameraShake: mk<{ amount?: N; hitAmount?: number; hits?: Prop<number[]>; decay?: number; frequency?: number; rotation?: number; seed?: number; motionBlur?: number }>('cameraShake'),
  /** Zoom punch on hits (beat zooms). */
  zoomPunch: mk<{ hits: Prop<number[]>; amount?: number; decay?: number; rotation?: number; motionBlur?: number }>('zoomPunch'),
  /** Flash frames on hits. */
  flash: mk<{ hits: Prop<number[]>; color?: string; decay?: number; intensity?: number }>('flash'),
  /** RGB split, optionally kicked by hits and jittered. */
  rgbSplit: mk<{ amount?: N; angle?: N; jitter?: number; hits?: Prop<number[]>; hitAmount?: number; decay?: number }>('rgbSplit'),
  vhs: mk<{ amount?: N; noise?: N; tracking?: N; bleed?: N; scanlines?: N }>('vhs'),
  /** Datamosh-style stuck, smeared macroblocks. */
  datamosh: mk<{ amount?: N; blockSize?: N; distance?: N; fps?: number; seed?: number }>('datamosh'),
  /** Anime speed lines radiating around a centre. */
  speedLines: mk<{ center?: V; count?: number; inner?: N; thickness?: N; color?: C; opacity?: N; fps?: number; seed?: number }>('speedLines'),
  /** Comic / print halftone. mode 'mono' | 'color' (CMY screens). */
  halftone: mk<{ size?: N; angle?: N; mode?: 'mono' | 'color'; ink?: C; paper?: C }>('halftone'),
  posterize: mk<{ levels?: N }>('posterize'),
  scanlines: mk<{ count?: N; intensity?: N; roll?: number }>('scanlines'),
  kaleidoscope: mk<{ center?: V; segments?: N; angle?: N }>('kaleidoscope'),
  mirror: mk<{ axis?: 'x' | 'y' | 'both' }>('mirror'),
  // ── simulation ───────────────────────────────────────────────────────────
  /** Fire rising from the layer's shape (text, logo, a line). */
  fire: mk<{ height?: N; turbulence?: N; intensity?: N; speed?: N; scale?: N; colors?: string[]; seed?: number; keepSource?: boolean }>('fire'),
  /** Smoke rising from the layer's shape. */
  smoke: mk<{ height?: N; turbulence?: N; density?: N; speed?: N; scale?: N; color?: C; seed?: number; keepSource?: boolean }>('smoke'),
  /** Metaball liquid: nearby shapes melt together. */
  gooey: mk<{ radius?: N; threshold?: N; sharpness?: N }>('gooey'),
  /** Animated pool caustics light. */
  caustics: mk<{ scale?: N; intensity?: N; speed?: N; color?: C; onlyOnLayer?: boolean }>('caustics'),
};


export type EffectName = keyof typeof fx;
export const EFFECT_NAMES = Object.keys(fx) as EffectName[];
