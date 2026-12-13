/**
 * Color: parsing, OKLab interpolation, and WCAG contrast.
 * Colors are stored as sRGB components in [0,1] plus alpha.
 */
export type RGBA = [number, number, number, number];
export type ColorLike = string | RGBA;

const NAMED: Record<string, string> = {
  black: '#000000', white: '#ffffff', red: '#ff0000', green: '#008000', blue: '#0000ff',
  transparent: '#00000000', gold: '#ffd700', gray: '#808080', grey: '#808080',
};

export class ColorError extends Error {
  code = 'E_COLOR';
}

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);

export function isColorString(s: unknown): s is string {
  return typeof s === 'string' && (/^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(s) || /^(rgba?|hsla?|oklch|oklab)\(/i.test(s) || s in NAMED);
}

export function parseColor(c: ColorLike): RGBA {
  if (Array.isArray(c)) return [c[0], c[1], c[2], c[3] ?? 1];
  let s = c.trim().toLowerCase();
  if (NAMED[s]) s = NAMED[s];
  if (s[0] === '#') {
    let h = s.slice(1);
    if (h.length === 3 || h.length === 4) h = [...h].map((x) => x + x).join('');
    if (h.length !== 6 && h.length !== 8) throw new ColorError(`Bad hex color "${c}"`);
    const n = (i: number) => parseInt(h.slice(i, i + 2), 16) / 255;
    return [n(0), n(2), n(4), h.length === 8 ? n(6) : 1];
  }
  const m = /^(rgba?|hsla?|oklch|oklab)\(([^)]*)\)$/.exec(s);
  if (!m) throw new ColorError(`Cannot parse color "${c}". Use '#rrggbb', 'rgb(...)', 'hsl(...)' or 'oklch(L C H)'.`);
  const parts = m[2].split(/[\s,/]+/).filter(Boolean);
  const num = (p: string, scale: number) => (p.endsWith('%') ? parseFloat(p) / 100 : parseFloat(p) / scale);
  const alpha = parts[3] != null ? num(parts[3], 1) : 1;
  switch (m[1]) {
    case 'rgb': case 'rgba':
      return [num(parts[0], 255), num(parts[1], 255), num(parts[2], 255), alpha];
    case 'hsl': case 'hsla': {
      const h = parseFloat(parts[0]) / 360, sat = num(parts[1], 100), l = num(parts[2], 100);
      const [r, g, b] = hslToRgb(h, sat, l);
      return [r, g, b, alpha];
    }
    case 'oklch': {
      const L = num(parts[0], 1), C = parseFloat(parts[1]), H = (parseFloat(parts[2]) * Math.PI) / 180;
      const [r, g, b] = oklabToSrgb([L, C * Math.cos(H), C * Math.sin(H)]);
      return [clamp01(r), clamp01(g), clamp01(b), alpha];
    }
    case 'oklab': {
      const [r, g, b] = oklabToSrgb([num(parts[0], 1), parseFloat(parts[1]), parseFloat(parts[2])]);
      return [clamp01(r), clamp01(g), clamp01(b), alpha];
    }
  }
  throw new ColorError(`Cannot parse color "${c}"`);
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  if (s === 0) return [l, l, l];
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
  const f = (t: number) => {
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  return [f(h + 1 / 3), f(h), f(h - 1 / 3)];
}

const toLin = (c: number) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
const toGam = (c: number) => (c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(Math.max(c, 0), 1 / 2.4) - 0.055);

export function srgbToOklab([r, g, b]: number[]): [number, number, number] {
  const R = toLin(r), G = toLin(g), B = toLin(b);
  const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B);
  const m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B);
  const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

export function oklabToSrgb([L, a, b]: number[]): [number, number, number] {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    toGam(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    toGam(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    toGam(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
  ];
}

/** Perceptual interpolation in OKLab (alpha interpolated linearly). */
export function mixColor(a: ColorLike, b: ColorLike, t: number): RGBA {
  const A = parseColor(a), B = parseColor(b);
  // transparent endpoints borrow the other color's hue so fades don't go grey
  const la = srgbToOklab(A[3] === 0 ? B : A), lb = srgbToOklab(B[3] === 0 ? A : B);
  const L = la[0] + (lb[0] - la[0]) * t, aa = la[1] + (lb[1] - la[1]) * t, bb = la[2] + (lb[2] - la[2]) * t;
  const [r, g, bl] = oklabToSrgb([L, aa, bb]);
  return [clamp01(r), clamp01(g), clamp01(bl), clamp01(A[3] + (B[3] - A[3]) * t)];
}

export function toCss(c: ColorLike): string {
  const [r, g, b, a] = parseColor(c);
  const R = Math.round(r * 255), G = Math.round(g * 255), B = Math.round(b * 255);
  return a >= 1 ? `rgb(${R},${G},${B})` : `rgba(${R},${G},${B},${+a.toFixed(4)})`;
}

export function toHex(c: ColorLike): string {
  const [r, g, b] = parseColor(c);
  return '#' + [r, g, b].map((x) => Math.round(x * 255).toString(16).padStart(2, '0')).join('');
}

/** WCAG relative luminance. */
export function luminance(c: ColorLike): number {
  const [r, g, b] = parseColor(c);
  return 0.2126 * toLin(r) + 0.7152 * toLin(g) + 0.0722 * toLin(b);
}

/** WCAG contrast ratio between two opaque colors (1..21). */
export function contrastRatio(a: ColorLike, b: ColorLike): number {
  const la = luminance(a), lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** Adjust lightness in OKLab, amount in [-1,1]. */
export function lighten(c: ColorLike, amount: number): string {
  const [r, g, b, a] = parseColor(c);
  const lab = srgbToOklab([r, g, b]);
  lab[0] = clamp01(lab[0] + amount);
  const [R, G, B] = oklabToSrgb(lab);
  return toCss([clamp01(R), clamp01(G), clamp01(B), a]);
}

export function withAlpha(c: ColorLike, alpha: number): string {
  const [r, g, b] = parseColor(c);
  return toCss([r, g, b, alpha]);
}
