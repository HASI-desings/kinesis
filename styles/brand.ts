/**
 * Brand kit: turn a logo, brand colours and fonts into a complete Style every preset understands.
 *
 *   const acme = brand({ name: 'ACME', colors: { primary: '#ff4f00', secondary: '#1b1b1b' },
 *                        fonts: { display: 'Archivo Black', text: 'Inter' }, logo: { path: 'M…' }, mood: 'streetwear' });
 *   logoDraw(c, { style: acme });            // mark, name, palette, fonts and motion all from the brand
 *   lowerThirdBar(c, { style: acme, name: 'Jane Doe', title: 'Founder' });
 *
 * Colours you give are kept exactly. Everything else (surfaces, muted text, lines, chart series,
 * text on the accent) is derived from them and checked for WCAG contrast.
 */
import { contrastRatio, mixColor, parseColor, toHex } from '../src/core/color.ts';
import { KinesisError } from '../src/core/errors.ts';
import { parseSvgPath, pathBounds, transformPath, toSvgPath } from '../src/core/path.ts';
import { STYLES, style, type Mood, type Palette, type Style } from './index.ts';

export interface BrandOptions {
  name: string;
  colors: { primary: string; secondary?: string; background?: string; text?: string; surface?: string; series?: string[] };
  /** family names (Google Fonts or vendored) or { family, src } for a local font file */
  fonts?: { display?: string | FontFile; text?: string | FontFile; mono?: string | FontFile };
  /** SVG path data for the mark (any viewBox; it is fitted to presets' 200×200 box) or a logo file */
  logo?: { path?: string; src?: string };
  tagline?: string;
  /** motion personality + fallbacks for anything not given */
  mood?: Mood;
  /** 'dark' | 'light' page, default: from background, else the mood's */
  theme?: 'dark' | 'light';
}
export interface FontFile { family: string; src: string; weight?: number }

export interface BrandStyle extends Style {
  brand: { name: string; tagline?: string; logo?: { path?: string; src?: string }; fontFiles: FontFile[] };
}

const cr = (a: string, b: string) => contrastRatio(parseColor(a), parseColor(b));
const hex = (c: string) => toHex(parseColor(c));
const lum = (c: string) => { const [r, g, b] = parseColor(c); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };

/** Move `c` toward `toward` until it reaches `need`:1 against `on` (keeps hue as long as possible). */
export function ensureContrast(c: string, on: string, need: number, toward?: string) {
  const t = toward ?? (lum(on) > 0.4 ? '#000000' : '#ffffff');
  for (let k = 0; k <= 20; k++) { const x = hex(toHex(mixColor(c, t, k / 20))); if (cr(x, on) >= need) return x; }
  return t;
}

function familyOf(f: string | FontFile | undefined) { return typeof f === 'string' ? f : f?.family; }

export function brand(o: BrandOptions): BrandStyle {
  if (!o?.colors?.primary) throw new KinesisError('E_BRAND', 'brand() needs colors.primary', { hint: "brand({ name: 'ACME', colors: { primary: '#ff4f00' } })" });
  const base = STYLES[o.mood ?? 'minimal'];
  if (!base) throw new KinesisError('E_BRAND', `Unknown mood "${o.mood}"`, { hint: `one of ${Object.keys(STYLES).join(', ')}` });
  const primary = hex(o.colors.primary);
  const dark = o.theme ? o.theme === 'dark' : o.colors.background ? lum(o.colors.background) < 0.4 : lum(base.palette.bg) < 0.4;

  const mk = (isDark: boolean, given: boolean): Palette => {
    const mp = isDark === lum(base.palette.bg) < 0.4 ? base.palette : base.invert;
    const bg = given && o.colors.background ? hex(o.colors.background) : hex(toHex(mixColor(mp.bg, primary, 0.04)));
    const text = given && o.colors.text ? hex(o.colors.text) : ensureContrast(isDark ? '#f5f5f4' : '#111111', bg, 7);
    const accent = primary;
    // a secondary that is too close to the page reads as nothing; push it until it is a visible colour
    const accent2 = o.colors.secondary && cr(o.colors.secondary, bg) >= 1.6 ? hex(o.colors.secondary) : ensureContrast(hex(toHex(mixColor(primary, text, 0.45))), bg, 3);
    const muted = ensureContrast(hex(toHex(mixColor(text, bg, 0.42))), bg, 4.6, text);
    const surface = given && o.colors.surface ? hex(o.colors.surface) : hex(toHex(mixColor(bg, text, isDark ? 0.07 : 0.05)));
    const line = hex(toHex(mixColor(bg, text, isDark ? 0.16 : 0.13)));
    const series = o.colors.series ?? [ensureContrast(accent, bg, 3), ...mp.series.slice(1).map((s) => ensureContrast(s, bg, 3))];
    const onAccent = [text, bg, '#ffffff', '#000000'].sort((a, b) => cr(b, accent) - cr(a, accent))[0];
    return { bg, surface, text, muted, accent, accent2, onAccent, line, series };
  };
  const palette = mk(dark, true), invert = mk(!dark, false);
  const fontFiles = (['display', 'text', 'mono'] as const).map((k) => o.fonts?.[k]).filter((f): f is FontFile => typeof f === 'object' && !!f?.src);
  const st: BrandStyle = {
    ...base,
    name: o.name, description: `${o.name} brand kit (${base.mood} motion)`,
    palette, invert,
    fonts: { display: familyOf(o.fonts?.display) ?? base.fonts.display, text: familyOf(o.fonts?.text) ?? base.fonts.text, mono: familyOf(o.fonts?.mono) ?? base.fonts.mono },
    brand: { name: o.name, tagline: o.tagline, logo: o.logo?.path ? { ...o.logo, path: fitMark(o.logo.path) } : o.logo, fontFiles },
  };
  return style(st) as BrandStyle;
}

/** Fit arbitrary SVG path data (any viewBox, any commands) into the presets' centred 200×200 mark box. */
export function fitMark(d: string, box = 200): string {
  const p = parseSvgPath(d);
  const b = pathBounds(p);
  if (!Number.isFinite(b.w) || Math.max(b.w, b.h) <= 0) throw new KinesisError('E_BRAND', 'logo.path has no drawable area', { hint: 'Pass the d attribute of your logo <path>.' });
  const s = (box * 0.9) / Math.max(b.w, b.h);
  return toSvgPath(transformPath(p, [s, 0, 0, s, -(b.x + b.w / 2) * s, -(b.y + b.h / 2) * s]));
}
