/**
 * Compositions and layers — the scene graph.
 *
 *   export default comp({ width: 1920, height: 1080, fps: 60, duration: '8s', background: '#0a0a0a' }, (c) => {
 *     const title = c.text('KINESIS', { font: 'Syne', size: 160, opacity: key([[0, 0], ['0.8s', 1]]) });
 *   });
 *
 * A Comp is a *definition*: evaluate(frame) is a pure function that returns a RenderTree — plain data
 * describing every visible layer's resolved properties at that instant. The browser runtime turns a
 * RenderTree into pixels; Node uses the same evaluation for lint, graphs and inspection.
 */
import { toFrames, type TimeLike } from './time.ts';
import { evalProp, isTrack, captureSite, type Prop, type EvalCtx, type EvalEnv, type LayerQuery, type AudioQuery, Track } from './property.ts';
import { KinesisError } from './errors.ts';
import { rng as makeRng } from './noise.ts';
import type { Path } from './path.ts';
import type { EffectSpec } from './effects.ts';
import type { ShapeItem } from './shapes.ts';
import type { TextAnimator } from './text.ts';
import { sequence as buildSequence, captions as buildCaptions, toGain, type Clip, type SequenceOptions, type SoundOptions, type SoundTrack, type CaptionOptions } from './timeline.ts';
import type { Cue } from './edit.ts';
import { PhysicsWorld, type PhysicsOptions } from './physics.ts';
import { MATERIALS, type Scene3DOptions } from './mesh.ts';
import { Tracker, type TrackRequest, type TrackData, type TrackOptions } from './tracking.ts';

// ------------------------------------------------------------------ public option types
export type Vec = number[];
export type BlendMode =
  | 'normal' | 'multiply' | 'screen' | 'overlay' | 'darken' | 'lighten' | 'colorDodge' | 'colorBurn'
  | 'hardLight' | 'softLight' | 'difference' | 'exclusion' | 'hue' | 'saturation' | 'color' | 'luminosity'
  | 'add' | 'linearBurn' | 'linearLight' | 'vividLight' | 'pinLight' | 'hardMix' | 'subtract' | 'divide'
  | 'lighterColor' | 'darkerColor';
export const BLEND_MODES: BlendMode[] = ['normal', 'multiply', 'screen', 'overlay', 'darken', 'lighten', 'colorDodge', 'colorBurn', 'hardLight', 'softLight', 'difference', 'exclusion', 'hue', 'saturation', 'color', 'luminosity', 'add', 'linearBurn', 'linearLight', 'vividLight', 'pinLight', 'hardMix', 'subtract', 'divide', 'lighterColor', 'darkerColor'];

export type AnchorName = 'center' | 'top-left' | 'top' | 'top-right' | 'left' | 'right' | 'bottom-left' | 'bottom' | 'bottom-right';

export interface TransformOptions {
  /** Pivot point in layer space, or a named point of the content box. Default 'center' (shapes: [0,0]). */
  anchor?: Prop<Vec | AnchorName>;
  /** Where the anchor sits in the parent/comp, in pixels. Default: comp center. [x,y] or [x,y,z] */
  position?: Prop<Vec>;
  /** Uniform (1 = 100%) or [sx, sy] or [sx, sy, sz] */
  scale?: Prop<number | Vec>;
  /** Z rotation in degrees */
  rotation?: Prop<number>;
  rotationX?: Prop<number>;
  rotationY?: Prop<number>;
  /** 0..1 */
  opacity?: Prop<number>;
  skew?: Prop<number>;
  skewAxis?: Prop<number>;
  /** Separate position channels (overrides position components) */
  x?: Prop<number>;
  y?: Prop<number>;
  z?: Prop<number>;
}

export interface MaskSpec {
  /** Path in layer space RELATIVE TO THE LAYER'S ANCHOR (centre by default): ellipsePath(300,300) is centred on the layer. */
  path: Prop<Path | string>;
  mode?: 'add' | 'subtract' | 'intersect' | 'difference';
  feather?: Prop<number>;
  expansion?: Prop<number>;
  opacity?: Prop<number>;
  inverted?: boolean;
}

export type MatteMode = 'alpha' | 'alphaInverted' | 'luma' | 'lumaInverted';

export interface LayerOptions extends TransformOptions {
  name?: string;
  parent?: Layer | null;
  /** first visible frame (layer-local). Default 0 */
  in?: TimeLike;
  /** last visible frame (exclusive, layer-local). Default: forever */
  out?: TimeLike;
  blend?: BlendMode;
  effects?: EffectSpec[];
  masks?: MaskSpec[];
  /** Use another layer as a track matte for this one. The matte layer is hidden automatically. */
  matte?: { layer: Layer; mode?: MatteMode } | Layer;
  /** 2.5D layer (participates in camera perspective). Implied by z/rotationX/rotationY. */
  threeD?: boolean;
  /** temporal-supersampled motion blur for this layer */
  motionBlur?: boolean;
  /** hide without removing (mattes, parents) */
  visible?: boolean;
  /** free-form tags, used by lint (e.g. 'decorative' skips contrast checks) */
  tags?: string[];
}

export interface Gradient {
  kind: 'gradient';
  type: 'linear' | 'radial';
  stops: [number, string][];
  from: Vec;
  to: Vec;
}

export interface SolidOptions extends LayerOptions { color?: Prop<string>; width?: number; height?: number }
export interface ShapeLayerOptions extends LayerOptions { shapes: ShapeItem[] }
export interface ImageOptions extends LayerOptions { width?: number; height?: number; fit?: 'contain' | 'cover' | 'fill' | 'none' }
export interface VideoOptions extends ImageOptions { startAt?: TimeLike; rate?: number; loop?: boolean; /** source seconds as a function of layer time (key() or speedRamp()) */ timeRemap?: Prop<number> }
export interface SvgOptions extends ImageOptions {}
export interface AdjustmentOptions extends LayerOptions { effects: EffectSpec[] }
export interface PrecompOptions extends LayerOptions {
  /** child time (seconds) as a function of layer time — keyframable like AE Time Remap */
  timeRemap?: Prop<number>;
  /** 2 = plays at half speed */
  stretch?: number;
  /** child time where playback starts */
  startAt?: TimeLike;
  /** treat child comp's 3D layers as part of this comp (AE collapse transformations) */
  collapse?: boolean;
}
export interface CameraOptions {
  name?: string;
  position?: Prop<Vec>;
  pointOfInterest?: Prop<Vec>;
  /** AE zoom in pixels (distance at which z=0 renders 1:1). Default ≈ 0.972 × comp width (50mm). */
  zoom?: Prop<number>;
  /** alternatively a field-of-view in degrees (horizontal) */
  fov?: Prop<number>;
  rotation?: Prop<number>;
  parent?: Layer | null;
  in?: TimeLike;
  out?: TimeLike;
}

export interface ParticleOptions extends LayerOptions {
  seed?: number;
  /** emitter position (layer space), default [0,0] */
  emitter?: Prop<Vec>;
  /** emitter shape */
  emitterShape?: 'point' | 'line' | 'box' | 'circle';
  emitterSize?: Prop<Vec>;
  /** particles per second */
  rate?: Prop<number>;
  /** emit all at once at t=0 */
  burst?: number;
  /** emission window (layer-local) */
  emitFrom?: TimeLike;
  emitUntil?: TimeLike;
  life?: number | [number, number];
  speed?: number | [number, number];
  /** degrees, 0 = right, -90 = up */
  direction?: number;
  spread?: number;
  gravity?: Vec;
  drag?: number;
  /** layer-space y of a floor particles bounce on */
  floor?: number;
  /** floor restitution 0..1 (default 0.45) */
  bounce?: number;
  /** horizontal speed lost per bounce 0..1 (default 0.2) */
  floorFriction?: number;
  size?: number | [number, number];
  /** multiplier over life: [start, mid, end] */
  sizeOverLife?: number[];
  opacityOverLife?: number[];
  colors?: string[];
  shape?: 'circle' | 'square' | 'line' | 'star' | 'glyph' | 'spark';
  glyphs?: string;
  spin?: number | [number, number];
  turbulence?: { amount: number; scale?: number; speed?: number };
  additive?: boolean;
}

export interface TextOptions extends LayerOptions {
  font?: string;
  size?: Prop<number>;
  weight?: number | string;
  italic?: boolean;
  /** width axis of a variable font, in % (CSS font-stretch): 50 condensed … 100 normal … 150 expanded. Snaps to the nearest CSS keyword step. */
  stretch?: number;
  color?: Prop<string | Gradient>;
  stroke?: Prop<string | null>;
  strokeWidth?: Prop<number>;
  /** extra letter spacing in px (AE tracking ≈ em/1000; we use px for clarity). */
  tracking?: Prop<number>;
  lineHeight?: number;
  align?: 'left' | 'center' | 'right';
  /** wrap width in px */
  box?: number;
  /** shrink font size so the text fits within [w, h] */
  fit?: [number, number];
  case?: 'upper' | 'lower' | 'none';
  animators?: TextAnimator[];
  /** place text along a path (layer space) */
  path?: Prop<Path | string>;
  pathOffset?: Prop<number>;
  /** OpenType features, e.g. ['ss01','tnum'] */
  features?: string[];
  shadow?: { color: string; blur: number; offset?: Vec };
  /** characters revealed (typewriter); number of glyphs, fractional allowed */
  maxChars?: Prop<number>;
}

// ------------------------------------------------------------------ render tree (output of evaluate)
export interface EvalTransform {
  anchor: Vec | AnchorName;
  position: Vec;
  scale: Vec;
  rotation: number;
  rotationX: number;
  rotationY: number;
  opacity: number;
  skew: number;
  skewAxis: number;
}

export interface EvalLayer {
  id: number;
  name: string;
  type: LayerType;
  parent?: number;
  transform: EvalTransform;
  threeD: boolean;
  blend: BlendMode;
  effects: { type: string; params: Record<string, any> }[];
  masks: { path: Path | string; mode: string; feather: number; expansion: number; opacity: number; inverted: boolean }[];
  matte?: { id: number; mode: MatteMode };
  /** true when another layer uses this as a matte (so it's not drawn directly) */
  isMatte: boolean;
  visible: boolean;
  motionBlur: boolean;
  localFrame: number;
  content: any;
  tags: string[];
  site?: string;
}

export interface EvalCamera {
  position: Vec;
  pointOfInterest: Vec;
  zoom: number;
  rotation: number;
}

export interface RenderTree {
  width: number;
  height: number;
  fps: number;
  frame: number;
  background: string | null;
  layers: EvalLayer[];
  camera: EvalCamera | null;
  motionBlur: { shutterAngle: number; shutterPhase: number; samples: number };
}

export type LayerType = 'solid' | 'shape' | 'text' | 'image' | 'video' | 'svg' | 'null' | 'adjustment' | 'camera' | 'precomp' | 'particles' | 'scene3d';

// ------------------------------------------------------------------ layer
export class Layer {
  readonly id: number;
  readonly type: LayerType;
  name: string;
  props: Record<string, any>;
  offset: number;
  site?: string;
  comp: Comp;
  /** set when another layer uses this one as a matte */
  usedAsMatte = false;

  constructor(comp: Comp, id: number, type: LayerType, props: Record<string, any>, offset: number) {
    this.comp = comp;
    this.id = id;
    this.type = type;
    this.props = props;
    this.offset = offset;
    this.name = props.name ?? (type === 'text' && typeof props.text === 'string' && props.text.trim() ? props.text.trim().slice(0, 24) : `${type}${id}`);
    this.site = captureSite();
  }

  /** Set/replace keyframes on a property: layer.key('opacity', [[0,0],['1s',1]]) */
  key(prop: string, keys: [TimeLike, any, any?][]): this {
    const t = new Track(keys as any);
    t.site = captureSite();
    setPath(this.props, prop, t);
    return this;
  }
  /** Set a property (static, Track or expression). */
  set(prop: string, value: any): this {
    setPath(this.props, prop, value);
    return this;
  }
  /** Attach an expression to a property. The function receives the current (keyframed) value. */
  expr(prop: string, fn: (ctx: any) => any): this {
    const cur = getPath(this.props, prop);
    if (isTrack(cur)) setPath(this.props, prop, cur.expr(fn));
    else setPath(this.props, prop, new Track([[0, cur ?? 0]]).expr(fn));
    return this;
  }
  /** Parent this layer to another (inherits transform, not opacity — like AE). */
  parentTo(p: Layer | null): this {
    this.props.parent = p;
    return this;
  }
  get(prop: string): any {
    return getPath(this.props, prop);
  }
}

function setPath(obj: any, path: string, v: any) {
  const parts = path.split('.');
  let o = obj;
  for (let k = 0; k < parts.length - 1; k++) o = o[parts[k]] ??= {};
  o[parts[parts.length - 1]] = v;
}
function getPath(obj: any, path: string): any {
  return path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);
}

// ------------------------------------------------------------------ comp
export interface CompOptions {
  name?: string;
  width?: number;
  height?: number;
  /** '16:9' | '9:16' | '1:1' | '4:5' | '4k' — sets width/height */
  format?: FormatName;
  fps?: number;
  duration: TimeLike;
  /** null = transparent */
  background?: string | null;
  motionBlur?: { shutterAngle?: number; shutterPhase?: number; samples?: number };
  /** soundtrack path */
  audio?: string;
}

export type FormatName = '16:9' | '9:16' | '1:1' | '4:5' | '4k' | '720p' | '1080p';
export const FORMATS: Record<FormatName, [number, number]> = {
  '16:9': [1920, 1080], '1080p': [1920, 1080], '720p': [1280, 720], '4k': [3840, 2160],
  '9:16': [1080, 1920], '1:1': [1080, 1080], '4:5': [1080, 1350],
};

export type BuildFn = (c: CompBuilder) => void;

export interface FontRequest { family: string; weights?: (number | string)[]; italic?: boolean; src?: string }

let compCounter = 0;

export class Comp {
  readonly __comp = true;
  readonly uid = ++compCounter;
  name: string;
  width: number;
  height: number;
  fps: number;
  duration: number;
  background: string | null;
  motionBlur: { shutterAngle: number; shutterPhase: number; samples: number };
  layers: Layer[] = [];
  markers = new Map<string, number>();
  fonts: FontRequest[] = [];
  audioSrc?: string;
  audioQuery?: AudioQuery;
  /** extra sound tracks mixed at render time (c.sound) */
  sounds: SoundTrack[] = [];
  /** motion-tracking jobs (c.track), analysed in Node before evaluation */
  tracks: TrackRequest[] = [];
  trackData?: Map<string, TrackData>;
  readonly options: CompOptions;
  readonly build: BuildFn;
  site?: string;
  private nextId = 1;
  private env: EvalEnv;
  /** precomps referenced by this comp */
  children = new Set<Comp>();

  constructor(options: CompOptions, build: BuildFn, overrides: Partial<CompOptions> = {}) {
    const o = { ...options, ...overrides };
    this.options = options;
    this.build = build;
    this.name = o.name ?? 'comp';
    const fmt = o.format ? FORMATS[o.format] : undefined;
    if (o.format && !fmt) throw new KinesisError('E_COMP', `Unknown format "${o.format}"`, { hint: `Use one of ${Object.keys(FORMATS).join(', ')}` });
    this.width = overrides.width ?? (overrides.format ? fmt![0] : o.width ?? fmt?.[0] ?? 1920);
    this.height = overrides.height ?? (overrides.format ? fmt![1] : o.height ?? fmt?.[1] ?? 1080);
    this.fps = o.fps ?? 30;
    this.duration = Math.round(toFrames(o.duration, { fps: this.fps }));
    if (!(this.duration > 0)) throw new KinesisError('E_COMP', `Comp duration must be > 0 (got ${o.duration})`, { hint: "duration: '8s'" });
    this.background = o.background === undefined ? '#000000' : o.background;
    this.motionBlur = { shutterAngle: o.motionBlur?.shutterAngle ?? 180, shutterPhase: o.motionBlur?.shutterPhase ?? -90, samples: o.motionBlur?.samples ?? 8 };
    this.audioSrc = o.audio;
    this.env = {
      fps: this.fps,
      duration: this.duration,
      marker: (n) => this.markers.get(n),
      layer: (n) => this.layerQuery(n),
      get audio() { return undefined as AudioQuery | undefined; },
    };
    Object.defineProperty(this.env, 'audio', { get: () => this.audioQuery });
    const builder = new CompBuilder(this);
    build(builder);
    // resolve matte flags
    for (const l of this.layers) {
      const m = l.props.matte;
      if (m) {
        const ml: Layer = m instanceof Layer ? m : m.layer;
        if (!(ml instanceof Layer)) throw new KinesisError('E_MATTE', `Layer "${l.name}" has an invalid matte`, { site: l.site, hint: 'matte: { layer: someLayer, mode: "alpha" }' });
        ml.usedAsMatte = true;
      }
    }
  }

  /** Re-build this comp at a different size/format (responsive scenes). */
  variant(overrides: Partial<CompOptions>): Comp {
    return new Comp(this.options, this.build, overrides);
  }

  get seconds() {
    return this.duration / this.fps;
  }

  allocId() {
    return this.nextId++;
  }

  layerByName(name: string): Layer | undefined {
    return this.layers.find((l) => l.name === name);
  }

  private layerQuery(name: string): LayerQuery {
    const l = this.layerByName(name);
    if (!l) throw new KinesisError('E_LAYER', `Expression references unknown layer "${name}"`, { hint: `Known layers: ${this.layers.map((x) => x.name).join(', ')}` });
    return {
      name,
      get: (prop: string, t?: number) => {
        const f = t == null ? this.currentFrame : t * this.fps;
        return evalProp(getPath(l.props, prop), this.ctxFor(l, f, prop));
      },
    };
  }

  private currentFrame = 0;

  ctxFor(l: Layer, compFrame: number, prop: string): EvalCtx {
    return { frame: compFrame - l.offset, offset: l.offset, env: this.env, seed: `${l.id}:${prop}` };
  }

  /** Visible range of a layer in absolute comp frames. */
  layerRange(l: Layer): [number, number] {
    const tctx = { fps: this.fps, duration: this.duration - l.offset, marker: (n: string) => { const m = this.markers.get(n); return m == null ? undefined : m - l.offset; } };
    const a = l.props.in != null ? toFrames(l.props.in, tctx) : 0;
    const b = l.props.out != null ? toFrames(l.props.out, tctx) : Infinity;
    return [a + l.offset, b + l.offset];
  }

  /** Evaluate the whole scene at a (possibly fractional) frame. Pure. */
  evaluate(frame: number): RenderTree {
    const prev = this.currentFrame;
    this.currentFrame = frame;
    try {
      const layers: EvalLayer[] = [];
      let camera: EvalCamera | null = null;
      for (const l of this.layers) {
        const [a, b] = this.layerRange(l);
        const active = frame >= a && frame < b;
        if (l.type === 'camera') {
          if (active && !camera) camera = this.evalCamera(l, frame);
          continue;
        }
        // parents and mattes must be evaluated even when invisible
        const visible = active && l.props.visible !== false;
        if (!visible && !l.usedAsMatte && !this.isParent(l)) continue;
        layers.push(this.evalLayer(l, frame, visible));
      }
      return {
        width: this.width, height: this.height, fps: this.fps, frame,
        background: this.background, layers, camera, motionBlur: this.motionBlur,
      };
    } finally {
      this.currentFrame = prev;
    }
  }

  private parentSet?: Set<number>;
  private isParent(l: Layer) {
    if (!this.parentSet) this.parentSet = new Set(this.layers.map((x) => (x.props.parent as Layer | undefined)?.id).filter((x): x is number => x != null));
    return this.parentSet.has(l.id);
  }

  private evalCamera(l: Layer, frame: number): EvalCamera {
    const p = l.props;
    const E = (k: string, d: any) => (p[k] == null ? d : evalProp(p[k], this.ctxFor(l, frame, k)));
    let zoom = E('zoom', null);
    const fov = E('fov', null);
    if (zoom == null) zoom = fov != null ? this.width / 2 / Math.tan(((fov as number) * Math.PI) / 360) : this.width * 0.9722;
    return {
      position: E('position', [this.width / 2, this.height / 2, -zoom]),
      pointOfInterest: E('pointOfInterest', [this.width / 2, this.height / 2, 0]),
      zoom,
      rotation: E('rotation', 0),
    };
  }

  evalLayer(l: Layer, frame: number, visible = true): EvalLayer {
    const p = l.props;
    const E = (k: string, d: any) => (p[k] == null ? d : evalProp(p[k], this.ctxFor(l, frame, k)));
    let position: Vec = E('position', l.type === 'null' ? [0, 0] : [this.width / 2, this.height / 2]);
    if (!Array.isArray(position)) throw new KinesisError('E_PROP', `position of "${l.name}" must be [x, y] or [x, y, z]`, { site: l.site });
    position = [...position];
    if (p.x != null) position[0] = E('x', 0);
    if (p.y != null) position[1] = E('y', 0);
    if (p.z != null) position[2] = E('z', 0);
    let sc = E('scale', 1);
    sc = typeof sc === 'number' ? [sc, sc, sc] : [sc[0], sc[1] ?? sc[0], sc[2] ?? 1];
    const transform: EvalTransform = {
      anchor: E('anchor', l.type === 'shape' || l.type === 'null' || l.type === 'particles' ? [0, 0] : 'center'),
      position,
      scale: sc,
      rotation: E('rotation', 0),
      rotationX: E('rotationX', 0),
      rotationY: E('rotationY', 0),
      opacity: E('opacity', 1),
      skew: E('skew', 0),
      skewAxis: E('skewAxis', 0),
    };
    const threeD = !!p.threeD || p.z != null || p.rotationX != null || p.rotationY != null || (position.length > 2 && position[2] !== 0);
    const effects = (p.effects ?? []).map((fx: EffectSpec, k: number) => ({
      type: fx.type,
      params: this.evalDeep(fx.params, l, frame, `effects.${k}`),
    }));
    const masks = (p.masks ?? []).map((m: MaskSpec, k: number) => ({
      path: E2(this, l, frame, m.path, `masks.${k}.path`),
      mode: m.mode ?? 'add',
      feather: E2(this, l, frame, m.feather ?? 0, `masks.${k}.feather`),
      expansion: E2(this, l, frame, m.expansion ?? 0, `masks.${k}.expansion`),
      opacity: E2(this, l, frame, m.opacity ?? 1, `masks.${k}.opacity`),
      inverted: !!m.inverted,
    }));
    let matte: EvalLayer['matte'];
    if (p.matte) {
      const ml: Layer = p.matte instanceof Layer ? p.matte : p.matte.layer;
      matte = { id: ml.id, mode: p.matte instanceof Layer ? 'alpha' : p.matte.mode ?? 'alpha' };
    }
    return {
      id: l.id,
      name: l.name,
      type: l.type,
      parent: (p.parent as Layer | undefined)?.id,
      transform,
      threeD,
      blend: p.blend ?? 'normal',
      effects,
      masks,
      matte,
      isMatte: l.usedAsMatte,
      visible,
      motionBlur: !!p.motionBlur,
      localFrame: frame - l.offset,
      content: this.evalContent(l, frame),
      tags: p.tags ?? [],
      site: l.site,
    };
  }

  /** Deep-evaluate an options object: any Track or function inside becomes its value. */
  evalDeep(v: any, l: Layer, frame: number, path: string): any {
    if (v == null) return v;
    if (isTrack(v) || typeof v === 'function') return evalProp(v, this.ctxFor(l, frame, path));
    if (Array.isArray(v)) {
      let changed = false;
      const out = v.map((x, k) => {
        const r = this.evalDeep(x, l, frame, `${path}.${k}`);
        if (r !== x) changed = true;
        return r;
      });
      return changed ? out : v;
    }
    if (typeof v === 'object' && (v.constructor === Object || v.constructor == null)) {
      const out: any = {};
      for (const k of Object.keys(v)) out[k] = this.evalDeep(v[k], l, frame, `${path}.${k}`);
      return out;
    }
    return v;
  }

  private evalContent(l: Layer, frame: number): any {
    const p = l.props;
    const D = (k: string) => this.evalDeep(p[k], l, frame, k);
    const localFrame = frame - l.offset;
    switch (l.type) {
      case 'solid':
        return { color: D('color') ?? '#ffffff', width: p.width ?? this.width, height: p.height ?? this.height };
      case 'shape':
        return { shapes: D('shapes'), frame: localFrame, fps: this.fps };
      case 'text': {
        const o: any = {};
        for (const k of ['text', 'font', 'size', 'weight', 'stretch', 'italic', 'color', 'stroke', 'strokeWidth', 'tracking', 'lineHeight', 'align', 'box', 'fit', 'case', 'path', 'pathOffset', 'features', 'shadow', 'maxChars'])
          if (p[k] !== undefined) o[k] = D(k);
        o.animators = (p.animators ?? []).map((a: TextAnimator, k: number) => this.evalDeep(a, l, frame, `animators.${k}`));
        o.frame = localFrame;
        o.fps = this.fps;
        return o;
      }
      case 'image':
      case 'svg':
        return { src: p.src, markup: p.markup, width: p.width, height: p.height, fit: p.fit ?? 'none' };
      case 'video': {
        const startAt = p.startAt != null ? toFrames(p.startAt, { fps: this.fps }) : 0;
        const time = p.timeRemap != null ? (evalProp(p.timeRemap, this.ctxFor(l, frame, 'timeRemap')) as number) : (localFrame * (p.rate ?? 1) + startAt) / this.fps;
        return { src: p.src, width: p.width, height: p.height, fit: p.fit ?? 'none', time: Math.max(0, time), loop: !!p.loop };
      }
      case 'adjustment':
        return { width: this.width, height: this.height };
      case 'particles':
        return { ...this.evalDeep(stripLayerProps(p), l, frame, 'particles'), time: localFrame / this.fps, fps: this.fps };
      case 'scene3d': {
        const o = this.evalDeep(stripLayerProps(p), l, frame, 'scene3d');
        o.width = p.width ?? this.width;
        o.height = p.height ?? this.height;
        o.objects = (o.objects ?? []).map((ob: any) => ({ ...ob, material: resolveMaterial(ob.material) }));
        return o;
      }
      case 'precomp': {
        const child: Comp = p.comp;
        let childFrame: number;
        if (p.timeRemap != null) childFrame = (evalProp(p.timeRemap, this.ctxFor(l, frame, 'timeRemap')) as number) * child.fps;
        else {
          const startAt = p.startAt != null ? toFrames(p.startAt, { fps: child.fps }) : 0;
          childFrame = (localFrame / (p.stretch ?? 1)) * (child.fps / this.fps) + startAt;
        }
        // AE behaviour: precomp is empty outside its own duration (unless looping via timeRemap)
        const inside = childFrame >= 0 && childFrame < child.duration;
        return { tree: inside ? child.evaluate(childFrame) : null, width: child.width, height: child.height, childFrame, collapse: !!p.collapse };
      }
      default:
        return {};
    }
  }
}

function E2(c: Comp, l: Layer, frame: number, v: any, path: string) {
  return evalProp(v, c.ctxFor(l, frame, path));
}

const LAYER_KEYS = new Set(['name', 'parent', 'in', 'out', 'blend', 'effects', 'masks', 'matte', 'threeD', 'motionBlur', 'visible', 'tags', 'anchor', 'position', 'scale', 'rotation', 'rotationX', 'rotationY', 'opacity', 'skew', 'skewAxis', 'x', 'y', 'z']);
function resolveMaterial(m: any): any {
  if (m == null) return { ...MATERIALS.clay };
  if (typeof m === 'string') {
    if (MATERIALS[m]) return { ...MATERIALS[m] };
    if (m.startsWith('#') || m.startsWith('rgb') || m.startsWith('hsl')) return { ...MATERIALS.plastic, color: m };
    throw new KinesisError('E_SCENE3D', `unknown material "${m}"`, { hint: `use one of ${Object.keys(MATERIALS).join(', ')}, a colour, or { preset, color, metalness, roughness, ... }` });
  }
  const { preset, ...rest } = m;
  return { ...(preset ? resolveMaterial(preset) : {}), ...rest };
}

function stripLayerProps(p: Record<string, any>) {
  const o: Record<string, any> = {};
  for (const k of Object.keys(p)) if (!LAYER_KEYS.has(k)) o[k] = p[k];
  return o;
}

// ------------------------------------------------------------------ builder
export type ClipFn = () => TimeLike | void | { duration: TimeLike };
export type ClipItem = ClipFn | [TimeLike, ClipFn];

/** The `c` object your scene function receives. */
export class CompBuilder {
  private offsetStack: number[] = [0];
  constructor(readonly comp: Comp) {}

  get width() { return this.comp.width; }
  get height() { return this.comp.height; }
  get fps() { return this.comp.fps; }
  /** duration in frames */
  get duration() { return this.comp.duration; }
  get center(): [number, number] { return [this.comp.width / 2, this.comp.height / 2]; }
  /** true when the comp is taller than wide (9:16, 4:5) */
  get portrait() { return this.comp.height > this.comp.width; }
  /** min(width,height)/1080 — multiply sizes by this to stay responsive across formats */
  get unit() { return Math.min(this.comp.width, this.comp.height) / 1080; }
  /** current time offset (frames) inside at()/seq() */
  get now() { return this.offsetStack[this.offsetStack.length - 1]; }

  /** Convert any time to frames. */
  t(time: TimeLike): number {
    return toFrames(time, { fps: this.comp.fps, duration: this.comp.duration, marker: (n) => this.comp.markers.get(n) });
  }
  /** Seconds → frames */
  s(seconds: number) {
    return seconds * this.comp.fps;
  }
  rng(seed: number | string = 1) {
    return makeRng(seed);
  }

  /** Named time marker. Keyframe times can reference it: ['drop+0.2s', value]. */
  marker(name: string, time: TimeLike): number {
    const f = this.t(time) + this.now;
    this.comp.markers.set(name, f);
    return f;
  }

  private add(type: LayerType, props: Record<string, any>): Layer {
    if (props.matte && !(props.matte instanceof Layer) && !(props.matte.layer instanceof Layer))
      throw new KinesisError('E_MATTE', 'matte must be a Layer or { layer, mode }', { site: captureSite() });
    const l = new Layer(this.comp, this.comp.allocId(), type, props, this.now);
    if (this.comp.layers.some((x) => x.name === l.name)) l.name = `${l.name}_${l.id}`;
    this.comp.layers.push(l);
    return l;
  }

  solid(opts: SolidOptions = {}) { return this.add('solid', { ...opts }); }
  /** Shape layer. Shapes are drawn around the layer origin (position). */
  shape(opts: ShapeLayerOptions) { return this.add('shape', { ...opts }); }
  text(text: Prop<string>, opts: TextOptions = {}) { return this.add('text', { ...opts, text }); }
  image(src: string, opts: ImageOptions = {}) { return this.add('image', { ...opts, src }); }
  video(src: string, opts: VideoOptions = {}) { return this.add('video', { ...opts, src }); }
  /** SVG from a file path or inline markup ('<svg ...>') */
  svg(srcOrMarkup: string, opts: SvgOptions = {}) {
    const inline = srcOrMarkup.trim().startsWith('<');
    return this.add('svg', { ...opts, src: inline ? undefined : srcOrMarkup, markup: inline ? srcOrMarkup : undefined });
  }
  /** Null object: invisible transform parent. */
  null(opts: TransformOptions & { name?: string; parent?: Layer } = {}) { return this.add('null', { ...opts }); }
  /** Group = null + parent the given layers to it. */
  group(children: Layer[], opts: TransformOptions & { name?: string; parent?: Layer } = {}) {
    const g = this.add('null', { position: [0, 0], ...opts });
    // keep children visually in place: they are positioned in comp space; group origin at 0,0
    for (const ch of children) ch.props.parent = g;
    return g;
  }
  adjustment(opts: AdjustmentOptions) { return this.add('adjustment', { ...opts }); }
  camera(opts: CameraOptions = {}) { return this.add('camera', { ...opts }); }
  precomp(child: Comp, opts: PrecompOptions = {}) {
    if (!child || !(child as any).__comp) throw new KinesisError('E_PRECOMP', 'precomp() needs a comp created with comp()', { site: captureSite() });
    this.comp.children.add(child);
    return this.add('precomp', { ...opts, comp: child });
  }
  particles(opts: ParticleOptions = {}) { return this.add('particles', { ...opts }); }

  /** Real 3D: lit, shaded meshes (extruded text/logos, primitives) with PBR materials, shadows and DOF. */
  scene3d(opts: Scene3DOptions) {
    if (!opts || !Array.isArray(opts.objects)) throw new KinesisError('E_SCENE3D', 'scene3d() needs objects: [...]', { hint: "c.scene3d({ objects: [{ geometry: mesh.text('HELLO'), material: 'chrome' }] })", site: captureSite() });
    for (const ob of opts.objects) if (ob.material !== undefined && typeof ob.material !== 'function') resolveMaterial(ob.material);
    return this.add('scene3d', { ...opts });
  }

  /** Register a font (Google Fonts family name or local file via src). Returns the family name. */
  font(family: string, opts: { weights?: (number | string)[]; italic?: boolean; src?: string } = {}): string {
    this.comp.fonts.push({ family, ...opts });
    return family;
  }

  /** Attach a soundtrack. Returns an audio analysis handle usable in expressions. */
  audio(src: string): AudioQuery {
    this.comp.audioSrc = src;
    const comp = this.comp;
    const q = () => {
      if (!comp.audioQuery) throw new KinesisError('E_AUDIO', 'Audio analysis not available yet (only during evaluation)');
      return comp.audioQuery;
    };
    return {
      amp: (f, band) => q().amp(f, band),
      beatPulse: (f, d) => q().beatPulse(f, d),
      get beats() { return q().beats; },
      get onsets() { return q().onsets; },
      get bpm() { return q().bpm; },
      get beatTimes() { return q().beatTimes; },
      beatIndex: (f) => q().beatIndex(f),
    };
  }

  /** Place clips back to back with transitions ('crossfade','dip','flash','whip','zoom','slide','glitch','blur','spin'). */
  sequence(clips: Clip[], opts: SequenceOptions = {}) { return buildSequence(this, clips, opts); }

  /** Add a sound track (music, SFX, voice-over). Mixed at render; duckUnder lowers it under other tracks. */
  sound(src: string, opts: SoundOptions = {}) {
    const name = opts.name ?? src.split('/').pop()!.replace(/\.[^.]+$/, '');
    const t: SoundTrack = { ...opts, src, name, start: this.t(opts.start ?? 0) + this.now, gain: toGain(opts.volume) };
    this.comp.sounds.push(t);
    return t;
  }

  /**
   * Track features in a video (video pixels). Returns a Tracker: follow(plate) to attach layers,
   * stabilize(plate) to lock the shot, at()/angle()/scale() for custom expressions.
   */
  track(src: string, o: TrackOptions = {}) {
    const points = o.points ?? (o.point ? [o.point] : null);
    if (!points?.length || points.some((p) => !Array.isArray(p) || p.length < 2 || !p.every(Number.isFinite)))
      throw new KinesisError('E_TRACK', 'track() needs point: [x, y] or points: [[x, y], …] in video pixels', { site: captureSite(), hint: "c.track('clip.mp4', { point: [640, 360] })" });
    const req: TrackRequest = {
      src, points, size: o.size ?? 31, search: o.search ?? 40, startAt: o.startAt ?? 0,
      duration: o.duration ?? this.comp.duration / this.comp.fps, fps: this.comp.fps, key: '',
    };
    req.key = JSON.stringify([req.src, req.points, req.size, req.search, req.startAt, req.duration, req.fps]);
    if (!this.comp.tracks.some((t) => t.key === req.key)) this.comp.tracks.push(req);
    return new Tracker(this.comp, req);
  }

  /** A deterministic 2D physics world: world.body({...}) returns position/rotation expressions for layers. */
  physics(o: PhysicsOptions = {}) { return new PhysicsWorld(this.comp, o); }

  /** Burned-in captions from cues (parseSubtitles(srt) or a transcript). */
  captions(cues: Cue[], opts: CaptionOptions = {}) { return buildCaptions(this, cues, opts); }

  layer(name: string): Layer {
    const l = this.comp.layerByName(name);
    if (!l) throw new KinesisError('E_LAYER', `No layer named "${name}"`, { site: captureSite() });
    return l;
  }

  // ---------------------------------------------------------------- timeline builders
  /** Run fn with all layers/markers shifted to start at `time` (relative to the current offset). */
  at<T>(time: TimeLike, fn: () => T): T {
    this.offsetStack.push(this.now + this.t(time));
    try {
      return fn();
    } finally {
      this.offsetStack.pop();
    }
  }

  private clipDuration(r: unknown, fallback?: TimeLike): number {
    if (r == null) {
      if (fallback == null) throw new KinesisError('E_TIMELINE', 'seq() items must return their duration, or be written as [duration, fn]', { site: captureSite() });
      return this.t(fallback);
    }
    if (typeof r === 'object' && r !== null && 'duration' in (r as any)) return this.t((r as any).duration);
    return this.t(r as TimeLike);
  }

  /** Play clips one after another. gap may be negative to overlap. Returns total duration (frames). */
  seq(items: ClipItem[], opts: { gap?: TimeLike } = {}): number {
    const gap = opts.gap != null ? this.t(opts.gap) : 0;
    let cursor = 0;
    items.forEach((it, k) => {
      const [dur, fn] = Array.isArray(it) ? it : [undefined, it];
      const r = this.at(cursor, fn);
      cursor += this.clipDuration(r, dur);
      if (k < items.length - 1) cursor += gap;
    });
    return cursor;
  }

  /** Play clips simultaneously. Returns the longest duration. */
  par(items: ClipItem[]): number {
    let max = 0;
    for (const it of items) {
      const [dur, fn] = Array.isArray(it) ? it : [undefined, it];
      const r = this.at(0, fn);
      max = Math.max(max, r == null && dur == null ? 0 : this.clipDuration(r, dur));
    }
    return max;
  }

  /** Call fn(item, index, startFrame) for each item, each starting `each` later than the previous. */
  stagger<T, R>(items: T[], each: TimeLike, fn: (item: T, index: number) => R, opts: { from?: 'start' | 'end' | 'center' | 'edges' | 'random'; seed?: number } = {}): R[] {
    const step = this.t(each);
    const order = staggerOrder(items.length, opts.from ?? 'start', opts.seed ?? 1);
    return items.map((it, k) => this.at(order[k] * step, () => fn(it, k)));
  }
}

/** Rank of each index in a stagger pattern. */
export function staggerOrder(n: number, from: 'start' | 'end' | 'center' | 'edges' | 'random', seed = 1): number[] {
  const idx = [...Array(n).keys()];
  switch (from) {
    case 'start': return idx;
    case 'end': return idx.map((k) => n - 1 - k);
    case 'center': { const c = (n - 1) / 2; return idx.map((k) => Math.abs(k - c)); }
    case 'edges': { const c = (n - 1) / 2; return idx.map((k) => c - Math.abs(k - c)); }
    case 'random': {
      const perm = makeRng(seed).shuffle([...idx]);
      const rank = new Array(n);
      perm.forEach((v, k) => (rank[v] = k));
      return rank;
    }
  }
}

/** Define a composition. */
export function comp(options: CompOptions, build: BuildFn): Comp {
  const c = new Comp(options, build);
  c.site = captureSite();
  return c;
}

export const isComp = (x: unknown): x is Comp => !!x && (x as any).__comp === true;
