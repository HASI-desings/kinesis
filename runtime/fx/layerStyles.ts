/**
 * Photoshop-style layer styles and retouching.
 *
 * Styles are built on an exact signed distance field of the layer's alpha (jump flooding on the GPU),
 * so strokes stay crisp at any size, glows fall off by true distance, and bevels get real normals.
 *   sdf > 0 outside the shape, < 0 inside, in texture px.
 */
import type { ExtraFx } from './index.ts';
import type { Effects } from '../effects.ts';
import type { Tex } from '../gl.ts';
import { HDR } from '../glsl.ts';
import { parseColor } from '../../src/core/color.ts';

const col4 = (c: string | undefined, d: string) => parseColor(c ?? d) as [number, number, number, number];

// ── jump flooding: seeds store their own uv; xy = nearest inside seed, zw = nearest outside seed
const FS_JFA_INIT = HDR + `
void main(){
  float a = texture(u_tex, v_uv).a;
  o = vec4(a >= 0.5 ? v_uv : vec2(-1.0), a < 0.5 ? v_uv : vec2(-1.0));
}`;
const FS_JFA_STEP = HDR + `
uniform float u_k;
void main(){
  vec4 best = texture(u_tex, v_uv);
  float bi = best.x < 0.0 ? 1e20 : dot((best.xy - v_uv) * u_size, (best.xy - v_uv) * u_size);
  float bo = best.z < 0.0 ? 1e20 : dot((best.zw - v_uv) * u_size, (best.zw - v_uv) * u_size);
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    if (x == 0 && y == 0) continue;
    vec2 uv = v_uv + vec2(float(x), float(y)) * u_k / u_size;
    if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) continue;
    vec4 s = texture(u_tex, uv);
    if (s.x >= 0.0) { vec2 d = (s.xy - v_uv) * u_size; float dd = dot(d, d); if (dd < bi) { bi = dd; best.xy = s.xy; } }
    if (s.z >= 0.0) { vec2 d = (s.zw - v_uv) * u_size; float dd = dot(d, d); if (dd < bo) { bo = dd; best.zw = s.zw; } }
  }
  o = best;
}`;
// r = signed distance (px), antialiased with the source alpha at the boundary
const FS_JFA_SDF = HDR + `
uniform sampler2D u_src;
void main(){
  vec4 s = texture(u_tex, v_uv); float a = texture(u_src, v_uv).a;
  float dIn = s.x < 0.0 ? 1e4 : length((s.xy - v_uv) * u_size);
  float dOut = s.z < 0.0 ? 1e4 : length((s.zw - v_uv) * u_size);
  float d = a >= 0.5 ? -dOut + 0.5 : dIn - 0.5;
  o = vec4(d, 0.0, 0.0, 1.0);
}`;

/** Signed distance field of src's alpha. Caller releases. */
export function sdf(e: Effects, src: Tex): Tex {
  const g = e.gl;
  let cur = e.one(src, 'jfa0', FS_JFA_INIT, {});
  let k = 2 ** Math.ceil(Math.log2(Math.max(src.w, src.h)));
  while (k >= 1) {
    const nx = e.one(cur, 'jfa', FS_JFA_STEP, { u_k: k });
    g.release(cur);
    cur = nx;
    k = Math.floor(k / 2);
  }
  // one extra 1-px pass fixes most JFA seams
  const fix = e.one(cur, 'jfa', FS_JFA_STEP, { u_k: 1 });
  g.release(cur);
  const out = e.one(fix, 'jfasdf', FS_JFA_SDF, { u_src: src });
  g.release(fix);
  return out;
}

const FS_STROKE = HDR + `
uniform sampler2D u_sdf; uniform vec4 u_col; uniform float u_sz; uniform int u_pos; uniform float u_op;
void main(){
  vec4 src = texture(u_tex, v_uv); float d = texture(u_sdf, v_uv).r;
  float lo = u_pos == 0 ? 0.0 : u_pos == 1 ? -u_sz : -u_sz * 0.5;
  float hi = lo + u_sz;
  float cov = clamp(min(d - lo + 0.5, hi - d + 0.5), 0.0, 1.0) * u_col.a * u_op;
  vec4 s = vec4(u_col.rgb * cov, cov);
  o = u_pos == 0 ? src + s * (1.0 - src.a) : s + src * (1.0 - s.a);
}`;

const FS_GLOW = HDR + `
uniform sampler2D u_sdf; uniform vec4 u_col; uniform float u_sz; uniform float u_spread; uniform float u_op; uniform int u_inner;
void main(){
  vec4 src = texture(u_tex, v_uv); float d = texture(u_sdf, v_uv).r;
  float t = u_inner == 1 ? -d : d;
  float g = t < 0.0 ? 0.0 : 1.0 - smoothstep(u_spread * u_sz, u_sz, t);
  g = pow(g, 1.6) * u_col.a * u_op;
  if (u_inner == 1) {
    g *= src.a;
    vec3 rgb = src.rgb + u_col.rgb * g * (1.0 - src.rgb); // screen inside the shape
    o = vec4(rgb, src.a);
  } else {
    vec4 gl = vec4(u_col.rgb * g, g);
    o = src + gl * (1.0 - src.a);
  }
}`;

const FS_INNERSHADOW = HDR + `
uniform sampler2D u_sdf; uniform vec4 u_col; uniform vec2 u_off; uniform float u_sz; uniform float u_op;
void main(){
  vec4 src = texture(u_tex, v_uv);
  float d = texture(u_sdf, v_uv - u_off / vec2(textureSize(u_sdf, 0))).r;
  float sh = smoothstep(-u_sz, 0.0, d) * src.a * u_col.a * u_op; // near the shifted edge, inside
  vec3 rgb = mix(src.rgb, src.rgb * u_col.rgb, sh);
  o = vec4(rgb, src.a);
}`;

const FS_BEVEL = HDR + `
uniform sampler2D u_sdf; uniform float u_sz; uniform vec3 u_light; uniform vec4 u_hi; uniform vec4 u_sh; uniform int u_style; uniform float u_depth; uniform float u_soft;
float h(vec2 uv){
  float d = texture(u_sdf, uv).r;
  float t = u_style == 1 ? clamp((-d + u_sz * 0.5) / u_sz, 0.0, 1.0) : clamp(-d / u_sz, 0.0, 1.0);
  return u_style == 2 ? t : sin(t * 1.5707963); // 2 = chisel (linear), else smooth
}
void main(){
  vec4 src = texture(u_tex, v_uv);
  vec2 px = 1.0 / vec2(textureSize(u_sdf, 0)) * max(1.0, u_soft);
  float hx = h(v_uv + vec2(px.x, 0.0)) - h(v_uv - vec2(px.x, 0.0));
  float hy = h(v_uv + vec2(0.0, px.y)) - h(v_uv - vec2(0.0, px.y));
  vec3 n = normalize(vec3(-hx * u_depth * u_sz * 0.5 / max(1.0, u_soft), -hy * u_depth * u_sz * 0.5 / max(1.0, u_soft), 1.0));
  float l = dot(n, normalize(u_light));
  float flat0 = normalize(u_light).z;
  float hiK = clamp((l - flat0) / (1.0 - flat0 + 1e-4), 0.0, 1.0) * u_hi.a;
  float shK = clamp((flat0 - l) / (flat0 + 1e-4), 0.0, 1.0) * u_sh.a;
  vec3 rgb = src.rgb;
  rgb = rgb + u_hi.rgb * hiK * src.a * (1.0 - rgb);        // screen highlight
  rgb = mix(rgb, rgb * u_sh.rgb, shK * src.a);             // multiply shadow
  o = vec4(rgb, src.a);
}`;

const FS_GRADOVER = HDR + `
uniform vec4 u_c0; uniform vec4 u_c1; uniform vec4 u_c2; uniform float u_mid; uniform float u_ang; uniform float u_op; uniform int u_radial;
void main(){
  vec4 src = texture(u_tex, v_uv);
  vec2 d = v_uv - 0.5; float t;
  if (u_radial == 1) t = length(d * vec2(u_size.x / u_size.y, 1.0)) * 1.6;
  else { vec2 dir = vec2(cos(u_ang), sin(u_ang)); t = dot(d, dir) / (abs(dir.x) * 0.5 + abs(dir.y) * 0.5) * 0.5 + 0.5; }
  t = clamp(t, 0.0, 1.0);
  vec4 g = t < u_mid ? mix(u_c0, u_c1, t / u_mid) : mix(u_c1, u_c2, (t - u_mid) / (1.0 - u_mid));
  vec4 u = unpre(src);
  o = pre(vec4(mix(u.rgb, g.rgb, g.a * u_op), u.a));
}`;

const FS_DODGEBURN = HDR + `
uniform float u_r[48]; uniform int u_n;
void main(){
  vec4 c = texture(u_tex, v_uv); vec4 u = unpre(c); vec2 px = v_uv * u_size;
  float ev = 0.0;
  for (int i = 0; i < 12; i++) {
    if (i >= u_n) break;
    vec2 ctr = vec2(u_r[i * 4], u_r[i * 4 + 1]); float rad = u_r[i * 4 + 2], amt = u_r[i * 4 + 3];
    float m = 1.0 - smoothstep(rad * 0.35, rad, length(px - ctr));
    ev += amt * m;
  }
  vec3 x = u.rgb * exp2(ev);
  // protect highlights when dodging, shadows when burning (like range: midtones)
  x = mix(x, u.rgb, smoothstep(0.85, 1.0, luma(u.rgb)) * step(0.0, ev));
  o = pre(vec4(clamp(x, 0.0, 1.0), u.a));
}`;

const FS_CLONE = HDR + `
uniform vec2 u_from; uniform vec2 u_to; uniform float u_rad; uniform float u_feather; uniform int u_heal;
vec3 ringMean(vec2 c, float r){ vec3 s = vec3(0.0); for (int i = 0; i < 24; i++){ float a = float(i) / 24.0 * 6.2831853; s += unpre(texture(u_tex, (c + vec2(cos(a), sin(a)) * r) / u_size)).rgb; } return s / 24.0; }
void main(){
  vec2 px = v_uv * u_size; vec4 here = texture(u_tex, v_uv);
  float d = length(px - u_to);
  float m = 1.0 - smoothstep(u_rad * (1.0 - u_feather), u_rad, d);
  if (m <= 0.0) { o = here; return; }
  vec4 s = texture(u_tex, (px + (u_from - u_to)) / u_size);
  if (u_heal == 1) {
    // healing: match the patch's colour to its new surroundings (mean of the rim, with a radial falloff)
    vec3 off = ringMean(u_to, u_rad * 1.05) - ringMean(u_from, u_rad * 1.05);
    vec4 us = unpre(s); us.rgb = clamp(us.rgb + off * (0.6 + 0.4 * d / u_rad), 0.0, 1.0); s = pre(us);
  }
  o = mix(here, s, m);
}`;

const FS_MASKMIX = HDR + `
uniform sampler2D u_blur; uniform int u_kind; uniform vec2 u_c; uniform float u_ang; uniform float u_w; uniform float u_f;
void main(){
  vec2 px = v_uv * u_size; float m;
  if (u_kind == 0) { vec2 n = vec2(-sin(u_ang), cos(u_ang)); float d = abs(dot(px - u_c, n)); m = smoothstep(u_w * 0.5, u_w * 0.5 + u_f, d); }
  else { m = smoothstep(u_w, u_w + u_f, length(px - u_c)); }
  o = mix(texture(u_tex, v_uv), texture(u_blur, v_uv), m);
}`;

// background removal for plain / studio backdrops: compare each pixel with colours sampled along the border
/** 40 border samples of the *content* (not the transparent letterbox around a contained image):
 *  each texel marches inward from a point on the frame edge until it meets opaque pixels. */
const FS_BORDER = HDR + `
void main(){
  float t = v_uv.x * 4.0; float k = floor(t); float f = fract(t);
  vec2 uv = k < 1.0 ? vec2(f, 0.004) : k < 2.0 ? vec2(0.996, f) : k < 3.0 ? vec2(1.0 - f, 0.996) : vec2(0.004, 1.0 - f);
  vec2 dir = normalize(vec2(0.5) - uv);
  vec4 hit = vec4(0.0);
  for (int i = 0; i < 48; i++) {
    vec4 s = texture(u_tex, uv + dir * float(i) * 0.0104);
    if (s.a > 0.6) { hit = vec4(s.rgb / s.a, 1.0); break; }
  }
  o = hit;
}`;

const FS_REMOVEBG = HDR + `
uniform float u_tol; uniform float u_soft; uniform vec4 u_key; uniform int u_useKey; uniform sampler2D u_border;
vec3 lab(vec3 c){ // cheap perceptual-ish space: luma + opponent chroma
  float L = luma(c); return vec3(L, (c.r - c.g) * 0.9, (c.r + c.g - 2.0 * c.b) * 0.45);
}
void main(){
  vec4 c = texture(u_tex, v_uv); vec3 p = lab(unpre(c).rgb);
  float dmin = 1e9;
  if (u_useKey == 1) dmin = distance(p, lab(u_key.rgb));
  else for (int i = 0; i < 40; i++) {
    vec4 b = texture(u_border, vec2((float(i) + 0.5) / 40.0, 0.5));
    if (b.a > 0.5) dmin = min(dmin, distance(p, lab(b.rgb)));
  }
  float a = smoothstep(u_tol, u_tol + u_soft, dmin);
  o = c * a;
}`;

const light = (angleDeg: number, altDeg: number) => {
  const a = (angleDeg * Math.PI) / 180, b = (altDeg * Math.PI) / 180;
  // Photoshop angle: 0° = light from the right, 90° = from the top; y grows downward in texture space
  return [Math.cos(a) * Math.cos(b), -Math.sin(a) * Math.cos(b), Math.sin(b)];
};

function withSdf(e: Effects, src: Tex, fn: (d: Tex) => Tex) {
  const d = sdf(e, src);
  const out = fn(d);
  e.gl.release(d);
  return out;
}

export const layerStyles: Record<string, ExtraFx> = {
  stroke: {
    pad: (p) => (p.position ?? 'outside') === 'outside' ? (p.size ?? 6) + 2 : 2,
    apply: (e, src, p, c) => withSdf(e, src, (d) => e.one(src, 'stroke', FS_STROKE, {
      u_sdf: d, u_col: col4(p.color, '#ffffff'), u_sz: (p.size ?? 6) * c.s, u_pos: ({ outside: 0, inside: 1, center: 2 } as any)[p.position ?? 'outside'] ?? 0, u_op: p.opacity ?? 1,
    })),
  },
  outerGlow: {
    pad: (p) => (p.size ?? 30) + 2,
    apply: (e, src, p, c) => withSdf(e, src, (d) => e.one(src, 'lglow', FS_GLOW, { u_sdf: d, u_col: col4(p.color, '#fff6c8'), u_sz: (p.size ?? 30) * c.s, u_spread: p.spread ?? 0, u_op: p.opacity ?? 0.75, u_inner: 0 })),
  },
  innerGlow: {
    apply: (e, src, p, c) => withSdf(e, src, (d) => e.one(src, 'lglow', FS_GLOW, { u_sdf: d, u_col: col4(p.color, '#fff6c8'), u_sz: (p.size ?? 20) * c.s, u_spread: p.spread ?? 0, u_op: p.opacity ?? 0.75, u_inner: 1 })),
  },
  innerShadow: {
    apply(e, src, p, c) {
      const a = ((p.angle ?? 120) * Math.PI) / 180, dist = (p.distance ?? 8) * c.s;
      return withSdf(e, src, (d) => e.one(src, 'ishadow', FS_INNERSHADOW, {
        u_sdf: d, u_col: col4(p.color, '#000000'), u_off: [-Math.cos(a) * dist, Math.sin(a) * dist], u_sz: (p.size ?? 12) * c.s, u_op: p.opacity ?? 0.6,
      }));
    },
  },
  bevel: {
    apply(e, src, p, c) {
      const styleN = ({ smooth: 0, emboss: 1, chisel: 2 } as any)[p.style ?? 'smooth'] ?? 0;
      return withSdf(e, src, (d0) => {
        // JFA distances are quantised to whole pixels; smooth them so normals are continuous
        const d = e.blur(d0, Math.max(1.2, 0.08 * (p.size ?? 14) * c.s + (p.soften ?? 0) * c.s * 0.5));
        const out = e.one(src, 'bevel', FS_BEVEL, {
        u_sdf: d, u_sz: (p.size ?? 14) * c.s, u_light: light(p.angle ?? 120, p.altitude ?? 30),
        u_hi: [...col4(p.highlight, '#ffffff').slice(0, 3), p.highlightOpacity ?? 0.75], u_sh: [...col4(p.shadow, '#000000').slice(0, 3), p.shadowOpacity ?? 0.6],
        u_style: styleN, u_depth: p.depth ?? 1, u_soft: 1.5,
        });
        e.gl.release(d);
        return out;
      });
    },
  },
  gradientOverlay: {
    apply(e, src, p) {
      const cs = (p.colors ?? ['#ffffff', '#000000']).map((x: string) => col4(x, '#fff'));
      const c3 = cs.length >= 3 ? cs : [cs[0], mixc(cs[0], cs[cs.length - 1]), cs[cs.length - 1]];
      return e.one(src, 'gradover', FS_GRADOVER, {
        u_c0: c3[0], u_c1: c3[1], u_c2: c3[2], u_mid: cs.length >= 3 ? 0.5 : 0.5, u_ang: (((p.angle ?? 90) - 90) * Math.PI) / 180 + Math.PI / 2,
        u_op: p.opacity ?? 1, u_radial: p.type === 'radial' ? 1 : 0,
      });
    },
  },
  dodgeBurn: {
    apply(e, src, p, c) {
      const rs = (p.regions ?? []).slice(0, 12);
      const data = new Array(48).fill(0);
      rs.forEach((r: any, i: number) => {
        data[i * 4] = (r.center[0] - c.rect[0]) * c.s; data[i * 4 + 1] = (r.center[1] - c.rect[1]) * c.s;
        data[i * 4 + 2] = (r.radius ?? 100) * c.s; data[i * 4 + 3] = r.amount ?? 0.5;
      });
      return e.one(src, 'dodgeburn', FS_DODGEBURN, { u_r: data, u_n: rs.length });
    },
  },
  clone: {
    apply(e, src, p, c) {
      const P = (q: number[]) => [(q[0] - c.rect[0]) * c.s, (q[1] - c.rect[1]) * c.s];
      return e.one(src, 'clone', FS_CLONE, { u_from: P(p.from), u_to: P(p.to), u_rad: (p.radius ?? 40) * c.s, u_feather: p.feather ?? 0.5, u_heal: p.heal === false ? 0 : 1 });
    },
  },
  tiltShift: {
    apply(e, src, p, c) {
      const b = e.blur(src, ((p.blur ?? 14) * c.s) / 2);
      const ctr = p.center ?? [c.rect[0] + c.rect[2] / 2, c.rect[1] + c.rect[3] / 2];
      const out = e.one(src, 'maskmix', FS_MASKMIX, {
        u_blur: b, u_kind: 0, u_c: [(ctr[0] - c.rect[0]) * c.s, (ctr[1] - c.rect[1]) * c.s], u_ang: ((p.angle ?? 0) * Math.PI) / 180,
        u_w: (p.width ?? c.rect[3] * 0.25) * c.s, u_f: (p.feather ?? c.rect[3] * 0.2) * c.s,
      });
      e.gl.release(b);
      return out;
    },
  },
  focusBlur: {
    apply(e, src, p, c) {
      const b = e.blur(src, ((p.blur ?? 14) * c.s) / 2);
      const ctr = p.center ?? [c.rect[0] + c.rect[2] / 2, c.rect[1] + c.rect[3] / 2];
      const out = e.one(src, 'maskmix', FS_MASKMIX, {
        u_blur: b, u_kind: 1, u_c: [(ctr[0] - c.rect[0]) * c.s, (ctr[1] - c.rect[1]) * c.s], u_ang: 0,
        u_w: (p.radius ?? Math.min(c.rect[2], c.rect[3]) * 0.25) * c.s, u_f: (p.feather ?? Math.min(c.rect[2], c.rect[3]) * 0.25) * c.s,
      });
      e.gl.release(b);
      return out;
    },
  },
  removeBackground: {
    apply(e, src, p, c) {
      const k = p.color ? col4(p.color, '#fff') : [0, 0, 0, 0];
      const border = e.gl.target(40, 1, true);
      if (!p.color) e.gl.pass('removebg-border', FS_BORDER, { u_tex: src, u_size: [src.w, src.h] }, border);
      let out = e.one(src, 'removebg', FS_REMOVEBG, { u_tol: p.tolerance ?? 0.08, u_soft: p.softness ?? 0.06, u_key: k, u_useKey: p.color ? 1 : 0, u_border: border });
      e.gl.release(border);
      if (p.refine !== false) {
        // tidy the matte edge: a small blur + re-threshold removes speckle and halo
        const b = e.blur(out, 1.2 * c.s);
        const ch = e.one(b, 'choke', FS_CHOKE_LITE, { u_orig: out });
        e.gl.release(b); e.gl.release(out);
        out = ch;
      }
      return out;
    },
  },
};

const FS_CHOKE_LITE = HDR + `
uniform sampler2D u_orig;
void main(){ vec4 b = texture(u_tex, v_uv), s = texture(u_orig, v_uv); float a = clamp((b.a - 0.5) * 2.2 + 0.5, 0.0, 1.0); vec3 col = s.a > 1e-4 ? s.rgb / s.a : vec3(0.0); if (s.a <= 1e-4 && b.a > 1e-4) col = b.rgb / b.a; o = vec4(col * a, a); }`;

function mixc(a: number[], b: number[]) { return a.map((x, i) => (x + b[i]) / 2) as [number, number, number, number]; }
