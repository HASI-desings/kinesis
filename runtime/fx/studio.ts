/**
 * Studio looks: the light and colour finishing that makes motion graphics read as "shot", not "drawn".
 * All passes work on premultiplied textures in layer space; on an adjustment layer they grade the
 * whole frame below.
 */
import type { ExtraFx } from './index.ts';
import { HDR } from '../glsl.ts';
import { parseColor } from '../../src/core/color.ts';

const rgb = (c: string | undefined, d: string) => parseColor(c ?? d).slice(0, 3) as [number, number, number];

// soft-knee threshold: keeps bright areas, with a smooth roll-in instead of a hard cut
const FS_KNEE = HDR + `
uniform float u_thr; uniform float u_knee;
void main(){
  vec4 c = texture(u_tex, v_uv); vec4 u = unpre(c);
  float l = max(u.r, max(u.g, u.b));
  float soft = clamp(l - u_thr + u_knee, 0.0, 2.0 * u_knee);
  soft = soft * soft / (4.0 * u_knee + 1e-5);
  float k = max(soft, l - u_thr) / max(l, 1e-5);
  o = vec4(u.rgb * k * c.a, c.a * clamp(k, 0.0, 1.0));
}`;

// add up to four light textures onto the source, tinted; light spills past the layer's alpha
const FS_LIGHTADD = HDR + `
uniform sampler2D u_l0; uniform sampler2D u_l1; uniform sampler2D u_l2; uniform sampler2D u_l3;
uniform vec4 u_w; uniform vec3 u_tint; uniform float u_k; uniform int u_mode; // 0 add, 1 screen
void main(){
  vec4 a = texture(u_tex, v_uv);
  vec4 L = texture(u_l0, v_uv) * u_w.x + texture(u_l1, v_uv) * u_w.y + texture(u_l2, v_uv) * u_w.z + texture(u_l3, v_uv) * u_w.w;
  vec3 light = L.rgb * u_tint * u_k;
  vec3 rgb = u_mode == 1 ? a.rgb + light * (1.0 - clamp(a.rgb, 0.0, 1.0)) : a.rgb + light;
  float al = max(a.a, clamp(max(light.r, max(light.g, light.b)), 0.0, 1.0));
  o = vec4(rgb, al);
}`;

// film halation: red light blooms into the dark side of high-contrast edges
const FS_HALATION = HDR + `
uniform sampler2D u_l0; uniform vec3 u_tint; uniform float u_k;
void main(){
  vec4 a = texture(u_tex, v_uv); vec4 h = texture(u_l0, v_uv);
  float dark = 1.0 - clamp(luma(unpre(a).rgb), 0.0, 1.0);
  vec3 add = h.rgb * u_tint * u_k * (0.35 + 0.65 * dark);
  o = vec4(a.rgb + add, max(a.a, clamp(luma(add), 0.0, 1.0)));
}`;

// procedural lens flare: core, starburst, anamorphic streak, halo and ghost chain through the optical centre
const FS_FLARE = HDR + `
uniform vec2 u_pos;      // light position (uv)
uniform vec2 u_aspect;   // texture size (px)
uniform float u_bright; uniform vec3 u_col; uniform float u_seed;
uniform float u_ghosts; uniform float u_streak; uniform float u_star; uniform float u_halo; uniform float u_chroma;
vec3 spectrum(float t){ return clamp(abs(fract(t + vec3(0.0, 0.33, 0.67)) * 6.0 - 3.0) - 1.0, 0.0, 1.0); }
void main(){
  vec4 src = texture(u_tex, v_uv);
  float asp = u_aspect.x / u_aspect.y;
  vec2 P = vec2(v_uv.x * asp, v_uv.y), L = vec2(u_pos.x * asp, u_pos.y), C = vec2(0.5 * asp, 0.5);
  vec2 d = P - L; float r = length(d);
  vec3 f = vec3(0.0);
  // core + wide glow
  f += u_col * (exp(-r * 38.0) * 1.6 + exp(-r * 7.0) * 0.35);
  // starburst: thin angular rays, slightly irregular
  float ang = atan(d.y, d.x);
  float rays = pow(abs(cos(ang * 6.0 + u_seed)), 60.0) + 0.6 * pow(abs(cos(ang * 9.0 + u_seed * 1.7)), 140.0);
  f += u_col * rays * exp(-r * 9.0) * u_star;
  // anamorphic streak (horizontal, blue-leaning)
  f += mix(u_col, vec3(0.45, 0.65, 1.0), 0.6) * exp(-abs(d.y) * 220.0) * exp(-abs(d.x) * 1.8) * u_streak;
  // halo ring around the source with chromatic fringe
  float hr = 0.28;
  for (int k = 0; k < 3; k++) {
    float off = (float(k) - 1.0) * 0.006 * u_chroma;
    float ring = exp(-pow((r - hr - off) * 38.0, 2.0));
    f[k] += ring * 0.22 * u_halo;
  }
  // ghosts along the axis light → centre → beyond
  vec2 axis = C - L;
  for (int i = 0; i < 8; i++) {
    if (float(i) >= u_ghosts) break;
    float fi = float(i);
    float t = 0.35 + fi * 0.27 + 0.08 * sin(fi * 3.1 + u_seed);
    vec2 g = L + axis * t * 2.0;
    float rad = 0.018 + 0.05 * fract(sin(fi * 12.9898 + u_seed) * 43758.5453);
    vec3 tint = mix(u_col, spectrum(fi * 0.17 + 0.55), 0.55);
    for (int k = 0; k < 3; k++) {
      float gr = length(P - g) / (rad * (1.0 + (float(k) - 1.0) * 0.06 * u_chroma));
      float disk = smoothstep(1.0, 0.82, gr) * (0.55 + 0.45 * gr); // brighter rim, like real ghosts
      f[k] += disk * tint[k] * 0.09;
    }
  }
  // the flare fades as the source approaches the frame edge from outside
  float edge = smoothstep(-0.25, 0.05, min(min(u_pos.x, 1.0 - u_pos.x), min(u_pos.y, 1.0 - u_pos.y)));
  f *= u_bright * mix(0.25, 1.0, edge);
  vec3 rgb = src.rgb + f * (1.0 - clamp(src.rgb, 0.0, 1.0) * 0.5);
  o = vec4(rgb, max(src.a, clamp(max(f.r, max(f.g, f.b)), 0.0, 1.0)));
}`;

// organic light leaks: slow domain-warped warm blobs, biased to one edge, screened over the image
const FS_LEAK = HDR + `
uniform float u_t; uniform float u_k; uniform float u_scale; uniform float u_seed;
uniform vec3 u_c0; uniform vec3 u_c1; uniform vec3 u_c2; uniform vec2 u_side; uniform vec2 u_aspect;
void main(){
  vec4 src = texture(u_tex, v_uv);
  vec2 p = vec2(v_uv.x * u_aspect.x / u_aspect.y, v_uv.y) / u_scale;
  vec3 q = vec3(p, u_t * 0.15 + u_seed);
  vec2 w = vec2(fbm(q, 4), fbm(q + vec3(5.2, 1.3, 2.7), 4));
  float n = fbm(vec3(p + w * 1.6, u_t * 0.1 + u_seed * 2.0), 5);
  // edge bias: strongest where the leak "enters" the gate
  float side = u_side == vec2(0.0) ? 1.0 : clamp(1.2 - length((v_uv - 0.5) - u_side * 0.55) * 1.4, 0.0, 1.0);
  float m = smoothstep(0.42, 0.78, n) * side;
  vec3 c = mix(mix(u_c0, u_c1, smoothstep(0.45, 0.65, n)), u_c2, smoothstep(0.62, 0.85, n));
  vec3 leak = c * m * u_k;
  vec3 rgb = src.rgb + leak * (1.0 - clamp(src.rgb, 0.0, 1.0));
  o = vec4(rgb, max(src.a, clamp(max(leak.r, max(leak.g, leak.b)), 0.0, 1.0)));
}`;

// colour grade: white balance, lift/gamma/gain, contrast around a pivot, split toning, saturation/vibrance, fade
const FS_GRADE = HDR + `
uniform vec3 u_lift; uniform vec3 u_gamma; uniform vec3 u_gain; uniform vec3 u_wb;
uniform float u_contrast; uniform float u_pivot; uniform float u_sat; uniform float u_vib;
uniform vec3 u_sh; uniform vec3 u_hi; uniform float u_split; uniform float u_balance; uniform float u_fade; uniform float u_amount;
void main(){
  vec4 c = texture(u_tex, v_uv); vec4 u = unpre(c); vec3 x = u.rgb;
  vec3 orig = x;
  x *= u_wb;
  x = u_gain * (x + u_lift * (1.0 - x));
  x = pow(max(x, 0.0), 1.0 / max(u_gamma, vec3(0.01)));
  x = (x - u_pivot) * (1.0 + u_contrast) + u_pivot;
  float l = luma(x);
  // split toning: tint shadows and highlights separately, weighted around the balance point
  float hw = smoothstep(u_balance - 0.35, u_balance + 0.35, l);
  x += (u_sh - 0.5) * (1.0 - hw) * u_split + (u_hi - 0.5) * hw * u_split;
  l = luma(x);
  float s = max(x.r, max(x.g, x.b)) - min(x.r, min(x.g, x.b));
  float sat = (1.0 + u_sat) * (1.0 + u_vib * (1.0 - s));
  x = mix(vec3(l), x, sat);
  x = mix(x, vec3(0.5) + (x - 0.5) * (1.0 - u_fade * 0.5), u_fade);
  x = mix(orig, clamp(x, 0.0, 1.0), u_amount);
  o = pre(vec4(x, u.a));
}`;

// 3D LUT stored as an N²×N strip: x = r + b·N, y = g; trilinear via two bilinear fetches
const FS_LUT = HDR + `
uniform sampler2D u_lut; uniform float u_n; uniform float u_amount;
vec3 lut(vec3 c){
  float N = u_n; c = clamp(c, 0.0, 1.0);
  float b = c.b * (N - 1.0); float b0 = floor(b); float b1 = min(b0 + 1.0, N - 1.0); float f = b - b0;
  float x = c.r * (N - 1.0) + 0.5, y = (c.g * (N - 1.0) + 0.5) / N;
  vec3 s0 = texture(u_lut, vec2((x + b0 * N) / (N * N), y)).rgb;
  vec3 s1 = texture(u_lut, vec2((x + b1 * N) / (N * N), y)).rgb;
  return mix(s0, s1, f);
}
void main(){ vec4 c = texture(u_tex, v_uv); vec4 u = unpre(c); o = pre(vec4(mix(u.rgb, lut(u.rgb), u_amount), u.a)); }`;

/** Named grades: starting points an agent can pick by mood, then tweak. */
export const LOOKS: Record<string, Record<string, any>> = {
  neutral: {},
  tealOrange: { split: 0.35, shadows: '#1f6f7a', highlights: '#f0a060', contrast: 0.12, saturation: 0.08, balance: 0.5 },
  blockbuster: { split: 0.4, shadows: '#174e66', highlights: '#ffb070', contrast: 0.22, saturation: 0.05, lift: [-0.02, 0, 0.02], vibrance: 0.2 },
  film: { contrast: 0.08, fade: 0.18, saturation: -0.12, split: 0.2, shadows: '#3a5a60', highlights: '#f5d7a8', gamma: [1.02, 1, 0.97] },
  kodak: { temperature: 0.18, contrast: 0.14, saturation: 0.1, split: 0.18, shadows: '#4a3a30', highlights: '#ffd9a0', fade: 0.06 },
  bleachBypass: { saturation: -0.55, contrast: 0.35, gamma: [0.95, 0.95, 0.95] },
  noir: { saturation: -1, contrast: 0.38, fade: 0.04 },
  warm: { temperature: 0.3, saturation: 0.05, split: 0.12, highlights: '#ffcf8a' },
  cool: { temperature: -0.3, tint: 0.05, split: 0.15, shadows: '#20466e' },
  pastel: { fade: 0.35, saturation: -0.2, contrast: -0.12, lift: [0.04, 0.03, 0.05] },
  matrix: { split: 0.35, shadows: '#1c3f22', highlights: '#c8f0b0', saturation: -0.25, contrast: 0.2 },
  crossProcess: { split: 0.45, shadows: '#1a4f7a', highlights: '#f8ff9a', contrast: 0.25, saturation: 0.25 },
  vintage: { fade: 0.28, temperature: 0.22, saturation: -0.3, split: 0.25, shadows: '#4d3b5e', highlights: '#f3d9a0', contrast: -0.05 },
  moody: { contrast: 0.18, saturation: -0.2, lift: [-0.03, -0.02, 0], split: 0.25, shadows: '#1b2a3a', highlights: '#d9c2a0', gamma: [0.95, 0.95, 0.97] },
};

const v3 = (x: any, d: number): [number, number, number] => (Array.isArray(x) ? [x[0], x[1], x[2]] : [x ?? d, x ?? d, x ?? d]);

export const studio: Record<string, ExtraFx> = {
  bloom: {
    pad: (p) => (p.radius ?? 60) * 2.5,
    apply(e, src, p, c) {
      const g = e.gl;
      const bright = e.one(src, 'knee', FS_KNEE, { u_thr: p.threshold ?? 0.7, u_knee: p.knee ?? 0.25 });
      const R = (p.radius ?? 60) * c.s;
      // four octaves of blur, wide ones weighted less: energy falls off like a real lens
      const L = [R * 0.06, R * 0.18, R * 0.45, R].map((r) => e.blur(bright, r / 2));
      g.release(bright);
      const out = e.one(src, 'lightadd', FS_LIGHTADD, {
        u_l0: L[0], u_l1: L[1], u_l2: L[2], u_l3: L[3], u_w: [0.5, 0.45, 0.35, 0.25],
        u_tint: rgb(p.color, '#ffffff'), u_k: p.intensity ?? 1, u_mode: p.mode === 'add' ? 0 : 1,
      });
      L.forEach((t) => g.release(t));
      return out;
    },
  },

  anamorphicStreaks: {
    pad: (p) => (p.length ?? 400) * 1.2,
    apply(e, src, p, c) {
      const g = e.gl;
      const bright = e.one(src, 'knee', FS_KNEE, { u_thr: p.threshold ?? 0.75, u_knee: 0.1 });
      const len = (p.length ?? 400) * c.s;
      const a = e.blur(bright, len / 2, 'horizontal');
      const b = e.blur(bright, len / 8, 'horizontal');
      g.release(bright);
      const out = e.one(src, 'lightadd', FS_LIGHTADD, { u_l0: a, u_l1: b, u_l2: a, u_l3: a, u_w: [2.2, 1.2, 0, 0], u_tint: rgb(p.color, '#5a8dff'), u_k: p.intensity ?? 1, u_mode: 0 });
      g.release(a); g.release(b);
      return out;
    },
  },

  halation: {
    pad: (p) => (p.radius ?? 18) * 2.5,
    apply(e, src, p, c) {
      const g = e.gl;
      const bright = e.one(src, 'knee', FS_KNEE, { u_thr: p.threshold ?? 0.6, u_knee: 0.2 });
      const h = e.blur(bright, ((p.radius ?? 18) * c.s) / 2);
      g.release(bright);
      const out = e.one(src, 'halation', FS_HALATION, { u_l0: h, u_tint: rgb(p.color, '#ff3a12'), u_k: p.intensity ?? 0.8 });
      g.release(h);
      return out;
    },
  },

  lensFlare: {
    generator: true,
    apply(e, src, p, c) {
      const r = c.rect;
      const pos = p.position ?? [r[0] + r[2] * 0.7, r[1] + r[3] * 0.3];
      return e.one(src, 'flare', FS_FLARE, {
        u_pos: [(pos[0] - r[0]) / r[2], (pos[1] - r[1]) / r[3]], u_aspect: [src.w, src.h],
        u_bright: p.brightness ?? 1, u_col: rgb(p.color, '#ffd9a8'), u_seed: p.seed ?? 1.3,
        u_ghosts: p.ghosts ?? 6, u_streak: p.streak ?? 0.8, u_star: p.starburst ?? 0.6, u_halo: p.halo ?? 1, u_chroma: p.chroma ?? 1,
      });
    },
  },

  lightLeak: {
    generator: true,
    time: (p) => (p.speed ?? 1) !== 0,
    apply(e, src, p, c) {
      const cols = (p.colors ?? ['#ff5a1f', '#ffb347', '#fff1c1']).map((x: string) => rgb(x, '#ffffff'));
      const side: Record<string, [number, number]> = { left: [-1, 0], right: [1, 0], top: [0, -1], bottom: [0, 1], none: [0, 0] };
      return e.one(src, 'leak', FS_LEAK, {
        u_t: (c.frame / c.fps) * (p.speed ?? 1), u_k: p.intensity ?? 0.9, u_scale: p.scale ?? 0.9, u_seed: p.seed ?? 2,
        u_c0: cols[0], u_c1: cols[1] ?? cols[0], u_c2: cols[2] ?? cols[1] ?? cols[0], u_side: side[p.side ?? 'left'] ?? [0, 0], u_aspect: [src.w, src.h],
      });
    },
  },

  colorGrade: {
    apply(e, src, p) {
      const q = { ...(LOOKS[p.look ?? 'neutral'] ?? {}), ...p };
      const temp = q.temperature ?? 0, tint = q.tint ?? 0;
      // white balance as channel gains (warm = more red, less blue; tint = magenta/green)
      const wb: [number, number, number] = [1 + temp * 0.18 + tint * 0.05, 1 - tint * 0.12, 1 - temp * 0.2 + tint * 0.05];
      return e.one(src, 'grade', FS_GRADE, {
        u_lift: v3(q.lift, 0), u_gamma: v3(q.gamma, 1), u_gain: v3(q.gain, 1), u_wb: wb,
        u_contrast: q.contrast ?? 0, u_pivot: q.pivot ?? 0.45, u_sat: q.saturation ?? 0, u_vib: q.vibrance ?? 0,
        u_sh: rgb(q.shadows, '#808080'), u_hi: rgb(q.highlights, '#808080'), u_split: q.split ?? 0, u_balance: q.balance ?? 0.5,
        u_fade: q.fade ?? 0, u_amount: q.amount ?? 1,
      });
    },
  },

  lut: {
    apply(e, src, p, c) {
      const d = c.assets?.extra?.('lut', p.src) as { size: number; tex?: any; data: number[] } | undefined;
      if (!d) throw Object.assign(new Error(`LUT "${p.src}" was not loaded`), { code: 'E_ASSET', hint: "fx.lut({ src: 'grade.cube' }) — path relative to the scene file" });
      if (!d.tex) {
        const N = d.size, arr = new Float32Array(N * N * N * 4);
        for (let b = 0; b < N; b++) for (let gg = 0; gg < N; gg++) for (let r = 0; r < N; r++) {
          const i = r + gg * N + b * N * N, o = (gg * N * N + b * N + r) * 4;
          arr[o] = d.data[i * 3]; arr[o + 1] = d.data[i * 3 + 1]; arr[o + 2] = d.data[i * 3 + 2]; arr[o + 3] = 1;
        }
        d.tex = e.gl.data(N * N, N, arr);
      }
      return e.one(src, 'lut', FS_LUT, { u_lut: d.tex, u_n: d.size, u_amount: p.amount ?? 1 });
    },
  },
};
