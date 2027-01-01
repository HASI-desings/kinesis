/**
 * Shared preset kit: every preset resolves its style, scale and timing through here, so all 30+
 * presets share one design language and adapt to 16:9 / 9:16 / 1:1 / 4:5 automatically.
 */
import type { CompBuilder, Layer, TextOptions } from '../src/core/comp.ts';
import type { TimeLike } from '../src/core/time.ts';
import type { EaseLike } from '../src/core/easing.ts';
import { toEase } from '../src/core/easing.ts';
import { contrastRatio, parseColor, mixColor, toHex } from '../src/core/color.ts';
import { style, styled, type StyleLike, type Style, type Palette } from '../styles/index.ts';

/** Options every preset accepts. */
export interface BaseOptions {
  /** mood name ('luxury', 'tech', …) or a Style object. Default 'minimal'. */
  style?: StyleLike;
  /** use the style's light/dark counterpart */
  inverted?: boolean;
  /** palette overrides, e.g. { accent: '#ff3366' } */
  colors?: Partial<Palette>;
  /** global tempo multiplier: 2 = twice as fast. Default 1. */
  speed?: number;
  /** seconds the finished state is held before the exit. Default depends on reading time. */
  hold?: number;
  /** animate out at the end (default true). false = end on the finished state. */
  exit?: boolean;
}

export interface PresetResult {
  /** total frames (enter + hold + exit) — so presets compose with c.seq() */
  duration: number;
  /** the layers the preset created, by role, so you can tweak them afterwards */
  layers: Record<string, Layer>;
}

export interface Kit {
  c: CompBuilder;
  st: Style;
  P: Palette;
  /** px per "design px" — 1 at 1080 short side */
  u: number;
  W: number;
  H: number;
  cx: number;
  cy: number;
  portrait: boolean;
  /** square-ish or tall (W/H < 1.3): 1:1, 4:5, 9:16 */
  narrow: boolean;
  /** smallest legible type for this format (px): 38 on phone formats, 28 on landscape */
  minText: number;
  /** seconds → TimeLike, with speed applied */
  s: (sec: number) => TimeLike;
  /** seconds → frames, with speed applied */
  f: (sec: number) => number;
  enter: EaseLike;
  exitEase: EaseLike;
  /** base entrance duration (s) for this style */
  D: number;
  energy: number;
  each: number;
  fonts: Style['fonts'];
  weights: Style['weights'];
  /** display-case the text per style */
  cap: (t: string) => string;
  /** display tracking in px for a font size */
  track: (size: number) => number;
  exit: boolean;
  /** seconds to read `text` comfortably (0.6s + 3.2 words/s), at least `min` */
  readTime: (text: string, min?: number) => number;
  /** safe content width (title-safe) */
  safeW: number;
  safeH: number;
}

export function kit(c: CompBuilder, o: BaseOptions = {}): Kit {
  const base = style(o.style ?? 'minimal', { inverted: o.inverted });
  const st: Style = o.colors ? { ...base, palette: { ...base.palette, ...o.colors } } : base;
  const sp = o.speed ?? 1;
  const u = c.unit;
  // brand kits can ship their own font files
  for (const f of (st as any).brand?.fontFiles ?? []) if (!c.comp.fonts.some((x: any) => x.family === f.family)) c.font(f.family, { src: f.src, weights: f.weight ? [f.weight] : undefined });
  const s = (sec: number): TimeLike => `${+(sec / sp).toFixed(4)}s`;
  return {
    c, st, P: st.palette, u, W: c.width, H: c.height, cx: c.width / 2, cy: c.height / 2, portrait: c.portrait, narrow: c.width / c.height < 1.3, minText: (c.width <= c.height ? 38 : 28) * u,
    s, f: (sec) => c.t(s(sec)),
    enter: st.motion.enter, exitEase: st.motion.exit, D: st.motion.duration, energy: st.motion.energy, each: st.motion.each,
    fonts: st.fonts, weights: st.weights,
    cap: (t) => styled(t, st),
    track: (size) => size * st.type.tracking,
    exit: o.exit ?? true,
    readTime: (text, min = 1.2) => Math.max(min, 0.6 + text.trim().split(/\s+/).length / 3.2) + (o.hold ?? 0),
    safeW: c.width * 0.86, safeH: c.height * 0.86,
  };
}

/** Clamp + ease helper for expressions: progress of `t` through [a, b] eased. */
export function prog(t: number, a: number, b: number, e: EaseLike = 'easeOutCubic') {
  const p = b <= a ? (t >= b ? 1 : 0) : Math.min(1, Math.max(0, (t - a) / (b - a)));
  return toEase(e)(p);
}

/** Format a number with thousands separators and fixed decimals. */
export function fmtNum(v: number, decimals = 0, sep = ',') {
  const fixed = Math.abs(v).toFixed(decimals);
  const [i, d] = fixed.split('.');
  const s = i.replace(/\B(?=(\d{3})+(?!\d))/g, sep);
  return (v < 0 ? '−' : '') + s + (d ? '.' + d : '');
}

/** Text options for display type in this style. */
export function display(k: Kit, size: number, extra: TextOptions = {}): TextOptions {
  return {
    font: k.fonts.display, weight: k.weights.display, size: Math.max(size, k.minText), color: k.P.text, tracking: k.track(size),
    lineHeight: k.st.type.lineHeight, ...extra,
  };
}

/** Text options for body/label type in this style. */
export function body(k: Kit, size: number, extra: TextOptions = {}): TextOptions {
  return { font: k.fonts.text, weight: k.weights.text, size: Math.max(size, k.minText), color: k.P.muted, ...extra };
}

/** Small uppercase mono/label type. */
export function label(k: Kit, size: number, extra: TextOptions = {}): TextOptions {
  size = Math.max(size, k.minText);
  return { font: k.fonts.mono, weight: 500, size, color: k.P.muted, tracking: size * 0.18, case: 'upper', ...extra };
}

/** Default built-in marks (SVG path data in a 200×200 box centred on 0,0). */
export const MARKS = {
  /** a prism / delta */
  prism: 'M0 -92 L84 56 L-84 56 Z M0 -92 L0 56 M-42 -18 L42 -18',
  /** interlocking rings */
  orbit: 'M-30 0 A60 60 0 1 1 90 0 A60 60 0 1 1 -30 0 Z M-90 0 A60 60 0 1 1 30 0 A60 60 0 1 1 -90 0 Z',
  /** monogram K built from strokes */
  kinesis: 'M-58 -86 L-58 86 M-58 18 L62 -86 M-14 -20 L66 86',
  /** a leaf / spark */
  spark: 'M0 -96 C10 -30 30 -10 96 0 C30 10 10 30 0 96 C-10 30 -30 10 -96 0 C-30 -10 -10 -30 0 -96 Z',
  /** hexagon */
  hex: 'M0 -92 L80 -46 L80 46 L0 92 L-80 46 L-80 -46 Z',
} as const;
export type MarkName = keyof typeof MARKS;

export function markPath(m?: string, k?: { st: any }): string {
  if (!m) return k?.st?.brand?.logo?.path ?? MARKS.prism;
  return (MARKS as Record<string, string>)[m] ?? m;
}

/** Track the latest end time of a preset (frames). */
export function total(...secs: number[]) {
  return secs.reduce((a, b) => a + b, 0);
}

/** Nudge `color` toward the palette's text ink until it reads at `need`:1 on `on` (default: the background). */
export function legible(k: Kit, color: string, on: string = k.P.bg, need = 4.5): string {
  const bg = parseColor(on);
  for (let t = 0; t <= 1.0001; t += 0.05) {
    const c = t === 0 ? color : toHex(mixColor(color, k.P.text, t));
    if (contrastRatio(parseColor(c), bg) >= need) return c;
  }
  return k.P.text;
}
