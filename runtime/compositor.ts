/**
 * The compositor: turns a Comp at a frame into pixels.
 *
 * Pipeline per layer (same order as After Effects):
 *   content raster (Canvas2D, layer space) → masks → effect stack (WebGL) → transform (2D or camera 3D)
 *   → track matte → blend mode → composite onto the comp buffer.
 * Adjustment layers run their effect stack on everything composited so far.
 * Motion blur re-renders moving layers at sub-frame times and averages them (true temporal supersampling).
 * Precomps render recursively into their own textures with remapped time.
 */
import { GL, VS_QUAD, type Tex } from './gl.ts';
import { Effects, effectPadding, GENERATOR_FX, isTimeDependent } from './effects.ts';
import { rasterSolid, rasterShape, rasterText, rasterImage, rasterParticles, rasterMasks, type Raster, type Rect, type Assets } from './raster.ts';
import * as M from '../src/core/matrix.ts';
import { pathBounds, parseSvgPath, isPath } from '../src/core/path.ts';
import type { Comp, RenderTree, EvalLayer } from '../src/core/comp.ts';
import { BLEND_MODES } from '../src/core/comp.ts';
import { parseColor } from '../src/core/color.ts';
import { Scene3DRenderer } from './scene3d.ts';

const FS_TEX = `#version 300 es
precision highp float;
in vec2 v_uv; out vec4 o;
uniform sampler2D u_tex; uniform float u_opacity;
void main(){ o = texture(u_tex, v_uv) * u_opacity; }`;

const FS_MASKMUL = `#version 300 es
precision highp float;
in vec2 v_uv; out vec4 o;
uniform sampler2D u_tex; uniform sampler2D u_mask;
void main(){ o = texture(u_tex, v_uv) * texture(u_mask, v_uv).a; }`;

const FS_SCALE = `#version 300 es
precision highp float;
in vec2 v_uv; out vec4 o;
uniform sampler2D u_tex; uniform float u_k;
void main(){ o = texture(u_tex, v_uv) * u_k; }`;

/** Blend-mode + matte compositing (W3C compositing formulas + AE extras), premultiplied alpha. */
const FS_COMPOSITE = `#version 300 es
precision highp float;
in vec2 v_uv; out vec4 o;
uniform sampler2D u_dst; uniform sampler2D u_src; uniform sampler2D u_matte;
uniform int u_mode; uniform int u_matteMode;
float lum(vec3 c){ return dot(c, vec3(0.3, 0.59, 0.11)); }
vec3 clipColor(vec3 c){ float l = lum(c); float n = min(c.r, min(c.g, c.b)); float x = max(c.r, max(c.g, c.b));
  if (n < 0.0) c = l + (c - l) * l / max(1e-5, l - n); if (x > 1.0) c = l + (c - l) * (1.0 - l) / max(1e-5, x - l); return c; }
vec3 setLum(vec3 c, float l){ return clipColor(c + (l - lum(c))); }
float sat(vec3 c){ return max(c.r, max(c.g, c.b)) - min(c.r, min(c.g, c.b)); }
vec3 setSat(vec3 c, float s){ float mx = max(c.r, max(c.g, c.b)), mn = min(c.r, min(c.g, c.b)); return mx > mn ? (c - mn) * s / (mx - mn) : vec3(0.0); }
float softL(float b, float s){ float d = b <= 0.25 ? ((16.0 * b - 12.0) * b + 4.0) * b : sqrt(b); return s <= 0.5 ? b - (1.0 - 2.0 * s) * b * (1.0 - b) : b + (2.0 * s - 1.0) * (d - b); }
vec3 B(vec3 b, vec3 s){
  if (u_mode == 1) return b * s;
  if (u_mode == 2) return b + s - b * s;
  if (u_mode == 3) return mix(2.0 * b * s, 1.0 - 2.0 * (1.0 - b) * (1.0 - s), step(0.5, b));
  if (u_mode == 4) return min(b, s);
  if (u_mode == 5) return max(b, s);
  if (u_mode == 6) return vec3(b.r == 0.0 ? 0.0 : s.r >= 1.0 ? 1.0 : min(1.0, b.r / (1.0 - s.r)), b.g == 0.0 ? 0.0 : s.g >= 1.0 ? 1.0 : min(1.0, b.g / (1.0 - s.g)), b.b == 0.0 ? 0.0 : s.b >= 1.0 ? 1.0 : min(1.0, b.b / (1.0 - s.b)));
  if (u_mode == 7) return vec3(b.r >= 1.0 ? 1.0 : s.r <= 0.0 ? 0.0 : 1.0 - min(1.0, (1.0 - b.r) / s.r), b.g >= 1.0 ? 1.0 : s.g <= 0.0 ? 0.0 : 1.0 - min(1.0, (1.0 - b.g) / s.g), b.b >= 1.0 ? 1.0 : s.b <= 0.0 ? 0.0 : 1.0 - min(1.0, (1.0 - b.b) / s.b));
  if (u_mode == 8) return mix(2.0 * b * s, 1.0 - 2.0 * (1.0 - b) * (1.0 - s), step(0.5, s));
  if (u_mode == 9) return vec3(softL(b.r, s.r), softL(b.g, s.g), softL(b.b, s.b));
  if (u_mode == 10) return abs(b - s);
  if (u_mode == 11) return b + s - 2.0 * b * s;
  if (u_mode == 12) return setLum(setSat(s, sat(b)), lum(b));
  if (u_mode == 13) return setLum(setSat(b, sat(s)), lum(b));
  if (u_mode == 14) return setLum(s, lum(b));
  if (u_mode == 15) return setLum(b, lum(s));
  if (u_mode == 16) return min(vec3(1.0), b + s);
  if (u_mode == 17) return max(vec3(0.0), b + s - 1.0);
  if (u_mode == 18) return clamp(b + 2.0 * s - 1.0, 0.0, 1.0);
  if (u_mode == 19) { vec3 r; for (int i = 0; i < 3; i++) { float x = s[i], y = b[i]; r[i] = x < 0.5 ? (x <= 0.0 ? 0.0 : max(0.0, 1.0 - (1.0 - y) / (2.0 * x))) : (x >= 1.0 ? 1.0 : min(1.0, y / (2.0 * (1.0 - x)))); } return r; }
  if (u_mode == 20) return mix(min(b, 2.0 * s), max(b, 2.0 * s - 1.0), step(0.5, s));
  if (u_mode == 21) return step(1.0, b + s);
  if (u_mode == 22) return max(vec3(0.0), b - s);
  if (u_mode == 23) return vec3(s.r > 0.0 ? min(1.0, b.r / s.r) : 1.0, s.g > 0.0 ? min(1.0, b.g / s.g) : 1.0, s.b > 0.0 ? min(1.0, b.b / s.b) : 1.0);
  if (u_mode == 24) return lum(s) > lum(b) ? s : b;
  if (u_mode == 25) return lum(s) < lum(b) ? s : b;
  return s;
}
void main(){
  vec4 d = texture(u_dst, v_uv);
  vec4 s = texture(u_src, v_uv);
  if (u_matteMode > 0) {
    vec4 m = texture(u_matte, v_uv);
    float k = u_matteMode <= 2 ? m.a : (m.a > 0.0 ? dot(m.rgb / m.a, vec3(0.2126, 0.7152, 0.0722)) * m.a : 0.0);
    if (u_matteMode == 2 || u_matteMode == 4) k = 1.0 - k;
    s *= k;
  }
  if (u_mode == 0 || s.a <= 0.0) { o = s + d * (1.0 - s.a); return; }
  vec3 cs = s.rgb / s.a; vec3 cb = d.a > 0.0 ? d.rgb / d.a : vec3(0.0);
  vec3 mixed = (1.0 - d.a) * cs + d.a * clamp(B(cb, cs), 0.0, 1.0);
  o = vec4(s.a * mixed + (1.0 - s.a) * d.rgb, s.a + d.a * (1.0 - s.a));
}`;

const FS_MIX = `#version 300 es
precision highp float;
in vec2 v_uv; out vec4 o;
uniform sampler2D u_a; uniform sampler2D u_b; uniform sampler2D u_k; uniform float u_opacity; uniform int u_useK;
void main(){ float k = u_opacity * (u_useK == 1 ? texture(u_k, v_uv).a : 1.0); o = mix(texture(u_a, v_uv), texture(u_b, v_uv), k); }`;

const FS_OUTPUT = `#version 300 es
precision highp float;
in vec2 v_uv; out vec4 o;
uniform sampler2D u_tex; uniform int u_straight; uniform vec2 u_size;
float hash12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
void main(){
  vec4 c = texture(u_tex, v_uv);
  // tiny deterministic dither kills banding in gradients/glows when quantizing to 8 bits
  float d = (hash12(gl_FragCoord.xy) - 0.5) / 255.0;
  if (u_straight == 1 && c.a > 0.0) c.rgb /= c.a;
  o = vec4(clamp(c.rgb + d, 0.0, 1.0), c.a);
}`;

export interface LayerRecord {
  id: number;
  name: string;
  type: string;
  bounds: [number, number, number, number] | null;
  opacity: number;
  visible: boolean;
  threeD: boolean;
  blend: string;
  parent?: number;
  isMatte: boolean;
  tags: string[];
  site?: string;
  text?: string;
  fontSize?: number;
  color?: string;
  font?: string;
  /** outline colour when the stroke is thick enough to carry legibility on its own (≥6% of size) */
  outline?: string;
  position: number[];
  scale: number[];
  rotation: number;
  anchor: any;
  effects: string[];
}

interface CacheEntry { tex: Tex; raster: Raster; used: number }

export interface RenderOptions {
  /** output pixels per comp pixel (0.5 = draft) */
  scale: number;
  /** collect inspect records */
  inspect?: boolean;
  /** skip this layer id (used for contrast measurement) */
  hide?: Set<number>;
  /** disable motion blur (preview) */
  noMotionBlur?: boolean;
}

const ortho = (W: number, H: number) => [2 / W, 0, 0, 0, 0, 2 / H, 0, 0, 0, 0, -1e-6, 0, -1, -1, 0, 1];

export class Compositor {
  g: GL;
  fx: Effects;
  private cache = new Map<string, CacheEntry>();
  private tick = 0;
  records: LayerRecord[] = [];

  private scene3d: Scene3DRenderer;
  private s3dKeys: string[] = [];
  constructor(canvas: HTMLCanvasElement, public assets: Assets) {
    this.g = new GL(canvas);
    this.fx = new Effects(this.g);
    this.scene3d = new Scene3DRenderer(this.g);
  }

  /** Render a comp at frame into a new pooled float target of size W*scale × H*scale. */
  renderComp(comp: Comp, frame: number, opts: RenderOptions, depth = 0): Tex {
    if (depth > 12) throw Object.assign(new Error('Precomp nesting deeper than 12 levels (recursive precomp?)'), { code: 'E_PRECOMP' });
    const g = this.g;
    const tree = comp.evaluate(frame);
    const W = Math.max(1, Math.round(tree.width * opts.scale)), H = Math.max(1, Math.round(tree.height * opts.scale));
    let accum = g.target(W, H);
    if (tree.background) {
      const c = parseColor(tree.background);
      g.bind(accum);
      g.clear(c[0] * c[3], c[1] * c[3], c[2] * c[3], c[3]);
    }
    const byId = new Map(tree.layers.map((l) => [l.id, l]));
    const view = this.viewProj(tree);
    const ctxs = new Map<number, ResolvedLayer>();
    const resolve = (l: EvalLayer, t: RenderTree, cache: Map<number, ResolvedLayer>, map: Map<number, EvalLayer>): ResolvedLayer => {
      let r = cache.get(l.id);
      if (r) return r;
      r = this.resolveLayer(l, t, map, cache, resolve, opts, comp, depth);
      cache.set(l.id, r);
      return r;
    };

    // stacking: draw bottom → top, with contiguous 3D runs depth-sorted (far first)
    const drawable = tree.layers.filter((l) => l.visible && !l.isMatte && l.type !== 'null' && !(opts.hide?.has(l.id)));
    const order = this.depthSort(drawable, tree, byId, ctxs, resolve, view);

    for (const l of order) {
      if (l.type === 'adjustment') {
        accum = this.applyAdjustment(accum, l, tree, byId, ctxs, resolve, opts, W, H, view);
        continue;
      }
      const mb = !opts.noMotionBlur && l.motionBlur;
      const matteLayer = l.matte ? byId.get(l.matte.id) : undefined;
      const needsSeparate = l.blend !== 'normal' || !!matteLayer || mb;
      let layerTex: Tex | null = null;
      if (mb) layerTex = this.renderMotionBlurred(comp, frame, l, opts, W, H, depth);
      if (!needsSeparate) {
        const r = resolve(l, tree, ctxs, byId);
        this.drawResolved(r, accum, tree, view, W, H);
        if (opts.inspect && depth === 0) this.record(l, r, tree, view);
        continue;
      }
      if (!layerTex) {
        layerTex = g.target(W, H);
        const r = resolve(l, tree, ctxs, byId);
        this.drawResolved(r, layerTex, tree, view, W, H);
      }
      if (opts.inspect && depth === 0) this.record(l, resolve(l, tree, ctxs, byId), tree, view);
      let matteTex: Tex | null = null;
      if (matteLayer) {
        matteTex = g.target(W, H);
        this.drawResolved(resolve(matteLayer, tree, ctxs, byId), matteTex, tree, view, W, H);
      }
      const out = g.target(W, H);
      const mm = matteLayer ? ({ alpha: 1, alphaInverted: 2, luma: 3, lumaInverted: 4 } as const)[l.matte!.mode] : 0;
      g.pass('composite', FS_COMPOSITE, { u_dst: accum, u_src: layerTex, u_matte: matteTex ?? layerTex, u_mode: Math.max(0, BLEND_MODES.indexOf(l.blend)), u_matteMode: mm }, out);
      g.release(accum); g.release(layerTex); g.release(matteTex);
      accum = out;
    }
    if (opts.inspect && depth === 0) {
      // record nulls and mattes too (for inspect completeness)
      for (const l of tree.layers) if (l.type === 'null' || l.isMatte || !l.visible) if (!this.records.some((r) => r.id === l.id)) this.record(l, resolve(l, tree, ctxs, byId), tree, view, false);
    }
    for (const r of ctxs.values()) r.release?.();
    this.gc();
    return accum;
  }

  private gc() {
    this.tick++;
    if (this.cache.size > 96) {
      const entries = [...this.cache.entries()].sort((a, b) => a[1].used - b[1].used);
      for (const [k, e] of entries.slice(0, this.cache.size - 64)) {
        this.g.destroy(e.tex);
        this.cache.delete(k);
      }
    }
  }

  // ---------------------------------------------------------------- camera
  private viewProj(tree: RenderTree): number[] {
    const W = tree.width, H = tree.height;
    const cam = tree.camera ?? { position: [W / 2, H / 2, -W * 0.9722], pointOfInterest: [W / 2, H / 2, 0], zoom: W * 0.9722, rotation: 0 };
    let V = M.lookAt(cam.position, cam.pointOfInterest);
    if (cam.rotation) V = M.multiply(M.rotateZ(cam.rotation), V);
    const n = 1, f = 1e6;
    const P = [(2 * cam.zoom) / W, 0, 0, 0, 0, (2 * cam.zoom) / H, 0, 0, 0, 0, (f + n) / (f - n), 1, 0, 0, (-2 * f * n) / (f - n), 0];
    return M.multiply(P, V);
  }

  private depthSort(layers: EvalLayer[], tree: RenderTree, byId: Map<number, EvalLayer>, ctxs: Map<number, ResolvedLayer>, resolve: any, view: number[]): EvalLayer[] {
    const out: EvalLayer[] = [];
    let run: EvalLayer[] = [];
    const flush = () => {
      if (run.length > 1) {
        const depth = (l: EvalLayer) => {
          const r: ResolvedLayer = resolve(l, tree, ctxs, byId);
          const c = r.contentBox;
          const p = M.transformPoint(M.multiply(view, r.world), c[0] + c[2] / 2, c[1] + c[3] / 2, 0);
          return p[3];
        };
        const ds = new Map(run.map((l) => [l, depth(l)]));
        // stable sort: farthest first; ties keep stacking order
        run = run.map((l, i) => ({ l, i })).sort((a, b) => ds.get(b.l)! - ds.get(a.l)! || a.i - b.i).map((x) => x.l);
      }
      out.push(...run);
      run = [];
    };
    for (const l of layers) {
      if (l.threeD && l.type !== 'adjustment') run.push(l);
      else {
        flush();
        out.push(l);
      }
    }
    flush();
    return out;
  }

  // ---------------------------------------------------------------- layer resolution
  private chainScale(l: EvalLayer, byId: Map<number, EvalLayer>): number {
    let s = 1, cur: EvalLayer | undefined = l, guard = 0;
    while (cur && guard++ < 32) {
      const sc = cur.transform.scale;
      s *= Math.max(Math.abs(sc[0]), Math.abs(sc[1]));
      cur = cur.parent != null ? byId.get(cur.parent) : undefined;
    }
    return s;
  }

  private resolveLayer(l: EvalLayer, tree: RenderTree, byId: Map<number, EvalLayer>, cache: Map<number, ResolvedLayer>, resolve: any, opts: RenderOptions, comp: Comp, depth: number): ResolvedLayer {
    // raster scale: render scale × accumulated layer scale × perspective magnification (quantized for cache hits)
    let s = opts.scale * this.chainScale(l, byId);
    if (l.threeD) {
      const z = l.transform.position[2] ?? 0;
      const zoom = tree.camera?.zoom ?? tree.width * 0.9722;
      const camZ = tree.camera?.position?.[2] ?? -zoom;
      s *= Math.max(0.2, Math.min(4, zoom / Math.max(1, z - camZ)));
    }
    s = Math.max(0.02, Math.min(8, s));
    s = Math.pow(2, Math.ceil(Math.log2(s) * 4) / 4); // quarter-octave steps
    const src = this.source(l, s, opts, comp, depth);
    // parent world matrix
    let parentWorld = M.identity();
    if (l.parent != null) {
      const p = byId.get(l.parent);
      if (p) parentWorld = (resolve(p, tree, cache, byId) as ResolvedLayer).world;
    }
    const t = l.transform;
    const cb = src.contentBox;
    const anchor = resolveAnchor(t.anchor, cb);
    const threeD = l.threeD;
    let local = M.translate(t.position[0], t.position[1], threeD ? t.position[2] ?? 0 : 0);
    if (t.rotation) local = M.multiply(local, M.rotateZ(t.rotation));
    if (threeD && t.rotationY) local = M.multiply(local, M.rotateY(t.rotationY));
    if (threeD && t.rotationX) local = M.multiply(local, M.rotateX(t.rotationX));
    if (t.skew) local = M.multiply(local, M.skew(t.skew, t.skewAxis));
    local = M.multiply(local, M.scale(t.scale[0], t.scale[1], t.scale[2] ?? 1));
    local = M.multiply(local, M.translate(-anchor[0], -anchor[1], -(anchor[2] ?? 0)));
    const world = M.multiply(parentWorld, local);
    return { ...src, world, layer: l };
  }

  /** Produce the layer's texture in layer space (raster + masks + effects). */
  private source(l: EvalLayer, s: number, opts: RenderOptions, comp: Comp, depth: number): SourceResult {
    const g = this.g;
    if (l.type === 'null' || l.type === 'adjustment') {
      const box: Rect = l.type === 'adjustment' ? [0, 0, l.content.width, l.content.height] : [0, 0, 0, 0];
      return { tex: null, rect: box, contentBox: box, ink: box, s };
    }
    let tex: Tex | null = null;
    let raster: Raster | null = null;
    let owned = false;
    let pendingProcKey: string | null = null;
    const fxs = l.effects;
    const hasGenerator = fxs.some((e) => GENERATOR_FX.has(e.type));
    if (l.type === 'scene3d') {
      const c = l.content;
      const box: Rect = [0, 0, c.width, c.height];
      const key = `scene3d|${s}|${JSON.stringify(c)}`;
      const hit = this.cache.get(key);
      if (hit) { hit.used = this.tick; tex = hit.tex; }
      else {
        tex = this.scene3d.render(c, s);
        tex.pooled = false; // owned by the cache from now on
        this.cache.set(key, { tex, raster: { canvas: null as any, rect: box, contentBox: box, ink: box }, used: this.tick });
        // animated 3D renders a new image per frame: keep only the few most recent
        this.s3dKeys.push(key);
        while (this.s3dKeys.length > 3) { const k = this.s3dKeys.shift()!; const e = this.cache.get(k); if (e && e.tex !== tex) { this.g.destroy(e.tex); this.cache.delete(k); } }
      }
      raster = { canvas: null as any, rect: box, contentBox: box, ink: box };
    } else if (l.type === 'precomp') {
      const c = l.content;
      const box: Rect = [0, 0, c.width, c.height];
      if (!c.tree) return { tex: null, rect: box, contentBox: box, ink: [0, 0, 0, 0], s };
      const child: Comp = (comp as any).layers.find((x: any) => x.id === l.id)?.props.comp;
      tex = this.renderComp(child, c.childFrame, { ...opts, scale: s, inspect: false }, depth + 1);
      owned = true;
      raster = { canvas: null as any, rect: box, contentBox: box, ink: box };
    } else {
      const key = `${l.type}|${s}|${JSON.stringify(l.content)}|${fxs.length > 0 || l.masks.length > 0}`;
      // fully processed (masks + effects) result is cacheable when nothing depends on time
      const procKey = (fxs.length || l.masks.length) && !fxs.some(isTimeDependent) ? `P|${key}|${JSON.stringify(l.masks)}|${JSON.stringify(fxs)}` : null;
      const done = procKey ? this.cache.get(procKey) : undefined;
      if (done) {
        done.used = this.tick;
        return { tex: done.tex, rect: done.raster.rect, contentBox: done.raster.contentBox, ink: done.raster.ink, s, meta: done.raster.meta };
      }
      pendingProcKey = procKey;
      const hit = this.cache.get(key);
      if (hit) {
        hit.used = this.tick;
        tex = hit.tex;
        raster = hit.raster;
      } else {
        raster = this.raster(l, s, fxs.length > 0 || l.masks.length > 0 || hasGenerator);
        tex = g.upload(raster.canvas as any);
        this.cache.set(key, { tex, raster, used: this.tick });
      }
    }
    let rect = raster.rect;
    // masks
    if (l.masks.length) {
      const mc = rasterMasks(l.masks, rect, tex.w / rect[2], resolveAnchor(l.transform.anchor, raster.contentBox));
      if (mc) {
        const mt = g.upload(mc);
        const out = g.target(tex.w, tex.h);
        g.pass('maskmul', FS_MASKMUL.replace('in vec2 v_uv;', 'in vec2 v_uv;'), { u_tex: tex, u_mask: mt }, out);
        g.destroy(mt);
        if (owned) g.release(tex);
        tex = out;
        owned = true;
      }
    }
    // effects (padded so blurs/glows/shadows aren't clipped)
    if (fxs.length) {
      const pad = effectPadding(fxs);
      const ts = tex.w / rect[2];
      if (pad > 0) {
        const pr: Rect = [rect[0] - pad, rect[1] - pad, rect[2] + 2 * pad, rect[3] + 2 * pad];
        const pt = g.target(Math.ceil(pr[2] * ts), Math.ceil(pr[3] * ts));
        const mvp = [2 / pr[2], 0, 0, 0, 0, 2 / pr[3], 0, 0, 0, 0, 1, 0, -1 - (2 * pr[0]) / pr[2], -1 - (2 * pr[1]) / pr[3], 0, 1];
        g.bind(pt);
        g.blend('none');
        g.use('tex', VS_QUAD, FS_TEX, { u_tex: tex, u_mvp: mvp, u_rect: rect, u_opacity: 1 });
        g.drawQuad();
        if (owned) g.release(tex);
        tex = pt;
        owned = true;
        rect = [pr[0], pr[1], pt.w / ts, pt.h / ts];
      }
      for (const e of fxs) {
        const out = this.fx.apply(tex, e.type, e.params ?? {}, { s: tex.w / rect[2], rect, frame: l.localFrame, fps: (comp as any).fps, assets: this.assets });
        if (owned) g.release(tex);
        tex = out;
        owned = true;
      }
    }
    const res: SourceResult = { tex, rect, contentBox: raster.contentBox, ink: maskedInk(raster.ink, l, raster.contentBox), s, meta: raster.meta };
    if (pendingProcKey && owned) {
      // keep the processed texture: detach it from the pool and hand ownership to the cache
      tex.pooled = false;
      this.cache.set(pendingProcKey, { tex, raster: { ...raster, rect }, used: this.tick });
      return res;
    }
    if (owned) res.release = () => g.release(tex);
    return res;
  }

  private raster(l: EvalLayer, s: number, full: boolean): Raster {
    const c = l.content;
    switch (l.type) {
      case 'solid': return rasterSolid(c, full, s);
      case 'shape': return rasterShape(c, s);
      case 'text': return rasterText(c, s);
      case 'image': return rasterImage(this.assets.image(c.src), c, s);
      case 'svg': return rasterImage(this.assets.svg(c.src ?? c.markup), c, s, true);
      case 'video': return rasterImage(this.assets.video(c.src, c.time, c.loop), c, s);
      case 'particles': return rasterParticles(c, s);
      default: return rasterSolid({ color: '#00000000', width: 1, height: 1 }, false, s);
    }
  }

  // ---------------------------------------------------------------- drawing
  private drawResolved(r: ResolvedLayer, target: Tex, tree: RenderTree, view: number[], W: number, H: number) {
    if (!r.tex) return;
    const l = r.layer;
    const op = Math.max(0, Math.min(1, l.transform.opacity));
    if (op <= 0) return;
    const proj = l.threeD ? view : ortho(tree.width, tree.height);
    const mvp = M.multiply(proj, r.world);
    const g = this.g;
    g.bind(target);
    g.blend('premult');
    g.use('tex', VS_QUAD, FS_TEX, { u_tex: r.tex, u_mvp: mvp, u_rect: r.rect, u_opacity: op });
    g.drawQuad();
  }

  private renderMotionBlurred(comp: Comp, frame: number, l: EvalLayer, opts: RenderOptions, W: number, H: number, depth: number): Tex {
    const g = this.g;
    const mb = comp.motionBlur;
    const n = Math.max(2, Math.min(64, Math.round(mb.samples)));
    const acc = g.target(W, H, true);
    const tmp = g.target(W, H, true);
    for (let i = 0; i < n; i++) {
      const sub = frame + mb.shutterPhase / 360 + ((i + 0.5) / n) * (mb.shutterAngle / 360);
      const tree = comp.evaluate(sub);
      const byId = new Map(tree.layers.map((x) => [x.id, x]));
      const sl = byId.get(l.id);
      if (!sl) continue;
      const cache = new Map<number, ResolvedLayer>();
      const resolve = (x: EvalLayer, t: RenderTree, c2: Map<number, ResolvedLayer>, map: Map<number, EvalLayer>): ResolvedLayer => {
        let r = c2.get(x.id);
        if (!r) { r = this.resolveLayer(x, t, map, c2, resolve, opts, comp, depth); c2.set(x.id, r); }
        return r;
      };
      g.bind(tmp);
      g.clear();
      this.drawResolved(resolve(sl, tree, cache, byId), tmp, tree, this.viewProj(tree), W, H);
      for (const r of cache.values()) r.release?.();
      g.bind(acc);
      g.blend('add');
      g.use('scale', `#version 300 es
in vec2 a_pos; out vec2 v_uv; void main(){ v_uv = a_pos; gl_Position = vec4(a_pos * 2.0 - 1.0, 0.0, 1.0); }`, FS_SCALE, { u_tex: tmp, u_k: 1 / n });
      g.drawQuad();
    }
    g.release(tmp);
    return acc;
  }

  private applyAdjustment(accum: Tex, l: EvalLayer, tree: RenderTree, byId: Map<number, EvalLayer>, ctxs: Map<number, ResolvedLayer>, resolve: any, opts: RenderOptions, W: number, H: number, view: number[]): Tex {
    const g = this.g;
    let cur = accum;
    let owned = false;
    for (const e of l.effects) {
      const out = this.fx.apply(cur, e.type, e.params ?? {}, { s: opts.scale, rect: [0, 0, tree.width, tree.height], frame: l.localFrame, fps: tree.fps, assets: this.assets });
      if (owned) g.release(cur);
      cur = out;
      owned = true;
    }
    if (!owned) return accum;
    // coverage of the adjustment layer: a white solid with its masks + transform
    let kTex: Tex | null = null;
    const hasShape = l.masks.length > 0 || l.transform.position[0] !== tree.width / 2 || l.transform.position[1] !== tree.height / 2 || l.transform.scale[0] !== 1 || l.transform.rotation !== 0;
    if (hasShape) {
      const white = { ...l, type: 'solid' as const, content: { color: '#ffffff', width: tree.width, height: tree.height }, effects: [], transform: { ...l.transform, opacity: 1 } };
      const r = this.resolveLayer(white as EvalLayer, tree, byId, ctxs, resolve, opts, null as any, 0);
      kTex = g.target(W, H);
      this.drawResolved(r, kTex, tree, view, W, H);
      r.release?.();
    }
    const out = g.target(W, H);
    g.pass('mix', FS_MIX, { u_a: accum, u_b: cur, u_k: kTex ?? cur, u_opacity: l.transform.opacity, u_useK: kTex ? 1 : 0 }, out);
    g.release(cur); g.release(kTex); g.release(accum);
    return out;
  }

  // ---------------------------------------------------------------- output & inspect
  /** Convert a float comp buffer to an RGBA8 target (straight alpha for transparent outputs). */
  finalize(src: Tex, straight: boolean): Tex {
    const out = this.g.target(src.w, src.h, false);
    this.g.pass('output', FS_OUTPUT, { u_tex: src, u_straight: straight ? 1 : 0, u_size: [src.w, src.h] }, out);
    return out;
  }

  /** Blit a texture to the visible canvas (preview). Flips because the default framebuffer is bottom-up. */
  present(src: Tex) {
    const g = this.g;
    const cv = g.canvas as HTMLCanvasElement;
    if (cv.width !== src.w || cv.height !== src.h) { cv.width = src.w; cv.height = src.h; }
    g.bind(null);
    g.clear(0, 0, 0, 0);
    g.blend('none');
    g.use('present', `#version 300 es
in vec2 a_pos; out vec2 v_uv; void main(){ v_uv = vec2(a_pos.x, 1.0 - a_pos.y); gl_Position = vec4(a_pos * 2.0 - 1.0, 0.0, 1.0); }`, FS_TEX, { u_tex: src, u_opacity: 1 });
    g.drawQuad();
  }

  private record(l: EvalLayer, r: ResolvedLayer, tree: RenderTree, view: number[], drawn = true) {
    const proj = l.threeD ? view : ortho(tree.width, tree.height);
    const mvp = M.multiply(proj, r.world);
    const ink = r.ink;
    let bounds: LayerRecord['bounds'] = null;
    if (ink && ink[2] > 0 && ink[3] > 0) {
      const pts = [[ink[0], ink[1]], [ink[0] + ink[2], ink[1]], [ink[0], ink[1] + ink[3]], [ink[0] + ink[2], ink[1] + ink[3]]].map(([x, y]) => {
        const p = M.transformPoint(mvp, x, y, 0);
        return [((p[0] / p[3] + 1) / 2) * tree.width, ((p[1] / p[3] + 1) / 2) * tree.height];
      });
      const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
      const x0 = Math.min(...xs), y0 = Math.min(...ys);
      bounds = [round2(x0), round2(y0), round2(Math.max(...xs) - x0), round2(Math.max(...ys) - y0)];
    }
    const wscale = Math.hypot(r.world[0], r.world[1]);
    this.records.push({
      id: l.id, name: l.name, type: l.type, bounds, opacity: round2(l.transform.opacity), visible: drawn && l.visible, threeD: l.threeD, blend: l.blend,
      parent: l.parent, isMatte: l.isMatte, tags: l.tags, site: l.site,
      text: r.meta?.text, fontSize: r.meta?.fontSize ? round2(r.meta.fontSize * wscale) : undefined, color: r.meta?.color, font: r.meta?.font,
      outline: l.type === 'text' && typeof l.content?.stroke === 'string' && (l.content?.strokeWidth ?? 0) >= 0.06 * (l.content?.size ?? 1e9) ? l.content.stroke : undefined,
      position: l.transform.position.map(round2), scale: l.transform.scale.map(round2), rotation: round2(l.transform.rotation), anchor: l.transform.anchor,
      effects: l.effects.map((e) => e.type),
    });
  }
}

const round2 = (x: number) => Math.round(x * 100) / 100;

/** Visible ink after additive masks: what the viewer can actually see (used by inspect/lint). */
function maskedInk(ink: Rect, l: EvalLayer, cb: Rect): Rect {
  const ms = l.masks;
  if (!ms.length || ms.some((m) => m.inverted || (m.mode && m.mode !== 'add'))) return ink;
  const o = resolveAnchor(l.transform.anchor, cb);
  let u: Rect | null = null;
  for (const m of ms) {
    if ((m.opacity ?? 1) <= 0.02) continue;
    const b = pathBounds(isPath(m.path) ? m.path : parseSvgPath(String(m.path)));
    const e = Math.max(0, m.expansion ?? 0) + (m.feather ?? 0) / 2;
    const r: Rect = [b.x + o[0] - e, b.y + o[1] - e, b.w + 2 * e, b.h + 2 * e];
    u = u ? [Math.min(u[0], r[0]), Math.min(u[1], r[1]), Math.max(u[0] + u[2], r[0] + r[2]) - Math.min(u[0], r[0]), Math.max(u[1] + u[3], r[1] + r[3]) - Math.min(u[1], r[1])] : r;
  }
  if (!u) return [0, 0, 0, 0];
  const x0 = Math.max(ink[0], u[0]), y0 = Math.max(ink[1], u[1]);
  const x1 = Math.min(ink[0] + ink[2], u[0] + u[2]), y1 = Math.min(ink[1] + ink[3], u[1] + u[3]);
  return x1 > x0 && y1 > y0 ? [x0, y0, x1 - x0, y1 - y0] : [0, 0, 0, 0];
}

interface SourceResult {
  tex: Tex | null;
  rect: Rect;
  contentBox: Rect;
  ink: Rect;
  s: number;
  meta?: Record<string, any>;
  release?: () => void;
}
interface ResolvedLayer extends SourceResult {
  world: number[];
  layer: EvalLayer;
}

export function resolveAnchor(a: any, cb: Rect): number[] {
  if (Array.isArray(a)) return a;
  const [x, y, w, h] = cb;
  const map: Record<string, [number, number]> = {
    center: [0.5, 0.5], 'top-left': [0, 0], top: [0.5, 0], 'top-right': [1, 0], left: [0, 0.5], right: [1, 0.5],
    'bottom-left': [0, 1], bottom: [0.5, 1], 'bottom-right': [1, 1],
  };
  const f = map[a] ?? [0.5, 0.5];
  return [x + w * f[0], y + h * f[1]];
}
