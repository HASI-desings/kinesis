import { contrastRatio, parseColor } from '../src/core/color.ts';
/**
 * Styles — palettes, font pairings and motion personality by mood.
 *
 *   import { style } from 'kinesis/styles';
 *   const s = style('luxury');
 *   c.text('Maison', { font: s.fonts.display, weight: s.weights.display, color: s.palette.text });
 *
 * Every style is a complete, tested system: background/surface/text colours with WCAG-checked
 * contrast, one or two accents, a display + text (+ mono) font pairing that ships vendored in
 * assets/fonts, and motion defaults (ease, durations, stagger) that match the mood.
 * Presets accept `style: 'tech'` (or a Style object) and pull every default from here.
 */
import type { EaseLike } from '../src/core/easing.ts';

export type Mood = 'luxury' | 'tech' | 'streetwear' | 'playful' | 'editorial' | 'brutalist' | 'minimal' | 'neon' | 'organic' | 'corporate';

export interface Palette {
  /** page background */
  bg: string;
  /** cards, bars, panels */
  surface: string;
  /** primary text on bg */
  text: string;
  /** secondary text on bg */
  muted: string;
  /** brand accent — use sparingly */
  accent: string;
  /** second accent for charts / gradients */
  accent2: string;
  /** text placed ON the accent colour */
  onAccent: string;
  /** hairlines, grid, dividers */
  line: string;
  /** categorical series for charts (accent first). Validated: lightness band, chroma floor, adjacent CVD ΔE ≥ 8, contrast ≥ 3:1 vs bg. */
  series: string[];
}

export interface Style {
  name: string;
  mood: Mood;
  description: string;
  palette: Palette;
  /** alternative light/dark version of the same mood */
  invert: Palette;
  fonts: { display: string; text: string; mono: string };
  weights: { display: number; text: number; bold: number };
  type: {
    /** display tracking as a fraction of font size (×size = px) */
    tracking: number;
    case: 'upper' | 'none';
    /** display line height */
    lineHeight: number;
  };
  motion: {
    /** entrance ease */
    enter: EaseLike;
    /** exit ease */
    exit: EaseLike;
    /** typical entrance duration (s) */
    duration: number;
    /** per-unit stagger (s) */
    each: number;
    /** 0 = still and calm, 1 = energetic (scales overshoot, blur, distance) */
    energy: number;
  };
}

const s = (x: Style) => x;

export const STYLES: Record<Mood, Style> = {
  luxury: s({
    name: 'Maison', mood: 'luxury',
    description: 'Black, warm ivory and restrained gold. High-contrast serif, wide tracking, slow confident motion.',
    palette: {
      bg: '#0b0a09', surface: '#16130f', text: '#f3ece0', muted: '#a39a8b', accent: '#c9a24a', accent2: '#e8d5a3', onAccent: '#0b0a09', line: '#2b261f',
      series: ['#b99239', '#007faa', '#d26b75', '#298646', '#8f80d8'],
    },
    invert: {
      bg: '#f4efe6', surface: '#ebe3d5', text: '#14110d', muted: '#6d6354', accent: '#9a7424', accent2: '#3a2f1e', onAccent: '#f4efe6', line: '#d8cdb9',
      series: ['#9b741c', '#0084af', '#d76f7a', '#2f8b4b', '#9384dd'],
    },
    fonts: { display: 'Cormorant Garamond', text: 'Inter', mono: 'JetBrains Mono' },
    weights: { display: 500, text: 400, bold: 600 },
    type: { tracking: 0.18, case: 'upper', lineHeight: 1.05 },
    motion: { enter: 'easeOutQuart', exit: 'easeInQuad', duration: 1.4, each: 0.06, energy: 0.2 },
  }),
  tech: s({
    name: 'Circuit', mood: 'tech',
    description: 'Deep navy, electric cyan and violet. Geometric grotesk + mono labels. Precise, snappy motion.',
    palette: {
      bg: '#070b14', surface: '#0e1626', text: '#e6edf7', muted: '#7d8aa3', accent: '#38e1ff', accent2: '#8b5cf6', onAccent: '#04101a', line: '#1b2740',
      series: ['#00adca', '#8b5cf6', '#00b589', '#bf9200', '#e464a8'],
    },
    invert: {
      bg: '#f3f6fb', surface: '#e5ebf5', text: '#0a1222', muted: '#5a6782', accent: '#0077ff', accent2: '#7c3aed', onAccent: '#ffffff', line: '#cfd8e7',
      series: ['#0077ff', '#059669', '#7c3aed', '#db2777', '#ca8a04'],
    },
    fonts: { display: 'Space Grotesk', text: 'Inter', mono: 'JetBrains Mono' },
    weights: { display: 700, text: 400, bold: 600 },
    type: { tracking: -0.02, case: 'none', lineHeight: 1.0 },
    motion: { enter: 'expoOut', exit: 'expoIn', duration: 0.7, each: 0.035, energy: 0.6 },
  }),
  streetwear: s({
    name: 'Drop', mood: 'streetwear',
    description: 'Off-black, safety orange and acid. Condensed heavy caps, tight stacks, hard cuts with punchy overshoot.',
    palette: {
      bg: '#0d0d0d', surface: '#1a1a1a', text: '#f5f5f0', muted: '#8f8f88', accent: '#ff5a1f', accent2: '#d4ff3a', onAccent: '#0d0d0d', line: '#2a2a2a',
      series: ['#fe591e', '#4a94db', '#588021', '#9b5295', '#00a7a1'],
    },
    invert: {
      bg: '#eeeee8', surface: '#e0e0d8', text: '#0d0d0d', muted: '#5c5c56', accent: '#e8430a', accent2: '#0d0d0d', onAccent: '#ffffff', line: '#c9c9c0',
      series: ['#e8430a', '#5c8427', '#4f98e0', '#a0579a', '#00aca5'],
    },
    fonts: { display: 'Anton', text: 'Archivo', mono: 'Space Mono' },
    weights: { display: 400, text: 500, bold: 800 },
    type: { tracking: 0.01, case: 'upper', lineHeight: 0.92 },
    motion: { enter: 'backOut', exit: 'easeInBack', duration: 0.45, each: 0.04, energy: 1 },
  }),
  playful: s({
    name: 'Pop', mood: 'playful',
    description: 'Cream, tomato, sky and sunflower. Rounded display type, bouncy springs and generous squash.',
    palette: {
      bg: '#fff7ea', surface: '#ffffff', text: '#1f1a3d', muted: '#6b648f', accent: '#ff4f5e', accent2: '#3fa7ff', onAccent: '#ffffff', line: '#f0e3cc',
      series: ['#ff4f5e', '#3fa7ff', '#dca400', '#2ec4a0', '#9b7bff'],
    },
    invert: {
      bg: '#1f1a3d', surface: '#2b2552', text: '#fff7ea', muted: '#b4acd8', accent: '#ff6b78', accent2: '#5cb8ff', onAccent: '#1f1a3d', line: '#3a3368',
      series: ['#f3606e', '#42a0e5', '#bd9114', '#00b38f', '#9c86e6'],
    },
    fonts: { display: 'Fredoka', text: 'Nunito', mono: 'Space Mono' },
    weights: { display: 600, text: 600, bold: 800 },
    type: { tracking: 0, case: 'none', lineHeight: 1.0 },
    motion: { enter: { stiffness: 260, damping: 14 }, exit: 'easeInBack', duration: 0.8, each: 0.05, energy: 0.9 },
  }),
  editorial: s({
    name: 'Folio', mood: 'editorial',
    description: 'Paper white, ink and a single vermilion. Didone headlines, italic accents, hairline rules, calm pacing.',
    palette: {
      bg: '#f6f3ee', surface: '#ffffff', text: '#141414', muted: '#6e6a64', accent: '#d6402b', accent2: '#141414', onAccent: '#ffffff', line: '#d9d3c9',
      series: ['#d6402b', '#2f79bf', '#37ac78', '#ac6008', '#ac7ccf'],
    },
    invert: {
      bg: '#121212', surface: '#1c1c1c', text: '#f1ede6', muted: '#9a958c', accent: '#ff6a4d', accent2: '#f1ede6', onAccent: '#121212', line: '#2e2e2e',
      series: ['#f66245', '#2a75ba', '#31a773', '#a75c00', '#a777ca'],
    },
    fonts: { display: 'Playfair Display', text: 'Inter', mono: 'JetBrains Mono' },
    weights: { display: 600, text: 400, bold: 600 },
    type: { tracking: -0.01, case: 'none', lineHeight: 1.02 },
    motion: { enter: 'easeOutQuint', exit: 'easeInCubic', duration: 1.0, each: 0.05, energy: 0.3 },
  }),
  brutalist: s({
    name: 'Slab', mood: 'brutalist',
    description: 'Raw white, black and signal blue. Heavy grotesk + mono, grids exposed, hard holds and instant cuts.',
    palette: {
      bg: '#efefef', surface: '#ffffff', text: '#000000', muted: '#555555', accent: '#1f3dff', accent2: '#ff2e2e', onAccent: '#ffffff', line: '#000000',
      series: ['#1f3dff', '#b6534e', '#66a758', '#7666bc', '#bd891c'],
    },
    invert: {
      bg: '#000000', surface: '#111111', text: '#ffffff', muted: '#9a9a9a', accent: '#4d66ff', accent2: '#ff4545', onAccent: '#ffffff', line: '#ffffff',
      series: ['#4d66ff', '#b14e49', '#61a253', '#7262b7', '#b88513'],
    },
    fonts: { display: 'Archivo Black', text: 'Space Mono', mono: 'Space Mono' },
    weights: { display: 400, text: 400, bold: 700 },
    type: { tracking: -0.03, case: 'upper', lineHeight: 0.9 },
    motion: { enter: 'easeOutCirc', exit: 'hold', duration: 0.35, each: 0.08, energy: 0.7 },
  }),
  minimal: s({
    name: 'Quiet', mood: 'minimal',
    description: 'Near-white, graphite and one soft blue. Inter everywhere, lots of air, gentle eases.',
    palette: {
      bg: '#fafafa', surface: '#ffffff', text: '#111214', muted: '#6b6f76', accent: '#2f6bff', accent2: '#111214', onAccent: '#ffffff', line: '#e6e7ea',
      series: ['#2f6bff', '#008c5b', '#bd891c', '#8262b6', '#d87263'],
    },
    invert: {
      bg: '#0c0d0f', surface: '#16181b', text: '#f2f3f5', muted: '#8b9099', accent: '#6b95ff', accent2: '#f2f3f5', onAccent: '#0c0d0f', line: '#24272c',
      series: ['#6992fc', '#008856', '#b88513', '#7e5db1', '#d26e5e'],
    },
    fonts: { display: 'Inter', text: 'Inter', mono: 'JetBrains Mono' },
    weights: { display: 600, text: 400, bold: 600 },
    type: { tracking: -0.035, case: 'none', lineHeight: 1.02 },
    motion: { enter: 'smooth', exit: 'easeInCubic', duration: 0.9, each: 0.04, energy: 0.25 },
  }),
  neon: s({
    name: 'Afterglow', mood: 'neon',
    description: 'Ink purple, hot magenta and cyan glow. Wide display, additive light, glitchy energy.',
    palette: {
      bg: '#0a0614', surface: '#150d26', text: '#f6f0ff', muted: '#9b8bbf', accent: '#ff2bd6', accent2: '#2bf0ff', onAccent: '#0a0614', line: '#2a1d45',
      series: ['#fb24d2', '#6daf00', '#00b0bf', '#d28600', '#8b5cff'],
    },
    invert: {
      bg: '#f7f2ff', surface: '#ece3ff', text: '#140a26', muted: '#6c5a91', accent: '#d1009f', accent2: '#0090a8', onAccent: '#ffffff', line: '#d9cbf5',
      series: ['#d1009f', '#5c8a00', '#0090a9', '#c26b00', '#6b3dff'],
    },
    fonts: { display: 'Unbounded', text: 'Space Grotesk', mono: 'JetBrains Mono' },
    weights: { display: 800, text: 500, bold: 700 },
    type: { tracking: 0.02, case: 'upper', lineHeight: 0.98 },
    motion: { enter: 'expoOut', exit: 'expoIn', duration: 0.6, each: 0.03, energy: 0.85 },
  }),
  organic: s({
    name: 'Grove', mood: 'organic',
    description: 'Oat, moss and terracotta. Soft-serif display with optical warmth, unhurried sine motion.',
    palette: {
      bg: '#f2ece1', surface: '#fbf7f0', text: '#22281f', muted: '#5f6355', accent: '#c4623a', accent2: '#4f6b45', onAccent: '#fbf7f0', line: '#ddd3c2',
      series: ['#c4623a', '#00739f', '#3f7a32', '#a64d6e', '#9a6d10'],
    },
    invert: {
      bg: '#1b1f18', surface: '#252a21', text: '#f2ece1', muted: '#a3a693', accent: '#e07b52', accent2: '#8fb383', onAccent: '#1b1f18', line: '#343a2f',
      series: ['#dd7950', '#007dae', '#448335', '#d16a7d', '#b88513'],
    },
    fonts: { display: 'Fraunces', text: 'DM Sans', mono: 'JetBrains Mono' },
    weights: { display: 500, text: 400, bold: 600 },
    type: { tracking: -0.015, case: 'none', lineHeight: 1.04 },
    motion: { enter: 'easeOutSine', exit: 'easeInSine', duration: 1.2, each: 0.06, energy: 0.25 },
  }),
  corporate: s({
    name: 'Ledger', mood: 'corporate',
    description: 'Midnight, white and a trustworthy teal. Clean grotesk, data-first layouts, crisp professional motion.',
    palette: {
      bg: '#0b1220', surface: '#121c2e', text: '#f1f5fb', muted: '#8a97ad', accent: '#14b8a6', accent2: '#60a5fa', onAccent: '#04121a', line: '#1f2a3f',
      series: ['#00b09f', '#569aee', '#d78200', '#9e82f0', '#e464a8'],
    },
    invert: {
      bg: '#ffffff', surface: '#f3f6fa', text: '#0b1220', muted: '#5b6880', accent: '#0d9488', accent2: '#2563eb', onAccent: '#ffffff', line: '#e2e8f0',
      series: ['#009588', '#2563eb', '#d97706', '#7c3aed', '#db2777'],
    },
    fonts: { display: 'DM Sans', text: 'Inter', mono: 'JetBrains Mono' },
    weights: { display: 700, text: 400, bold: 600 },
    type: { tracking: -0.025, case: 'none', lineHeight: 1.04 },
    motion: { enter: 'snappy', exit: 'easeInCubic', duration: 0.6, each: 0.04, energy: 0.45 },
  }),
};

export type StyleLike = Mood | Style | undefined;

/** Get a style by mood (default 'minimal'). Pass `{ inverted: true }` for its light/dark counterpart. */
export function style(s: StyleLike = 'minimal', o: { inverted?: boolean } = {}): Style {
  const base = typeof s === 'string' ? STYLES[s] : s ?? STYLES.minimal;
  if (!base) {
    const moods = Object.keys(STYLES).join(', ');
    throw Object.assign(new Error(`Unknown style "${s}". Moods: ${moods}`), { code: 'E_STYLE', hint: `use one of: ${moods}` });
  }
  const st = o.inverted ? { ...base, palette: base.invert, invert: base.palette } : base;
  return { ...st, palette: legibleOnAccent(st.palette) };
}

/** Text on an accent fill (buttons, pills) must pass 4.5:1: pick the best of the authored ink, white, bg and text. */
function legibleOnAccent<P extends { accent: string; onAccent: string; bg: string; text: string }>(p: P): P {
  const cands = [p.onAccent, '#ffffff', p.bg, p.text];
  const score = (c: string) => contrastRatio(parseColor(c), parseColor(p.accent));
  if (score(p.onAccent) >= 4.5) return p;
  return { ...p, onAccent: cands.sort((a, b) => score(b) - score(a))[0] };
}

/** Display text case per style. */
export function styled(text: string, st: Style) {
  return st.type.case === 'upper' ? text.toUpperCase() : text;
}

/** Summary used by `kinesis styles` and the MCP server. */
export function listStyles() {
  return Object.values(STYLES).map((x) => ({
    name: x.name, mood: x.mood, description: x.description,
    fonts: x.fonts, palette: x.palette, motion: { enter: typeof x.motion.enter === 'string' ? x.motion.enter : 'spring', duration: x.motion.duration, energy: x.motion.energy },
  }));
}

/** Every font family the styles use (vendored by scripts/vendor-fonts.mts). */
export const FONT_FAMILIES: { family: string; italic?: boolean }[] = (() => {
  const italic = new Set(['Cormorant Garamond', 'Playfair Display', 'Fraunces']);
  const fams = new Set<string>();
  for (const x of Object.values(STYLES)) for (const f of Object.values(x.fonts)) fams.add(f);
  return [...fams].map((family) => ({ family, italic: italic.has(family) }));
})();

export { brand, fitMark, ensureContrast, type BrandOptions, type BrandStyle } from './brand.ts';
