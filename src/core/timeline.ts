/**
 * Editing timeline: clip sequences with transitions, multi-track sound with ducking, captions.
 * Everything compiles down to ordinary layers, keyframes and effects, so inspect/lint/graph see it.
 */
import { fx } from './effects.ts';
import { key } from './property.ts';
import { KinesisError } from './errors.ts';
import { chunkCues, type Cue } from './edit.ts';
import type { CompBuilder, Comp, Layer } from './comp.ts';
import type { TimeLike } from './time.ts';
import type { EffectSpec } from './effects.ts';

export type TransitionName = 'cut' | 'crossfade' | 'dip' | 'flash' | 'whip' | 'zoom' | 'slide' | 'glitch' | 'blur' | 'spin';
export const TRANSITIONS: TransitionName[] = ['cut', 'crossfade', 'dip', 'flash', 'whip', 'zoom', 'slide', 'glitch', 'blur', 'spin'];

export interface Clip {
  video?: string;
  image?: string;
  comp?: Comp;
  /** custom clip: build layers yourself (times are clip-local) */
  render?: (c: CompBuilder, clip: { duration: number; index: number }) => Layer | Layer[] | void;
  duration: TimeLike;
  /** video: seconds into the file */
  startAt?: number;
  /** video/precomp: playback speed */
  rate?: number;
  /** video/precomp: source-time expression (e.g. speedRamp([...])) */
  timeRemap?: any;
  fit?: 'cover' | 'contain' | 'fill';
  /** slow push-in (Ken Burns) on stills and video: true or the end scale */
  kenBurns?: boolean | number;
  effects?: EffectSpec[];
  /** transition INTO the next clip (overrides the sequence default) */
  transition?: TransitionName;
  transitionDuration?: TimeLike;
  name?: string;
}

export interface SequenceOptions {
  transition?: TransitionName;
  transitionDuration?: TimeLike;
  /** colour used by dip */
  dipColor?: string;
  fit?: 'cover' | 'contain' | 'fill';
}

export interface SequenceResult {
  /** total frames */
  duration: number;
  clips: { layer: Layer; start: number; end: number }[];
  /** cut points (frames), where each transition is centred */
  cuts: number[];
}

export function sequence(c: CompBuilder, clips: Clip[], o: SequenceOptions = {}): SequenceResult {
  if (!clips.length) throw new KinesisError('E_SEQUENCE', 'sequence() needs at least one clip');
  const W = c.width, H = c.height, ctr = c.center;
  const durs = clips.map((k) => c.t(k.duration));
  const tr = clips.map((k) => (k.transition ?? o.transition ?? 'cut') as TransitionName);
  const td = clips.map((k, i) => (tr[i] === 'cut' || i === clips.length - 1 ? 0 : c.t(k.transitionDuration ?? o.transitionDuration ?? '0.5s')));
  for (const [i, t] of tr.entries()) if (!TRANSITIONS.includes(t)) throw new KinesisError('E_SEQUENCE', `Unknown transition "${t}" on clip ${i}`, { hint: `Use one of ${TRANSITIONS.join(', ')}` });
  // start of each clip: overlap with the previous by its transition length
  const starts: number[] = [];
  let cur = c.now;
  for (let i = 0; i < clips.length; i++) { starts.push(cur); cur += durs[i] - td[i]; }
  const total = cur + td[clips.length - 1] - c.now;
  const out: SequenceResult = { duration: total, clips: [], cuts: [] };

  clips.forEach((k, i) => {
    const D = durs[i];
    const tin = i > 0 ? td[i - 1] : 0, tinName = i > 0 ? tr[i - 1] : 'cut';
    const tout = td[i], toutName = tr[i];
    // layer-local keyframes for the in/out transition
    const opacity: [number, number, string?][] = [];
    const position: [number, number[], string?][] = [];
    const scale: [number, number, string?][] = [];
    const rotation: [number, number, string?][] = [];
    const effects: EffectSpec[] = [...(k.effects ?? [])];
    const blurKeys: [number, number, string?][] = [];
    if (tin > 0) {
      switch (tinName) {
        case 'crossfade': opacity.push([0, 0], [tin, 1, 'linear']); break;
        case 'dip': case 'flash': case 'glitch': break; // handled by an overlay; clip simply cuts in at the centre
        case 'whip': position.push([0, [ctr[0] + W * 0.9, ctr[1]]], [tin, ctr, 'expoOut']); blurKeys.push([0, 90], [tin, 0, 'expoOut']); break;
        case 'slide': position.push([0, [ctr[0] + W, ctr[1]]], [tin, ctr, 'expoOut']); break;
        case 'zoom': scale.push([0, 0.55], [tin, 1, 'expoOut']); opacity.push([0, 0], [tin * 0.4, 1, 'linear']); break;
        case 'blur': opacity.push([0, 0], [tin, 1, 'linear']); blurKeys.push([0, 40], [tin, 0, 'easeOut']); break;
        case 'spin': rotation.push([0, -180], [tin, 0, 'expoOut']); scale.push([0, 0.3], [tin, 1, 'expoOut']); opacity.push([0, 0], [tin * 0.3, 1, 'linear']); break;
      }
    }
    if (tout > 0) {
      const a = D - tout;
      switch (toutName) {
        case 'whip': position.push([a, ctr], [D, [ctr[0] - W * 0.9, ctr[1]], 'expoIn']); blurKeys.push([a, 0], [D, 90, 'expoIn']); break;
        case 'zoom': scale.push([a, 1], [D, 1.8, 'expoIn']); break;
        case 'blur': blurKeys.push([a, 0], [D, 40, 'easeIn']); break;
        case 'spin': rotation.push([a, 0], [D, 180, 'expoIn']); scale.push([a, 1], [D, 1.6, 'expoIn']); break;
        case 'slide': position.push([a, ctr], [D, [ctr[0] - W * 0.3, ctr[1]], 'expoOut']); break;
      }
    }
    if (k.kenBurns) {
      const end = typeof k.kenBurns === 'number' ? k.kenBurns : 1.08;
      if (!scale.length) scale.push([0, 1], [D, end, 'linear']);
    }
    if (blurKeys.length) {
      const dir = tinName === 'whip' || toutName === 'whip';
      effects.push(dir ? fx.directionalBlur({ angle: 0, length: key(blurKeys as any) }) : fx.blur({ radius: key(blurKeys as any) }));
    }
    if (tinName === 'zoom' && tin > 0 || toutName === 'zoom' && tout > 0) {
      const z: [number, number, string?][] = [];
      if (tinName === 'zoom' && tin > 0) z.push([0, 0.35], [tin, 0, 'expoOut']);
      if (toutName === 'zoom' && tout > 0) z.push([D - tout, 0], [D, 0.35, 'expoIn']);
      effects.push(fx.radialBlur({ amount: key(z as any) }));
    }
    // dip/flash/glitch: incoming clip appears at the middle of the overlap
    const inAt = tin > 0 && (tinName === 'dip' || tinName === 'flash' || tinName === 'glitch') ? tin / 2 : 0;
    const outAt = tout > 0 && (toutName === 'dip' || toutName === 'flash' || toutName === 'glitch') ? D - tout / 2 : D;
    const common: any = {
      name: k.name ?? `clip${i + 1}`, position: position.length ? key(position as any) : ctr, in: inAt, out: outAt,
      ...(opacity.length ? { opacity: key(opacity as any) } : {}),
      ...(scale.length ? { scale: key(scale as any) } : {}),
      ...(rotation.length ? { rotation: key(rotation as any) } : {}),
      effects, tags: ['clip'],
    };
    const fit = k.fit ?? o.fit ?? 'cover';
    const layer = c.at(starts[i] - c.now, () => {
      if (k.video) return c.video(k.video, { ...common, width: W, height: H, fit, startAt: k.startAt != null ? `${k.startAt}s` : undefined, rate: k.rate, timeRemap: k.timeRemap } as any);
      if (k.image) return c.image(k.image, { ...common, width: W, height: H, fit });
      if (k.comp) return c.precomp(k.comp, { ...common, stretch: k.rate ? 1 / k.rate : undefined, timeRemap: k.timeRemap } as any);
      if (k.render) {
        const g = c.null({ name: common.name, position: ctr });
        const made = k.render(c, { duration: D, index: i });
        const arr = made == null ? [] : Array.isArray(made) ? made : [made];
        for (const l of arr) { l.props.parent ??= g; l.props.out ??= outAt; if (inAt) l.props.in ??= inAt; }
        // the group carries the transition transform
        g.props.position = common.position; if (common.scale) g.props.scale = common.scale; if (common.rotation) g.props.rotation = common.rotation;
        g.props.anchor = [0, 0];
        for (const l of arr) { const p = l.props.position ?? ctr; if (Array.isArray(p)) l.props.position = [p[0] - ctr[0], p[1] - ctr[1]]; }
        return g;
      }
      throw new KinesisError('E_SEQUENCE', `Clip ${i} needs video, image, comp or render`);
    });
    out.clips.push({ layer, start: starts[i], end: starts[i] + D });
    if (i > 0) out.cuts.push(starts[i] + tin / 2);
  });

  // overlays for dip / flash / glitch, placed above everything in the sequence
  for (let i = 0; i < clips.length - 1; i++) {
    const T = td[i];
    if (!T) continue;
    const at = starts[i + 1];
    if (tr[i] === 'dip' || tr[i] === 'flash') {
      const flash = tr[i] === 'flash';
      c.at(at - c.now, () => c.solid({
        name: `${tr[i]}${i + 1}`, color: flash ? '#ffffff' : o.dipColor ?? '#000000', width: W, height: H, position: ctr, out: T,
        opacity: key(flash ? [[0, 0], [T * 0.45, 1, 'expoIn'], [T, 0, 'expoOut']] : [[0, 0], [T / 2, 1, 'easeInOut'], [T, 0, 'easeInOut']] as any),
        blend: flash ? 'add' : 'normal', tags: ['decorative'],
      }));
    }
    if (tr[i] === 'glitch') {
      c.at(at - c.now, () => c.adjustment({
        name: `glitch${i + 1}`, out: T,
        effects: [
          fx.rgbSplit({ amount: key([[0, 0], [T / 2, 26, 'expoIn'], [T, 0, 'expoOut']]) }),
          fx.datamosh({ amount: key([[0, 0], [T / 2, 0.6, 'expoIn'], [T, 0, 'expoOut']]), blockSize: 28 }),
          fx.glitch({ amount: key([[0, 0], [T / 2, 1, 'expoIn'], [T, 0, 'expoOut']]) }),
        ],
      }));
    }
  }
  return out;
}

// ------------------------------------------------------------------ sound
export interface SoundOptions {
  /** comp time the sound starts */
  start?: TimeLike;
  /** seconds into the file */
  trimStart?: number;
  /** seconds of the file to play */
  length?: number;
  /** linear gain, or dB string: '-6dB' */
  volume?: number | string;
  fadeIn?: number;
  fadeOut?: number;
  /** lower this track while the named tracks play (voice-over ducking) */
  duckUnder?: string[];
  /** gain while ducked, default 0.25 (≈ -12dB) */
  duckTo?: number;
  name?: string;
  loop?: boolean;
}

export interface SoundTrack extends Omit<SoundOptions, 'start' | 'volume'> { src: string; start: number; gain: number; name: string }

export function toGain(v: number | string | undefined) {
  if (v == null) return 1;
  if (typeof v === 'number') return v;
  const m = /^(-?\d*\.?\d+)\s*dB$/i.exec(v.trim());
  if (!m) throw new KinesisError('E_SOUND', `volume must be a number or '-6dB', got "${v}"`);
  return 10 ** (parseFloat(m[1]) / 20);
}

// ------------------------------------------------------------------ captions
export interface CaptionOptions {
  /** max words per caption (TikTok style = 2-3). Default: keep cues as authored */
  words?: number;
  position?: [number, number];
  size?: number;
  font?: string;
  weight?: number;
  color?: string;
  /** word currently spoken gets this colour (karaoke highlight) */
  highlight?: string;
  stroke?: string | null;
  animation?: 'pop' | 'fade' | 'none';
  uppercase?: boolean;
}

export function captions(c: CompBuilder, cues: Cue[], o: CaptionOptions = {}) {
  const list = o.words ? chunkCues(cues, o.words) : cues;
  const size = o.size ?? 64 * c.unit;
  const pos = o.position ?? [c.center[0], c.height * (c.portrait ? 0.68 : 0.82)];
  const layers: Layer[] = [];
  list.forEach((q, i) => {
    const text = o.uppercase ? q.text.toUpperCase() : q.text;
    const dur = Math.max(1, c.s(q.end - q.start));
    const anim = o.animation ?? 'pop';
    const opts: any = {
      name: `caption${i + 1}`, position: pos, size, font: o.font ?? 'Inter', weight: o.weight ?? 800, color: o.color ?? '#ffffff',
      align: 'center', out: dur, tags: ['caption'], box: c.width * 0.86,
      stroke: o.stroke === undefined ? '#000000' : o.stroke, strokeWidth: size * 0.09,
      shadow: { color: 'rgba(0,0,0,0.55)', blur: size * 0.25, offset: [0, size * 0.06] },
    };
    if (anim === 'pop') { opts.scale = key([[0, 0.82], [4, 1.06, 'expoOut'], [8, 1, 'easeOut']]); opts.opacity = key([[0, 0], [3, 1, 'linear']]); }
    if (anim === 'fade') opts.opacity = key([[0, 0], [5, 1, 'linear'], [Math.max(6, dur - 5), 1], [dur, 0, 'linear']]);
    if (o.highlight) {
      // karaoke: a one-word-wide range selector walks across the caption as it is spoken
      const n = text.split(/\s+/).length;
      if (q.words?.length === n) {
        // exact: the highlighted word is the last one whose start has passed
        const starts = q.words.map((w) => w.start - q.start);
        const idx = (x: any) => { let k = 0; for (let j = 0; j < n; j++) if (x.time >= starts[j] - 0.03) k = j; return k; };
        opts.animators = [{ by: 'word', range: { start: (x: any) => idx(x) / n, end: (x: any) => (idx(x) + 1) / n, shape: 'square' }, props: { color: o.highlight } }];
      } else opts.animators = [{ by: 'word', range: { start: (x: any) => Math.min(n - 1, Math.floor((x.time / Math.max(1e-6, q.end - q.start)) * n)) / n, end: (x: any) => (Math.min(n - 1, Math.floor((x.time / Math.max(1e-6, q.end - q.start)) * n)) + 1) / n, shape: 'square' }, props: { color: o.highlight } }];
    }
    layers.push(c.at(c.s(q.start), () => c.text(text, opts)));
  });
  return layers;
}
