/**
 * Real 3D: a scene3d layer renders lit, shaded meshes (extruded text and logos, primitives) with
 * PBR materials, a studio environment, shadows and depth of field — AE's Cinema 4D / Element-style
 * workflow as code. The rendered result is an ordinary layer: masks, effects, blend modes, mattes,
 * parenting and motion blur all apply.
 *
 *   c.scene3d({
 *     objects: [
 *       { geometry: mesh.text('KINESIS', { size: 220, depth: 60, bevel: 8 }), material: 'chrome',
 *         rotation: key([[0, [0, -40, 0]], ['2s', [0, 0, 0], 'easeOutCubic']]) },
 *     ],
 *     environment: 'studio', shadows: true, floor: { y: 180 },
 *   });
 *
 * Coordinates match AE: x right, y DOWN, z away from the viewer, origin at the layer centre, units
 * in px. Rotations are [x, y, z] degrees (applied X, then Y, then Z). The default camera sits on
 * -z at the distance where z = 0 renders 1:1.
 *
 * Everything here is plain data: geometry is built (and cached) in the renderer, so a frame stays a
 * pure function of its number.
 */
import type { Prop } from './property.ts';

type Vec = number[];

// ------------------------------------------------------------------ geometry
export interface ExtrudeOptions {
  /** extrusion depth in px (default 0.25 × size) */
  depth?: number;
  /** rounded bevel radius in px (default 0.03 × size, 0 = hard edge) */
  bevel?: number;
  /** segments in the bevel arc (default 4) */
  bevelSegments?: number;
  /** curve fidelity: max deviation of the traced outline in px at this size (default 0.35) */
  tolerance?: number;
}
export interface TextGeometry extends ExtrudeOptions { kind: 'text'; text: string; font?: string; weight?: number | string; italic?: boolean; size?: number; tracking?: number }
export interface PathGeometry extends ExtrudeOptions { kind: 'path'; d: string; /** fit the outline into this size (px, longest side) */ size?: number; /** outline is centred on its bounds (default true) */ center?: boolean; /** SVG fill rule for overlapping subpaths (default 'nonzero', like SVG) */ fillRule?: 'nonzero' | 'evenodd' }
export interface BoxGeometry { kind: 'box'; size: number[]; /** rounded edges radius */ radius?: number }
export interface SphereGeometry { kind: 'sphere'; radius: number; segments?: number }
export interface TorusGeometry { kind: 'torus'; radius: number; tube: number; segments?: number }
export interface CylinderGeometry { kind: 'cylinder'; radius: number; height: number; /** top radius (cones: 0) */ radiusTop?: number; segments?: number }
export interface PlaneGeometry { kind: 'plane'; size: number[] }
export type Geometry = TextGeometry | PathGeometry | BoxGeometry | SphereGeometry | TorusGeometry | CylinderGeometry | PlaneGeometry;

export const mesh = {
  /** Extruded, bevelled 3D text in any loaded font. */
  text: (text: string, o: Omit<TextGeometry, 'kind' | 'text'> = {}): TextGeometry => ({ kind: 'text', text, ...o }),
  /** Extrude an SVG path (a logo mark, an icon). Holes (counter-wound or nested subpaths) are kept. */
  path: (d: string, o: Omit<PathGeometry, 'kind' | 'd'> = {}): PathGeometry => ({ kind: 'path', d, ...o }),
  box: (size: number[] | number, o: { radius?: number } = {}): BoxGeometry => ({ kind: 'box', size: typeof size === 'number' ? [size, size, size] : size, ...o }),
  sphere: (radius: number, o: { segments?: number } = {}): SphereGeometry => ({ kind: 'sphere', radius, ...o }),
  torus: (radius: number, tube: number, o: { segments?: number } = {}): TorusGeometry => ({ kind: 'torus', radius, tube, ...o }),
  cylinder: (radius: number, height: number, o: { radiusTop?: number; segments?: number } = {}): CylinderGeometry => ({ kind: 'cylinder', radius, height, ...o }),
  cone: (radius: number, height: number, o: { segments?: number } = {}): CylinderGeometry => ({ kind: 'cylinder', radius, height, radiusTop: 0, ...o }),
  plane: (size: number[] | number): PlaneGeometry => ({ kind: 'plane', size: typeof size === 'number' ? [size, size] : size }),
};

// ------------------------------------------------------------------ materials
export interface Material {
  /** start from a preset and override (e.g. { preset: 'gold', roughness: 0.4 }) */
  preset?: string;
  color?: string;
  /** 0 dielectric … 1 metal */
  metalness?: number;
  /** 0 mirror … 1 chalk */
  roughness?: number;
  /** glossy lacquer layer over the base (car paint) 0..1 */
  clearcoat?: number;
  /** self-illumination colour (neon, screens); drives bloom nicely */
  emissive?: string;
  emissiveIntensity?: number;
  opacity?: number;
  /** glass-like transmission 0..1 (fake refraction of the environment) */
  transmission?: number;
  ior?: number;
  /** a second colour for the extrusion sides (classic two-tone 3D type) */
  sideColor?: string;
  /** flat toon shading with this many bands (0 = off) */
  toon?: number;
}

export const MATERIALS: Record<string, Material> = {
  chrome: { color: '#ffffff', metalness: 1, roughness: 0.06 },
  gold: { color: '#ffbf4d', metalness: 1, roughness: 0.18 },
  roseGold: { color: '#f4b6a0', metalness: 1, roughness: 0.2 },
  silver: { color: '#e6e8ec', metalness: 1, roughness: 0.22 },
  brushedMetal: { color: '#c9ccd2', metalness: 1, roughness: 0.42 },
  copper: { color: '#f0a070', metalness: 1, roughness: 0.25 },
  plastic: { color: '#ff3b5c', metalness: 0, roughness: 0.32 },
  glossy: { color: '#2b6cff', metalness: 0, roughness: 0.12, clearcoat: 1 },
  carPaint: { color: '#c8102e', metalness: 0.4, roughness: 0.35, clearcoat: 1 },
  matte: { color: '#e8e8e8', metalness: 0, roughness: 0.9 },
  clay: { color: '#f2efe9', metalness: 0, roughness: 0.75 },
  rubber: { color: '#1b1c20', metalness: 0, roughness: 0.6 },
  glass: { color: '#dfe9ff', metalness: 0, roughness: 0.03, transmission: 0.92, ior: 1.45, opacity: 1 },
  frosted: { color: '#eef3ff', metalness: 0, roughness: 0.35, transmission: 0.85, ior: 1.3 },
  neon: { color: '#111111', metalness: 0, roughness: 0.4, emissive: '#ff2fd6', emissiveIntensity: 3 },
  toon: { color: '#ffd23f', metalness: 0, roughness: 0.6, toon: 3 },
};

// ------------------------------------------------------------------ scene
export interface Object3D {
  name?: string;
  geometry: Geometry;
  material?: keyof typeof MATERIALS | Material | string;
  position?: Prop<Vec>;
  /** [x, y, z] degrees */
  rotation?: Prop<Vec>;
  scale?: Prop<number | Vec>;
  visible?: Prop<boolean>;
  /** casts a shadow (default true) */
  castShadow?: boolean;
}

export interface Light3D {
  type: 'directional' | 'point' | 'ambient';
  /** directional: the direction light travels (e.g. [-1, 1, 1] = from top-right-front) */
  direction?: Prop<Vec>;
  position?: Prop<Vec>;
  color?: Prop<string>;
  intensity?: Prop<number>;
  /** only the first shadow-casting directional light makes shadows */
  castShadow?: boolean;
}

export interface Camera3D {
  /** vertical field of view in degrees (default 30) */
  fov?: Prop<number>;
  position?: Prop<Vec>;
  target?: Prop<Vec>;
  /** orbit around the target: [yaw, pitch] degrees (applied to the default position) */
  orbit?: Prop<Vec>;
  /** dolly: multiply the camera distance */
  distance?: Prop<number>;
}

export interface Scene3DOptions {
  name?: string;
  width?: number;
  height?: number;
  objects: Object3D[];
  lights?: Light3D[];
  camera?: Camera3D;
  /** reflection/lighting environment */
  environment?: 'studio' | 'sunset' | 'neon' | 'night' | 'white';
  /** environment brightness (default 1) */
  envIntensity?: Prop<number>;
  /** spin the environment (degrees about the vertical axis) — moving reflections on chrome */
  envRotation?: Prop<number>;
  /** exposure in stops (default 0) */
  exposure?: Prop<number>;
  shadows?: boolean;
  /** invisible shadow-catcher floor at y (in px, +y is down). Only its shadow is drawn. */
  floor?: { y: number; opacity?: number; /** mirror-like floor reflection 0..1 */ reflection?: number };
  /** depth of field: focus distance from the camera in px (default: the target), aperture = max blur px */
  dof?: { focus?: Prop<number>; aperture?: Prop<number> };
  /** supersampling for crisp edges (default 2) */
  quality?: number;
  // transform/timing options pass through like any layer
  [k: string]: any;
}
