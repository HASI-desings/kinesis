/**
 * Edit-style effects: the punchy, rhythmic looks of music videos, trailers and social edits.
 * Everything that "jitters" is a pure function of time + seed, so renders stay pixel-identical.
 */
import type { ExtraFx } from './index.ts';
import { HDR } from '../glsl.ts';
import { parseColor } from '../../src/core/color.ts';
import { fbm1, hashFloat } from '../../src/core/noise.ts';

const rgb = (c: string | undefined, d: string) => parseColor(c ?? d).slice(0, 3) as [number, number, number];

// full-frame transform: used by camera shake and zoom punches (edges mirror so nothing goes black)
const FS_XFORM = HDR + `
uniform vec2 u_off; uniform float u_scale; uniform float u_rot; uniform vec2 u_anchor; uniform int u_edge; uniform vec2 u_blur;
vec4 samp(vec2 uv){
  if (u_edge == 0) { uv = abs(uv); uv = 1.0 - abs(1.0 - mod(uv, 2.0)); }
  else if (u_edge == 2 && (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0)) return vec4(0.0);
  return texture(u_tex, uv);
}
vec2 inv(vec2 uv, float k){
  vec2 p = uv * u_size - u_anchor - u_off * k;
  float c = cos(-u_rot * k), s = sin(-u_rot * k);
  p = vec2(c * p.x - s * p.y, s * p.x + c * p.y) / mix(1.0, u_scale, k);
  return (p + u_anchor) / u_size;
}
void main(){
  // a few taps along the move = motion blur on hits
  vec4 acc = vec4(0.0);
  for (int i = 0; i < 6; i++) { float k = 1.0 - float(i) / 6.0 * u_blur.x; acc += samp(inv(v_uv, k)); }
  o = acc / 6.0;
}`;

const FS_VHS = HDR + `
uniform float u_t; uniform float u_amount; uniform float u_noise; uniform float u_track; uniform float u_bleed; uniform float u_scan;
vec3 rgb2yiq(vec3 c){ return vec3(dot(c, vec3(0.299, 0.587, 0.114)), dot(c, vec3(0.596, -0.274, -0.322)), dot(c, vec3(0.211, -0.523, 0.312))); }
vec3 yiq2rgb(vec3 c){ return vec3(c.x + 0.956 * c.y + 0.621 * c.z, c.x - 0.272 * c.y - 0.647 * c.z, c.x - 1.106 * c.y + 1.703 * c.z); }
void main(){
  vec2 uv = v_uv;
  float line = floor(uv.y * u_size.y / 2.0);
  // per-line jitter + a rolling tracking band that tears the picture sideways
  float j = (hash12(vec2(line, floor(u_t * 30.0))) - 0.5) * 0.0025 * u_amount;
  float band = fract(u_t * 0.12 * u_track + 0.3);
  float inBand = exp(-pow((uv.y - band) * 18.0, 2.0)) * u_track;
  uv.x += j + inBand * 0.03 * sin(uv.y * 240.0 + u_t * 20.0);
  // chroma bleeds sideways (tape has far less colour bandwidth than luma)
  vec3 y = rgb2yiq(unpre(texture(u_tex, uv)).rgb);
  vec2 iq = vec2(0.0);
  for (int k = -4; k <= 4; k++) iq += rgb2yiq(unpre(texture(u_tex, uv + vec2(float(k) * 0.0022 * u_bleed - 0.004 * u_bleed, 0.0))).rgb).yz;
  iq /= 9.0;
  vec3 c = yiq2rgb(vec3(y.x, iq));
  // noise, head-switching hiss at the bottom, scanlines, soft crush
  float n = hash12(uv * u_size + u_t * 113.0) - 0.5;
  c += n * 0.12 * u_noise + inBand * 0.25 * (hash12(vec2(uv.y * 900.0, u_t)) - 0.3);
  c += smoothstep(0.965, 1.0, v_uv.y) * (hash12(vec2(v_uv.x * 50.0, u_t * 7.0)) - 0.5) * 0.6 * u_amount;
  c *= 1.0 - u_scan * 0.18 * (0.5 + 0.5 * sin(v_uv.y * u_size.y * 3.14159));
  c = mix(unpre(texture(u_tex, v_uv)).rgb, c, u_amount);
  float a = texture(u_tex, v_uv).a;
  o = vec4(clamp(c, 0.0, 1.0) * a, a);
}`;

// datamosh-style: blocks get stuck and smear along drifting vectors, refreshing in bursts
const FS_MOSH = HDR + `
uniform float u_step; uniform float u_amount; uniform float u_block; uniform float u_seed; uniform float u_dist;
void main(){
  vec2 b = floor(v_uv * u_size / u_block);
  float h = hash12(b + u_seed * 17.0);
  float stuck = step(1.0 - u_amount, hash12(b * 1.31 + vec2(u_step * 0.37, u_seed)));
  vec2 dir = vec2(hash12(b + vec2(3.1, u_step)), hash12(b + vec2(7.7, u_step))) - 0.5;
  float age = fract(u_step * 0.13 + h);
  vec2 off = dir * u_dist * age * stuck / u_size;
  vec4 c = texture(u_tex, v_uv - off);
  // stuck blocks lose detail: sample the block centre and mix (macroblock look)
  vec4 blockC = texture(u_tex, (b + 0.5) * u_block / u_size - off);
  o = mix(c, blockC, stuck * 0.55);
}`;

const FS_SPEEDLINES = HDR + `
uniform vec2 u_c; uniform float u_count; uniform float u_inner; uniform float u_thick; uniform float u_step; uniform float u_seed; uniform vec3 u_col; uniform float u_op;
void main(){
  vec4 src = texture(u_tex, v_uv);
  vec2 p = v_uv * u_size - u_c; float r = length(p); float a = atan(p.y, p.x) / 6.2831853 + 0.5;
  float cell = floor(a * u_count); float f = fract(a * u_count);
  float h1 = hash12(vec2(cell, u_step + u_seed)), h2 = hash12(vec2(cell * 1.7, u_step * 1.3 + u_seed));
  float w = u_thick * (0.2 + h1) ;
  float line = smoothstep(w, w * 0.4, abs(f - 0.5)) * step(0.35, h2);
  float start = u_inner * (0.85 + h2 * 0.5) * min(u_size.x, u_size.y) * 0.5;
  float m = line * smoothstep(start, start * 1.15, r) * u_op;
  o = vec4(src.rgb * (1.0 - m) + u_col * m, max(src.a, m));
}`;

const FS_HALFTONE = HDR + `
uniform float u_cell; uniform float u_ang; uniform int u_color; uniform vec3 u_ink; uniform vec3 u_paper;
float dots(vec2 px, float ang, float v){
  float c = cos(ang), s = sin(ang); vec2 q = vec2(c * px.x - s * px.y, s * px.x + c * px.y) / u_cell;
  vec2 f = fract(q) - 0.5; float r = sqrt(clamp(v, 0.0, 1.0)) * 0.62;
  return smoothstep(r + 0.04, r - 0.04, length(f));
}
void main(){
  vec4 c = texture(u_tex, v_uv); vec4 u = unpre(c); vec2 px = v_uv * u_size;
  vec3 outc;
  if (u_color == 1) {
    vec3 cmy = 1.0 - u.rgb;
    outc = 1.0 - vec3(dots(px, u_ang + 0.26, cmy.r), dots(px, u_ang + 1.31, cmy.g), dots(px, u_ang, cmy.b));
  } else {
    float d = dots(px, u_ang, 1.0 - luma(u.rgb));
    outc = mix(u_paper, u_ink, d);
  }
  o = pre(vec4(outc, u.a));
}`;

const FS_POSTER = HDR + `
uniform float u_levels;
void main(){ vec4 u = unpre(texture(u_tex, v_uv)); o = pre(vec4(floor(u.rgb * u_levels + 0.5) / u_levels, u.a)); }`;

const FS_SCAN = HDR + `
uniform float u_count; uniform float u_k; uniform float u_roll;
void main(){ vec4 c = texture(u_tex, v_uv); float s = 0.5 + 0.5 * sin((v_uv.y + u_roll) * u_count * 6.2831853); o = vec4(c.rgb * (1.0 - u_k * s), c.a); }`;

const FS_KALEI = HDR + `
uniform vec2 u_c; uniform float u_seg; uniform float u_ang;
void main(){
  vec2 p = v_uv * u_size - u_c; float r = length(p); float a = atan(p.y, p.x) - u_ang;
  float seg = 6.2831853 / u_seg; a = mod(a, seg); if (a > seg * 0.5) a = seg - a;
  a += u_ang;
  vec2 q = u_c + vec2(cos(a), sin(a)) * r;
  o = texture(u_tex, clamp(q / u_size, 0.0, 1.0));
}`;

const FS_MIRROR = HDR + `
uniform int u_axis;
void main(){ vec2 uv = v_uv; if (u_axis == 0 || u_axis == 2) uv.x = uv.x > 0.5 ? 1.0 - uv.x : uv.x; if (u_axis == 1 || u_axis == 2) uv.y = uv.y > 0.5 ? 1.0 - uv.y : uv.y; o = texture(u_tex, uv); }`;

const FS_FLASH = HDR + `
uniform vec3 u_col; uniform float u_k;
void main(){ vec4 c = texture(u_tex, v_uv); o = vec4(c.rgb * (1.0 - u_k) + u_col * u_k, c.a * (1.0 - u_k) + u_k); }`;

const FS_SPLIT = HDR + `
uniform vec2 u_off;
void main(){ vec4 r = texture(u_tex, v_uv + u_off / u_size), g = texture(u_tex, v_uv), b = texture(u_tex, v_uv - u_off / u_size); o = vec4(r.r, g.g, b.b, max(r.a, max(g.a, b.a))); }`;

/** Envelope from hit times: each hit jumps to 1 then decays exponentially. */
export function hitEnvelope(t: number, hits: number[] = [], decay = 0.18) {
  let v = 0;
  for (const h of hits) if (t >= h) v = Math.max(v, Math.exp(-(t - h) / Math.max(1e-3, decay)));
  return v;
}

const EDGE: Record<string, number> = { mirror: 0, clamp: 1, transparent: 2 };

export const funk: Record<string, ExtraFx> = {
  transform: {
    apply(e, src, p, c) {
      const anchor = p.anchor ? [(p.anchor[0] - c.rect[0]) * c.s, (p.anchor[1] - c.rect[1]) * c.s] : [src.w / 2, src.h / 2];
      const off = p.position ?? [0, 0];
      return e.one(src, 'xform', FS_XFORM, { u_off: [off[0] * c.s, off[1] * c.s], u_scale: p.scale ?? 1, u_rot: ((p.rotation ?? 0) * Math.PI) / 180, u_anchor: anchor, u_edge: EDGE[p.edges ?? 'mirror'] ?? 0, u_blur: [p.motionBlur ?? 0, 0] });
    },
  },
  cameraShake: {
    time: () => true,
    apply(e, src, p, c) {
      const t = c.frame / c.fps, seed = p.seed ?? 7, f = p.frequency ?? 6;
      const k = (p.amount ?? 0) + (p.hitAmount ?? 30) * hitEnvelope(t, p.hits, p.decay ?? 0.25);
      const dx = fbm1(t * f, `${seed}x`, 2) * k, dy = fbm1(t * f, `${seed}y`, 2) * k;
      const rot = fbm1(t * f * 0.7, `${seed}r`, 2) * (p.rotation ?? 0.6) * (k / Math.max(1, (p.amount ?? 0) + (p.hitAmount ?? 30)));
      return e.one(src, 'xform', FS_XFORM, {
        u_off: [dx * c.s, dy * c.s], u_scale: 1 + (Math.abs(k) / Math.max(src.w / c.s, 1)) * 2.2, u_rot: (rot * Math.PI) / 180,
        u_anchor: [src.w / 2, src.h / 2], u_edge: 0, u_blur: [Math.min(1, (p.motionBlur ?? 0.6) * (k > 1 ? 1 : 0)), 0],
      });
    },
  },
  zoomPunch: {
    time: () => true,
    apply(e, src, p, c) {
      const t = c.frame / c.fps;
      const env = hitEnvelope(t, p.hits, p.decay ?? 0.22);
      return e.one(src, 'xform', FS_XFORM, { u_off: [0, 0], u_scale: 1 + (p.amount ?? 0.12) * env, u_rot: (((p.rotation ?? 0) * env) * Math.PI) / 180, u_anchor: [src.w / 2, src.h / 2], u_edge: 0, u_blur: [(p.motionBlur ?? 0.5) * env, 0] });
    },
  },
  flash: {
    time: () => true,
    apply(e, src, p, c) {
      const t = c.frame / c.fps;
      const k = hitEnvelope(t, p.hits ?? p.at, p.decay ?? 0.08) * (p.intensity ?? 1);
      if (k < 0.002) return e.copy(src);
      return e.one(src, 'flash', FS_FLASH, { u_col: rgb(p.color, '#ffffff'), u_k: Math.min(1, k) });
    },
  },
  rgbSplit: {
    time: (p) => !!p.jitter,
    pad: (p) => (p.amount ?? 8) * 2,
    apply(e, src, p, c) {
      const t = c.frame / c.fps;
      const jit = p.jitter ? 1 + fbm1(t * 12, 'split', 2) * p.jitter : 1;
      const k = ((p.amount ?? 8) + (p.hitAmount ?? 0) * hitEnvelope(t, p.hits, p.decay ?? 0.15)) * jit * c.s;
      const a = ((p.angle ?? 0) * Math.PI) / 180;
      return e.one(src, 'split', FS_SPLIT, { u_off: [Math.cos(a) * k, Math.sin(a) * k] });
    },
  },
  vhs: {
    time: () => true,
    apply(e, src, p, c) {
      return e.one(src, 'vhs', FS_VHS, { u_t: c.frame / c.fps, u_amount: p.amount ?? 1, u_noise: p.noise ?? 0.6, u_track: p.tracking ?? 0.6, u_bleed: p.bleed ?? 1, u_scan: p.scanlines ?? 0.7 });
    },
  },
  datamosh: {
    time: () => true,
    apply(e, src, p, c) {
      const step = Math.floor((c.frame / c.fps) * (p.fps ?? 12));
      return e.one(src, 'mosh', FS_MOSH, { u_step: step, u_amount: p.amount ?? 0.35, u_block: Math.max(2, (p.blockSize ?? 24) * c.s), u_seed: p.seed ?? 1, u_dist: (p.distance ?? 60) * c.s });
    },
  },
  speedLines: {
    generator: true,
    time: () => true,
    apply(e, src, p, c) {
      const ctr = p.center ?? [c.rect[0] + c.rect[2] / 2, c.rect[1] + c.rect[3] / 2];
      return e.one(src, 'speedlines', FS_SPEEDLINES, {
        u_c: [(ctr[0] - c.rect[0]) * c.s, (ctr[1] - c.rect[1]) * c.s], u_count: p.count ?? 120, u_inner: p.inner ?? 0.55,
        u_thick: p.thickness ?? 0.25, u_step: Math.floor((c.frame / c.fps) * (p.fps ?? 24)), u_seed: p.seed ?? 1, u_col: rgb(p.color, '#ffffff'), u_op: p.opacity ?? 0.9,
      });
    },
  },
  halftone: {
    apply(e, src, p, c) {
      return e.one(src, 'halftone', FS_HALFTONE, { u_cell: Math.max(2, (p.size ?? 10) * c.s), u_ang: ((p.angle ?? 45) * Math.PI) / 180, u_color: p.mode === 'color' ? 1 : 0, u_ink: rgb(p.ink, '#111111'), u_paper: rgb(p.paper, '#f4efe4') });
    },
  },
  posterize: { apply: (e, src, p) => e.one(src, 'poster', FS_POSTER, { u_levels: Math.max(1, (p.levels ?? 6) - 1) }) },
  scanlines: {
    time: (p) => (p.roll ?? 0) !== 0,
    apply: (e, src, p, c) => e.one(src, 'scan', FS_SCAN, { u_count: (p.count ?? 270) * (src.h / (c.rect[3] * c.s)) , u_k: p.intensity ?? 0.25, u_roll: ((c.frame / c.fps) * (p.roll ?? 0)) % 1 }),
  },
  kaleidoscope: {
    apply(e, src, p, c) {
      const ctr = p.center ?? [c.rect[0] + c.rect[2] / 2, c.rect[1] + c.rect[3] / 2];
      return e.one(src, 'kalei', FS_KALEI, { u_c: [(ctr[0] - c.rect[0]) * c.s, (ctr[1] - c.rect[1]) * c.s], u_seg: Math.max(2, p.segments ?? 6), u_ang: ((p.angle ?? 0) * Math.PI) / 180 });
    },
  },
  mirror: { apply: (e, src, p) => e.one(src, 'mirror', FS_MIRROR, { u_axis: ({ x: 0, y: 1, both: 2 } as any)[p.axis ?? 'x'] ?? 0 }) },
};

export { hashFloat };
