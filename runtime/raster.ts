/**
 * Canvas2D rasterization of layer content in LAYER SPACE.
 *
 * Each rasterizer returns a Raster: a canvas plus the layer-space rectangle it covers, the layer's
 * content box (used for named anchors like 'center') and the tight ink bounds (used by inspect/lint).
 * `s` is the raster scale (canvas px per layer unit) chosen by the compositor so content stays crisp
 * when scaled up or rendered at draft resolution.
 */
import { pathBounds, toSvgPath, rectPath, ellipsePath, polygonPath, starPath, parseSvgPath, trimPath, roundCorners, offsetPath, wigglePath, pointAt, pathLength, type Path } from '../src/core/path.ts';
import { noise2, rng as mkRng, hashFloat } from '../src/core/noise.ts';
import { toCss, mixColor, parseColor } from '../src/core/color.ts';
import { glyphState } from '../src/core/text.ts';
import { isPath } from '../src/core/path.ts';
import { interpolate } from '../src/core/property.ts';

export type Rect = [number, number, number, number];

export interface Raster {
  canvas: HTMLCanvasElement | OffscreenCanvas | ImageBitmap | HTMLImageElement;
  rect: Rect;
  contentBox: Rect;
  ink: Rect;
  /** extra info for inspect/lint */
  meta?: Record<string, any>;
}

export interface Assets {
  /** Node-prepared effect data (e.g. extra('lut', 'grade.cube')) */
  extra?(kind: string, key: string): any;
  image(src: string): HTMLImageElement | ImageBitmap | undefined;
  video(src: string, time: number, loop?: boolean): HTMLImageElement | ImageBitmap | undefined;
  svg(key: string): HTMLImageElement | undefined;
}

const MAX_CANVAS = 8192;

function makeCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.min(MAX_CANVAS, Math.ceil(w)));
  c.height = Math.max(1, Math.min(MAX_CANVAS, Math.ceil(h)));
  return c;
}

/** Allocate a canvas covering layer-space rect r at scale s, with a 2D context transformed to layer space. */
function canvasFor(r: Rect, s: number) {
  // clamp scale so the canvas fits in max size
  const fit = Math.min(1, MAX_CANVAS / Math.max(1, r[2] * s), MAX_CANVAS / Math.max(1, r[3] * s));
  s *= fit;
  const c = makeCanvas(r[2] * s, r[3] * s);
  const ctx = c.getContext('2d', { willReadFrequently: false })!;
  ctx.setTransform(s, 0, 0, s, -r[0] * s, -r[1] * s);
  // exact layer-space rect covered by the (integer-sized) canvas
  const rect: Rect = [r[0], r[1], c.width / s, c.height / s];
  return { c, ctx, rect, s };
}

const unionRect = (a: Rect | null, b: Rect): Rect => {
  if (!a) return b;
  const x0 = Math.min(a[0], b[0]), y0 = Math.min(a[1], b[1]);
  return [x0, y0, Math.max(a[0] + a[2], b[0] + b[2]) - x0, Math.max(a[1] + a[3], b[1] + b[3]) - y0];
};
const padRect = (r: Rect, p: number): Rect => [r[0] - p, r[1] - p, r[2] + 2 * p, r[3] + 2 * p];
const emptyRaster = (): Raster => ({ canvas: makeCanvas(1, 1), rect: [0, 0, 1, 1], contentBox: [0, 0, 0, 0], ink: [0, 0, 0, 0] });

// ------------------------------------------------------------------ paint
function paint(ctx: CanvasRenderingContext2D, p: any): string | CanvasGradient | null {
  if (p == null || p === 'none') return null;
  if (typeof p === 'string') return toCss(p);
  if (p.kind === 'gradient') {
    const g = p.type === 'radial'
      ? ctx.createRadialGradient(p.from[0], p.from[1], 0, p.from[0], p.from[1], Math.hypot(p.to[0] - p.from[0], p.to[1] - p.from[1]))
      : ctx.createLinearGradient(p.from[0], p.from[1], p.to[0], p.to[1]);
    // add intermediate OKLab stops so gradients look perceptual, not muddy
    const stops: [number, string][] = p.stops;
    for (let k = 0; k < stops.length; k++) {
      g.addColorStop(Math.max(0, Math.min(1, stops[k][0])), toCss(stops[k][1]));
      if (k < stops.length - 1) {
        for (let j = 1; j < 4; j++) {
          const t = j / 4;
          g.addColorStop(Math.max(0, Math.min(1, stops[k][0] + (stops[k + 1][0] - stops[k][0]) * t)), toCss(mixColor(stops[k][1], stops[k + 1][1], t)));
        }
      }
    }
    return g;
  }
  return null;
}

// ------------------------------------------------------------------ solid
export function rasterSolid(c: { color: string; width: number; height: number }, full: boolean, s: number): Raster {
  const box: Rect = [0, 0, c.width, c.height];
  if (!full) {
    // a tiny canvas stretched over the full rect — exact for flat color and far cheaper
    const cv = makeCanvas(4, 4);
    const ctx = cv.getContext('2d')!;
    ctx.fillStyle = toCss(c.color);
    ctx.fillRect(0, 0, 4, 4);
    return { canvas: cv, rect: box, contentBox: box, ink: box, meta: { stretched: true, color: c.color } };
  }
  const { c: cv, ctx, rect } = canvasFor(box, s);
  ctx.fillStyle = toCss(c.color);
  ctx.fillRect(0, 0, c.width, c.height);
  return { canvas: cv, rect, contentBox: box, ink: box, meta: { color: c.color } };
}

// ------------------------------------------------------------------ shapes
interface DrawOp {
  path: Path;
  m: DOMMatrix;
  item: any;
  alpha: number;
}

function itemMatrix(it: any): DOMMatrix {
  const m = new DOMMatrix();
  const pos = it.position ?? [0, 0];
  const anc = it.anchor ?? [0, 0];
  const sc = it.scale == null ? [1, 1] : typeof it.scale === 'number' ? [it.scale, it.scale] : it.scale;
  m.translateSelf(pos[0], pos[1]);
  if (it.rotation) m.rotateSelf(it.rotation);
  m.scaleSelf(sc[0], sc[1] ?? sc[0]);
  m.translateSelf(-anc[0], -anc[1]);
  return m;
}

function geometry(it: any, frame: number, fps: number): Path | null {
  let p: Path | null = null;
  switch (it.kind) {
    case 'rect': p = rectPath(it.size[0], it.size[1], it.radius ?? 0); break;
    case 'ellipse': p = ellipsePath(it.size[0], it.size[1]); break;
    case 'polygon': p = polygonPath(Math.max(3, Math.round(it.points)), it.radius, it.roundness ?? 0); break;
    case 'star': p = starPath(Math.max(2, Math.round(it.points)), it.outerRadius, it.innerRadius, it.roundness ?? 0); break;
    case 'path': { const q: Path = isPath(it.d) ? it.d : parseSvgPath(String(it.d)); p = it.closed ? { kind: 'path', contours: q.contours.map((c) => ({ ...c, closed: true })) } : q; break; }
    default: return null;
  }
  return modifyPath(p!, it, frame, fps);
}

function modifyPath(p: Path, it: any, frame: number, fps: number): Path {
  if (it.roundCorners) p = roundCorners(p, it.roundCorners);
  if (it.offsetPath) p = offsetPath(p, it.offsetPath);
  if (it.wigglePath && it.wigglePath.size) {
    const w = it.wigglePath;
    p = wigglePath(p, w.size, w.detail ?? 6, (frame / fps) * (w.speed ?? 2), w.seed ?? 1, noise2 as any);
  }
  if (it.trim) {
    const t = it.trim;
    p = trimPath(p, t.start ?? 0, t.end ?? 1, t.offset ?? 0, t.mode ?? 'simultaneous');
  }
  return p;
}

function collectOps(items: any[], parent: DOMMatrix, alpha: number, frame: number, fps: number, out: DrawOp[], inherited: any = {}) {
  for (const raw of items ?? []) {
    if (!raw) continue;
    // group style props cascade to children (like AE groups' fill/stroke/trim applying to contents)
    const it = { ...inheritStyle(inherited), ...stripUndefined(raw) };
    const reps = it.repeater ? Math.max(0, Math.floor(it.repeater.copies ?? 1)) : 1;
    const base = parent.multiply(itemMatrix(it));
    const op = it.opacity ?? 1;
    for (let r = 0; r < reps; r++) {
      let m = base;
      let a = alpha * op;
      if (it.repeater) {
        const R = it.repeater;
        const k = r + (R.offset ?? 0);
        const rm = new DOMMatrix();
        const rp = R.position ?? [0, 0], ra = R.anchor ?? [0, 0];
        const rs = R.scale == null ? [1, 1] : typeof R.scale === 'number' ? [R.scale, R.scale] : R.scale;
        // cumulative transform applied k times
        for (let j = 0; j < Math.abs(k); j++) {
          const step = new DOMMatrix().translateSelf(rp[0] + ra[0], rp[1] + ra[1]).rotateSelf(R.rotation ?? 0).scaleSelf(rs[0], rs[1] ?? rs[0]).translateSelf(-ra[0], -ra[1]);
          rm.multiplySelf(k < 0 ? step.inverse() : step);
        }
        m = parent.multiply(rm).multiply(itemMatrix(it));
        const so = R.startOpacity ?? 1, eo = R.endOpacity ?? 1;
        a *= reps > 1 ? so + (eo - so) * (r / (reps - 1)) : so;
      }
      if (it.kind === 'group') collectOps(it.items, m, a, frame, fps, out, styleOf(it));
      else {
        const g = geometry(it, frame, fps);
        if (g && g.contours.length) out.push({ path: g, m, item: it, alpha: a });
      }
    }
  }
}

const STYLE_KEYS = ['fill', 'stroke', 'strokeWidth', 'lineCap', 'lineJoin', 'dash', 'dashOffset', 'fillOpacity', 'strokeOpacity', 'trim', 'roundCorners', 'offsetPath', 'wigglePath', 'blur', 'fillRule'];
function styleOf(it: any) {
  const o: any = {};
  for (const k of STYLE_KEYS) if (it[k] !== undefined) o[k] = it[k];
  return o;
}
function inheritStyle(s: any) {
  return s;
}
function stripUndefined(o: any) {
  const r: any = {};
  for (const k of Object.keys(o)) if (o[k] !== undefined) r[k] = o[k];
  return r;
}

function transformedBounds(p: Path, m: DOMMatrix): Rect {
  const b = pathBounds(p);
  const pts = [[b.x, b.y], [b.x + b.w, b.y], [b.x, b.y + b.h], [b.x + b.w, b.y + b.h]].map(([x, y]) => m.transformPoint({ x, y }));
  const xs = pts.map((q) => q.x), ys = pts.map((q) => q.y);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)];
}

export function rasterShape(content: any, s: number): Raster {
  const ops: DrawOp[] = [];
  collectOps(content.shapes ?? [], new DOMMatrix(), 1, content.frame ?? 0, content.fps ?? 30, ops);
  if (!ops.length) return emptyRaster();
  let ink: Rect | null = null;
  for (const op of ops) {
    const sw = op.item.stroke ? (op.item.strokeWidth ?? 2) : 0;
    const scl = Math.hypot(op.m.a, op.m.b);
    ink = unionRect(ink, padRect(transformedBounds(op.path, op.m), (sw / 2 + (op.item.lineJoin === 'miter' ? sw : 0)) * scl + (op.item.blur ?? 0) * 2.5));
  }
  const area = padRect(ink!, 2);
  const { c, ctx, rect } = canvasFor(area, s);
  const base = ctx.getTransform();
  for (const op of ops) {
    const it = op.item;
    const p2d = new Path2D(toSvgPath(op.path, 3));
    ctx.save();
    ctx.setTransform(base.multiply(op.m));
    if (it.blend && it.blend !== 'normal') ctx.globalCompositeOperation = canvasBlend(it.blend);
    if (it.blur) ctx.filter = `blur(${it.blur * s}px)`;
    const fill = paint(ctx, it.fill === undefined ? (it.stroke ? null : '#ffffff') : it.fill);
    if (fill) {
      ctx.globalAlpha = op.alpha * (it.fillOpacity ?? 1);
      ctx.fillStyle = fill;
      ctx.fill(p2d, it.fillRule ?? 'nonzero');
    }
    const stroke = paint(ctx, it.stroke);
    if (stroke && (it.strokeWidth ?? 2) > 0) {
      ctx.globalAlpha = op.alpha * (it.strokeOpacity ?? 1);
      ctx.strokeStyle = stroke;
      ctx.lineWidth = it.strokeWidth ?? 2;
      ctx.lineCap = it.lineCap ?? 'round';
      ctx.lineJoin = it.lineJoin ?? 'round';
      if (it.dash) ctx.setLineDash(it.dash);
      if (it.dashOffset) ctx.lineDashOffset = it.dashOffset;
      ctx.stroke(p2d);
    }
    ctx.restore();
  }
  return { canvas: c, rect, contentBox: ink!, ink: ink!, meta: { fill: firstFill(ops) } };
}

function firstFill(ops: DrawOp[]) {
  for (const o of ops) if (typeof o.item.fill === 'string') return o.item.fill;
}

export function canvasBlend(b: string): GlobalCompositeOperation {
  const map: Record<string, GlobalCompositeOperation> = {
    add: 'lighter', multiply: 'multiply', screen: 'screen', overlay: 'overlay', darken: 'darken', lighten: 'lighten',
    colorDodge: 'color-dodge', colorBurn: 'color-burn', hardLight: 'hard-light', softLight: 'soft-light', difference: 'difference',
    exclusion: 'exclusion', hue: 'hue', saturation: 'saturation', color: 'color', luminosity: 'luminosity',
  };
  return map[b] ?? 'source-over';
}

// ------------------------------------------------------------------ text
export interface Glyph { ch: string; x: number; y: number; w: number; line: number; word: number; charIndex: number; glyphIndex: number }
export interface TextLayout { glyphs: Glyph[]; lines: { text: string; width: number; y: number }[]; width: number; height: number; size: number; ascent: number; descent: number; font: string; lineHeight: number }

const layoutCache = new Map<string, TextLayout>();
let measureCtx: CanvasRenderingContext2D | null = null;
function mctx() {
  return (measureCtx ??= makeCanvas(8, 8).getContext('2d')!);
}

/** CSS font-stretch keywords (the only form canvas font shorthand accepts) and their % widths */
const STRETCH: [number, string][] = [[50, 'ultra-condensed'], [62.5, 'extra-condensed'], [75, 'condensed'], [87.5, 'semi-condensed'], [100, ''], [112.5, 'semi-expanded'], [125, 'expanded'], [150, 'extra-expanded'], [200, 'ultra-expanded']];
export function stretchKeyword(pct: number | undefined) {
  if (pct == null || pct === 100) return '';
  let best = STRETCH[0];
  for (const s of STRETCH) if (Math.abs(s[0] - pct) < Math.abs(best[0] - pct)) best = s;
  return best[1];
}

export function fontString(c: any, size: number) {
  const fam = c.font ?? 'Inter';
  const st = stretchKeyword(c.stretch);
  return `${c.italic ? 'italic ' : ''}${c.weight ?? 400} ${st ? st + ' ' : ''}${size}px "${fam}", "Inter", system-ui, sans-serif`;
}

export function layoutText(c: any): TextLayout {
  let text = String(c.text ?? '');
  if (c.case === 'upper') text = text.toUpperCase();
  else if (c.case === 'lower') text = text.toLowerCase();
  const key = JSON.stringify([text, c.font, c.weight, c.stretch, c.italic, c.size, c.tracking, c.lineHeight, c.align, c.box, c.fit, c.features]);
  const hit = layoutCache.get(key);
  if (hit) return hit;
  let size = c.size ?? 72;
  let L = doLayout(text, c, size);
  if (c.fit) {
    // shrink to fit [w,h] (binary search)
    const [fw, fh] = c.fit;
    if (L.width > fw || L.height > fh) {
      let lo = 4, hi = size;
      for (let k = 0; k < 14; k++) {
        const mid = (lo + hi) / 2;
        const t = doLayout(text, c, mid);
        if (t.width <= fw && t.height <= fh) lo = mid; else hi = mid;
      }
      size = lo;
      L = doLayout(text, c, size);
    }
  }
  if (layoutCache.size > 500) layoutCache.clear();
  layoutCache.set(key, L);
  return L;
}

function doLayout(text: string, c: any, size: number): TextLayout {
  const ctx = mctx();
  const font = fontString(c, size);
  ctx.font = font;
  try { (ctx as any).fontKerning = 'normal'; } catch { /* older browsers */ }
  const tracking = c.tracking ?? 0;
  const lh = (c.lineHeight ?? 1.15) * size;
  const measure = (s: string) => ctx.measureText(s).width + Math.max(0, [...s].length - 1) * tracking;
  // wrap
  const paras = text.split('\n');
  const lines: string[] = [];
  for (const para of paras) {
    if (!c.box) { lines.push(para); continue; }
    const words = para.split(/(\s+)/);
    let cur = '';
    for (const w of words) {
      const tryLine = cur + w;
      if (cur.trim() && measure(tryLine.trimEnd()) > c.box) {
        lines.push(cur.trimEnd());
        cur = w.trimStart();
      } else cur = tryLine;
    }
    lines.push(cur.trimEnd());
  }
  const m = ctx.measureText('Hg');
  const ascent = m.fontBoundingBoxAscent ?? size * 0.8;
  const descent = m.fontBoundingBoxDescent ?? size * 0.2;
  const widths = lines.map(measure);
  const blockW = c.box ?? Math.max(0, ...widths);
  const glyphs: Glyph[] = [];
  let glyphIndex = 0, charIndex = 0, word = 0;
  const outLines: TextLayout['lines'] = [];
  lines.forEach((line, li) => {
    const lw = widths[li];
    const x0 = c.align === 'left' ? 0 : c.align === 'right' ? blockW - lw : (blockW - lw) / 2;
    const baseline = li * lh + (lh - (ascent + descent)) / 2 + ascent;
    outLines.push({ text: line, width: lw, y: baseline });
    const chars = [...line];
    let prefix = '';
    let inWord = false;
    chars.forEach((ch, k) => {
      const x = x0 + (k === 0 ? 0 : ctx.measureText(prefix).width + k * tracking);
      prefix += ch;
      const w = ctx.measureText(ch).width;
      const space = /\s/.test(ch);
      if (!space && !inWord) inWord = true;
      if (space && inWord) { inWord = false; word++; }
      glyphs.push({ ch, x, y: baseline, w, line: li, word, charIndex: space ? -1 : charIndex, glyphIndex: glyphIndex++ });
      if (!space) charIndex++;
    });
    if (inWord) word++;
  });
  return { glyphs, lines: outLines, width: blockW, height: lines.length * lh, size, ascent, descent, font, lineHeight: lh };
}

const glyphCache = new Map<string, [number, number, number, number]>();
/** [left, right, ascent, descent] of a glyph drawn centre-aligned on the baseline. */
function glyphBox(font: string, ch: string): [number, number, number, number] {
  const k = font + '|' + ch;
  let b = glyphCache.get(k);
  if (!b) {
    const ctx = mctx();
    ctx.font = font;
    ctx.textAlign = 'center';
    const m = ctx.measureText(ch);
    b = [m.actualBoundingBoxLeft, m.actualBoundingBoxRight, m.actualBoundingBoxAscent, m.actualBoundingBoxDescent];
    if (glyphCache.size > 20000) glyphCache.clear();
    glyphCache.set(k, b);
  }
  return b;
}

export function rasterText(c: any, s: number): Raster {
  const L = layoutText(c);
  const size = L.size;
  const box: Rect = [0, 0, L.width, L.height];
  const timeSec = (c.frame ?? 0) / (c.fps ?? 30);
  const anims = c.animators ?? [];
  const nChars = L.glyphs.filter((g) => g.charIndex >= 0).length;
  const nWords = L.glyphs.length ? Math.max(...L.glyphs.map((g) => g.word)) + 1 : 0;
  const nLines = L.lines.length;
  const maxChars = c.maxChars;
  // text on path
  let onPath: { contour: any; len: number } | null = null;
  if (c.path) {
    const p: Path = isPath(c.path) ? c.path : parseSvgPath(String(c.path));
    if (p.contours.length) onPath = { contour: p.contours[0], len: pathLength({ kind: 'path', contours: [p.contours[0]] }) };
  }
  type G = { g: Glyph; st: ReturnType<typeof glyphState>; cx: number; cy: number; angle: number };
  const placed: G[] = [];
  let ink: Rect | null = null;
  for (const g of L.glyphs) {
    if (g.ch === ' ' || g.ch === '\t') continue;
    const st = anims.length
      ? glyphState(anims, g.ch, { char: { index: Math.max(0, g.charIndex), count: Math.max(1, nChars) }, word: { index: g.word, count: Math.max(1, nWords) }, line: { index: g.line, count: nLines } }, g.glyphIndex, timeSec, c.fps ?? 30)
      : { opacity: 1, x: 0, y: 0, z: 0, scale: 1, rotation: 0, skew: 0, blur: 0, tracking: 0, colorMix: 0, char: g.ch } as ReturnType<typeof glyphState>;
    if (maxChars != null && g.charIndex >= 0) {
      const vis = Math.max(0, Math.min(1, maxChars - g.charIndex));
      st.opacity *= vis;
    }
    if (st.opacity <= 0.001) continue;
    // tracking offsets accumulate along the line (AE behaviour)
    const trackShift = st.tracking * (g.charIndex >= 0 ? g.charIndex - (L.glyphs.find((q) => q.line === g.line && q.charIndex >= 0)?.charIndex ?? 0) : 0);
    let cx = g.x + g.w / 2 + st.x + trackShift, cy = g.y + st.y, angle = 0;
    if (onPath) {
      const u = ((c.pathOffset ?? 0) * onPath.len + g.x + g.w / 2) / onPath.len;
      const pt = pointAt(onPath.contour, u);
      cx = pt.p[0] + st.x;
      cy = pt.p[1] + st.y;
      angle = pt.angle;
    }
    placed.push({ g, st, cx, cy, angle });
    // tight ink: the glyph's real outline box (centre-aligned, as drawn), scaled about its optical centre
    const gb = glyphBox(L.font, st.char);
    const pad = st.blur * 2.5 + (c.strokeWidth ?? 0) / 2 + 1;
    const oy = -L.ascent * 0.35, sc = st.scale;
    let bx: Rect = [cx - gb[0] * sc, cy + oy + (-gb[2] - oy) * sc, (gb[0] + gb[1]) * sc, (gb[2] + gb[3]) * sc];
    if (angle || st.rotation || st.skew) {
      // rotated / skewed glyphs: use the circumscribed square of the box (conservative but bounded)
      const ccx = bx[0] + bx[2] / 2, ccy = bx[1] + bx[3] / 2, rr = Math.hypot(bx[2], bx[3]) / 2;
      bx = [ccx - rr, ccy - rr, 2 * rr, 2 * rr];
    }
    ink = unionRect(ink, [bx[0] - pad, bx[1] - pad, bx[2] + 2 * pad, bx[3] + 2 * pad]);
  }
  const shadowPad = c.shadow ? c.shadow.blur * 2 + Math.hypot(...(c.shadow.offset ?? [0, 0])) : 0;
  const area = padRect(onPath && ink ? ink : unionRect(ink, box), 4 + shadowPad);
  const { c: cv, ctx, rect } = canvasFor(area, s);
  ctx.font = L.font;
  try { (ctx as any).fontKerning = 'normal'; } catch { /* */ }
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'center';
  const baseFill = c.color ?? '#ffffff';
  const fillPaint = typeof baseFill === 'object' ? paint(ctx, baseFill) : null;
  if (c.shadow) {
    ctx.shadowColor = toCss(c.shadow.color);
    ctx.shadowBlur = c.shadow.blur * s;
    ctx.shadowOffsetX = (c.shadow.offset?.[0] ?? 0) * s;
    ctx.shadowOffsetY = (c.shadow.offset?.[1] ?? 0) * s;
  }
  const base = ctx.getTransform();
  for (const p of placed) {
    const { st } = p;
    ctx.save();
    ctx.setTransform(base);
    ctx.translate(p.cx, p.cy);
    if (p.angle) ctx.rotate(p.angle);
    if (st.rotation) ctx.rotate((st.rotation * Math.PI) / 180);
    if (st.skew) ctx.transform(1, 0, Math.tan((-st.skew * Math.PI) / 180), 1, 0, 0);
    if (st.scale !== 1) {
      // scale around the glyph's optical center, not the baseline
      const oy = -L.ascent * 0.35;
      ctx.translate(0, oy);
      ctx.scale(st.scale, st.scale);
      ctx.translate(0, -oy);
    }
    ctx.globalAlpha = Math.max(0, Math.min(1, st.opacity));
    if (st.blur > 0.05) ctx.filter = `blur(${st.blur * s}px)`;
    let fill: any = fillPaint ?? toCss(baseFill);
    if (st.color && st.colorMix > 0 && typeof baseFill === 'string') fill = toCss(mixColor(baseFill, st.color, st.colorMix));
    if (c.stroke && (c.strokeWidth ?? 0) > 0) {
      ctx.strokeStyle = toCss(c.stroke);
      ctx.lineWidth = c.strokeWidth;
      ctx.lineJoin = 'round';
      ctx.strokeText(st.char, 0, 0);
    }
    if (c.color !== null && c.color !== 'none') {
      ctx.fillStyle = fill;
      ctx.fillText(st.char, 0, 0);
    }
    ctx.restore();
  }
  const inkR = ink ?? [0, 0, 0, 0];
  // text on a path anchors to the path, not the (irrelevant) line box
  let contentBox: Rect = box;
  if (onPath) {
    const pb = pathBounds(isPath(c.path) ? c.path : parseSvgPath(String(c.path)));
    contentBox = [pb.x, pb.y, pb.w, pb.h];
  }
  return {
    canvas: cv, rect, contentBox, ink: inkR,
    meta: { text: L.lines.map((l) => l.text).join('\n'), fontSize: size, color: typeof baseFill === 'string' ? baseFill : baseFill?.stops?.[0]?.[1], font: c.font ?? 'Inter', lines: L.lines.length },
  };
}

// ------------------------------------------------------------------ images / svg / video
function fitSize(nw: number, nh: number, c: any): [number, number] {
  if (c.width && c.height) {
    if (c.fit === 'contain') { const k = Math.min(c.width / nw, c.height / nh); return [nw * k, nh * k]; }
    if (c.fit === 'cover') { const k = Math.max(c.width / nw, c.height / nh); return [nw * k, nh * k]; }
    return [c.width, c.height];
  }
  if (c.width) return [c.width, (nh * c.width) / nw];
  if (c.height) return [(nw * c.height) / nh, c.height];
  return [nw, nh];
}

export function rasterImage(img: HTMLImageElement | ImageBitmap | undefined, c: any, s: number, vector = false): Raster {
  if (!img) return emptyRaster();
  const nw = (img as HTMLImageElement).naturalWidth || img.width, nh = (img as HTMLImageElement).naturalHeight || img.height;
  const [w, h] = fitSize(nw, nh, c);
  const box: Rect = c.fit === 'cover' && c.width && c.height ? [0, 0, c.width, c.height] : [0, 0, w, h];
  if (!vector && Math.abs(w * s - nw) < 0.5 && Math.abs(h * s - nh) < 0.5 && box[2] === w) {
    return { canvas: img, rect: [0, 0, w, h], contentBox: box, ink: box };
  }
  const { c: cv, ctx, rect } = canvasFor(box, s);
  ctx.imageSmoothingQuality = 'high';
  const ox = (box[2] - w) / 2, oy = (box[3] - h) / 2;
  ctx.drawImage(img, ox, oy, w, h);
  return { canvas: cv, rect, contentBox: box, ink: box };
}

// ------------------------------------------------------------------ particles
export function rasterParticles(c: any, s: number): Raster {
  const parts = simulateParticles(c);
  if (!parts.length) return emptyRaster();
  let ink: Rect | null = null;
  for (const p of parts) ink = unionRect(ink, [p.x - p.size, p.y - p.size, p.size * 2, p.size * 2]);
  const area = padRect(ink!, 4);
  const { c: cv, ctx, rect } = canvasFor(area, s);
  if (c.additive) ctx.globalCompositeOperation = 'lighter';
  for (const p of parts) {
    ctx.save();
    ctx.globalAlpha = p.opacity;
    ctx.fillStyle = p.color;
    ctx.strokeStyle = p.color;
    ctx.translate(p.x, p.y);
    ctx.rotate((p.rot * Math.PI) / 180);
    const r = p.size / 2;
    switch (c.shape ?? 'circle') {
      case 'square': ctx.fillRect(-r, -r, r * 2, r * 2); break;
      case 'line': case 'spark': {
        const len = c.shape === 'spark' ? Math.max(r * 2, p.speed * 0.04) : r * 3;
        ctx.rotate(Math.atan2(p.vy, p.vx) - (p.rot * Math.PI) / 180);
        ctx.lineWidth = Math.max(0.5, r * 0.35);
        ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(-len, 0); ctx.lineTo(0, 0); ctx.stroke();
        break;
      }
      case 'star': {
        ctx.beginPath();
        for (let k = 0; k < 10; k++) {
          const a = -Math.PI / 2 + (k * Math.PI) / 5, rr = k % 2 ? r * 0.45 : r;
          ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
        }
        ctx.closePath(); ctx.fill();
        break;
      }
      case 'glyph': {
        ctx.font = `600 ${p.size}px Inter, system-ui, sans-serif`;
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(p.glyph, 0, 0);
        break;
      }
      default: {
        // soft round particle
        const g = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
        g.addColorStop(0, p.color);
        g.addColorStop(0.55, p.color);
        g.addColorStop(1, toCss([...parseColor(p.color).slice(0, 3), 0] as any));
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill();
      }
    }
    ctx.restore();
  }
  return { canvas: cv, rect, contentBox: ink!, ink: ink!, meta: { particles: parts.length } };
}

const rangeOf = (v: number | number[] | undefined, d: number, r: () => number) => (Array.isArray(v) ? v[0] + (v[1] - v[0]) * r() : v ?? d);

export interface Particle { x: number; y: number; vx: number; vy: number; size: number; opacity: number; color: string; rot: number; speed: number; glyph: string }

/** Analytic particle system: every particle's state is a closed-form function of time → deterministic. */
export function simulateParticles(c: any): Particle[] {
  const t = c.time ?? 0;
  const fps = c.fps ?? 30;
  const seed = c.seed ?? 1;
  const rate = c.rate ?? 30;
  const emitFrom = parseT(c.emitFrom, fps, 0);
  const emitUntil = parseT(c.emitUntil, fps, Infinity);
  const lifeMax = Array.isArray(c.life) ? Math.max(...c.life) : c.life ?? 2;
  const out: Particle[] = [];
  const births: number[] = [];
  if (c.burst) for (let k = 0; k < c.burst; k++) births.push(emitFrom);
  if (rate > 0) {
    const first = Math.max(0, Math.floor((t - lifeMax - emitFrom) * rate));
    const last = Math.floor((Math.min(t, emitUntil) - emitFrom) * rate);
    for (let k = first; k <= last; k++) births.push(emitFrom + k / rate);
  }
  const e = c.emitter ?? [0, 0];
  const es = c.emitterSize ?? [0, 0];
  const g = c.gravity ?? [0, 0];
  const drag = c.drag ?? 0;
  const colors: string[] = c.colors ?? ['#ffffff'];
  births.forEach((tb, idx) => {
    const k = c.burst && idx < c.burst ? -1 - idx : Math.round((tb - emitFrom) * rate);
    const r = mkRng(`${seed}:${k}`);
    const life = rangeOf(c.life, 2, r);
    const age = t - tb;
    if (age < 0 || age > life) return;
    const u = age / life;
    const dir = (((c.direction ?? -90) + (r() - 0.5) * (c.spread ?? 60)) * Math.PI) / 180;
    const sp = rangeOf(c.speed, 200, r);
    let ex = e[0], ey = e[1];
    switch (c.emitterShape) {
      case 'line': ex += (r() - 0.5) * es[0]; break;
      case 'box': ex += (r() - 0.5) * es[0]; ey += (r() - 0.5) * (es[1] ?? es[0]); break;
      case 'circle': { const a = r() * Math.PI * 2, rr = Math.sqrt(r()) * es[0] / 2; ex += Math.cos(a) * rr; ey += Math.sin(a) * rr; break; }
      default: r();
    }
    // drag: v(t) = v0 e^{-dt}; x(t) = v0 (1 - e^{-dt}) / d
    const dist = drag > 0 ? (1 - Math.exp(-drag * age)) / drag : age;
    const vdec = drag > 0 ? Math.exp(-drag * age) : 1;
    let x = ex + Math.cos(dir) * sp * dist + 0.5 * g[0] * age * age;
    let y = ey + Math.sin(dir) * sp * dist + 0.5 * (g[1] ?? 0) * age * age;
    if (c.floor != null) {
      // floor collisions: fixed-step integration from birth (deterministic), bouncing with restitution + friction
      const h = 1 / 240, e2 = c.bounce ?? 0.45, fr = c.floorFriction ?? 0.2, dd = Math.exp(-drag * h);
      let vx = Math.cos(dir) * sp, vy = Math.sin(dir) * sp;
      x = ex; y = ey;
      const n = Math.floor(age / h), rem = age - n * h;
      for (let i = 0; i <= n; i++) {
        const st = i === n ? rem : h;
        vx = (vx + g[0] * st) * dd; vy = (vy + (g[1] ?? 0) * st) * dd;
        x += vx * st; y += vy * st;
        if (y > c.floor) { y = c.floor - (y - c.floor) * e2; vy = Math.abs(vy) < 40 ? 0 : -vy * e2; vx *= 1 - fr; }
      }
    }
    if (c.turbulence) {
      const tu = c.turbulence, sc = tu.scale ?? 0.005, spd = tu.speed ?? 0.5;
      x += noise2(x * sc, t * spd + k * 0.13, seed) * tu.amount * u;
      y += noise2(y * sc + 50, t * spd + k * 0.17, seed) * tu.amount * u;
    }
    const vx = Math.cos(dir) * sp * vdec + g[0] * age, vy = Math.sin(dir) * sp * vdec + (g[1] ?? 0) * age;
    const size = rangeOf(c.size, 8, r) * overLife(c.sizeOverLife ?? [1, 1, 0.6], u);
    const opacity = overLife(c.opacityOverLife ?? [0, 1, 1, 0], u);
    const spin = rangeOf(c.spin, 0, r);
    const glyphs = c.glyphs ?? '01';
    out.push({ x, y, vx, vy, size, opacity, color: colors[Math.floor(hashFloat(seed, k, 'c') * colors.length)], rot: spin * age + r() * 360 * (spin ? 1 : 0), speed: Math.hypot(vx, vy), glyph: glyphs[Math.floor(hashFloat(seed, k, 'g') * glyphs.length)] });
  });
  return out;
}

function parseT(v: any, fps: number, d: number): number {
  if (v == null) return d;
  if (typeof v === 'number') return v / fps;
  const m = /^(-?\d*\.?\d+)(ms|s|f)?$/.exec(String(v));
  if (!m) return d;
  const n = parseFloat(m[1]);
  return m[2] === 's' ? n : m[2] === 'ms' ? n / 1000 : n / fps;
}

/** piecewise-linear curve over life u∈[0,1] through evenly spaced values */
function overLife(vals: number[], u: number): number {
  if (vals.length === 1) return vals[0];
  const x = Math.max(0, Math.min(1, u)) * (vals.length - 1);
  const i = Math.min(vals.length - 2, Math.floor(x));
  return interpolate(vals[i], vals[i + 1], x - i);
}

// ------------------------------------------------------------------ masks
/** Rasterize a layer's masks into an alpha canvas covering rect at scale s. Returns null if no masks. */
export function rasterMasks(masks: any[], rect: Rect, s: number, origin: number[] = [0, 0]): HTMLCanvasElement | null {
  if (!masks || !masks.length) return null;
  const { c, ctx } = canvasFor(rect, s);
  // mask paths are authored relative to the layer's anchor point (its centre by default)
  const base = ctx.getTransform().translate(origin[0], origin[1]);
  // AE: first mask in 'add' mode starts from empty; first in subtract/intersect starts from full
  const first = masks[0].mode ?? 'add';
  if (first === 'subtract' || first === 'intersect') {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, c.width, c.height);
  }
  for (const m of masks) {
    const p: Path = isPath(m.path) ? m.path : parseSvgPath(String(m.path));
    const one = makeCanvas(c.width, c.height);
    const o = one.getContext('2d')!;
    o.setTransform(base);
    const p2d = new Path2D(toSvgPath(p));
    if (m.feather > 0) o.filter = `blur(${(m.feather / 2) * s}px)`;
    o.fillStyle = `rgba(255,255,255,${m.opacity ?? 1})`;
    o.strokeStyle = o.fillStyle;
    o.fill(p2d);
    if (m.expansion > 0) { o.lineWidth = m.expansion * 2; o.lineJoin = 'round'; o.stroke(p2d); }
    if (m.expansion < 0) {
      o.globalCompositeOperation = 'destination-out';
      o.lineWidth = -m.expansion * 2;
      o.lineJoin = 'round';
      o.strokeStyle = '#fff';
      o.stroke(p2d);
      o.globalCompositeOperation = 'source-over';
    }
    let src: HTMLCanvasElement = one;
    if (m.inverted) {
      const inv = makeCanvas(c.width, c.height);
      const i = inv.getContext('2d')!;
      i.fillStyle = '#fff';
      i.fillRect(0, 0, c.width, c.height);
      i.globalCompositeOperation = 'destination-out';
      i.drawImage(one, 0, 0);
      src = inv;
    }
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = m.mode === 'subtract' ? 'destination-out' : m.mode === 'intersect' ? 'destination-in' : m.mode === 'difference' ? 'xor' : 'source-over';
    ctx.drawImage(src, 0, 0);
    ctx.restore();
  }
  return c;
}
