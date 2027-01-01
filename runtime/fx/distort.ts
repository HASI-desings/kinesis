/**
 * Distortion: every pass is an inverse map — for each output pixel, find where to sample the source.
 * Positions/radii are layer-space px (like every other effect param) and survive draft/final scales.
 */
import type { ExtraFx } from './index.ts';
import type { Tex } from '../gl.ts';
import { HDR } from '../glsl.ts';

const FS_RIPPLE = HDR + `
uniform vec2 u_c; uniform float u_amp; uniform float u_len; uniform float u_phase; uniform float u_decay; uniform float u_ring; uniform float u_ringW;
void main(){
  vec2 px = v_uv * u_size; vec2 d = px - u_c; float r = length(d);
  float env = u_decay > 0.0 ? exp(-r / u_decay) : 1.0;
  if (u_ring >= 0.0) env *= exp(-pow((r - u_ring) / u_ringW, 2.0)); // expanding shockwave band
  float w = sin(r / u_len * 6.2831853 - u_phase) * u_amp * env;
  vec2 dir = r > 1e-3 ? d / r : vec2(0.0);
  o = texture(u_tex, (px - dir * w) / u_size);
}`;

const FS_TWIRL = HDR + `
uniform vec2 u_c; uniform float u_ang; uniform float u_rad;
void main(){
  vec2 px = v_uv * u_size; vec2 d = px - u_c; float r = length(d);
  float t = clamp(1.0 - r / u_rad, 0.0, 1.0); float a = u_ang * t * t;
  float cs = cos(a), sn = sin(a);
  o = texture(u_tex, (u_c + vec2(cs * d.x - sn * d.y, sn * d.x + cs * d.y)) / u_size);
}`;

const FS_BULGE = HDR + `
uniform vec2 u_c; uniform float u_rad; uniform float u_amt;
void main(){
  vec2 px = v_uv * u_size; vec2 d = px - u_c; float r = length(d) / u_rad;
  if (r < 1.0) { float k = pow(r, u_amt >= 0.0 ? 1.0 + u_amt * 1.5 : 1.0 / (1.0 - u_amt * 1.5)); float sm = smoothstep(1.0, 0.0, r); d *= mix(1.0, k / max(r, 1e-4), sm); }
  o = texture(u_tex, (u_c + d) / u_size);
}`;

const FS_LENS = HDR + `
uniform float u_k; uniform float u_zoom; uniform float u_fringe;
vec2 dist(vec2 uv, float k){ vec2 d = uv - 0.5; float a = u_size.x / u_size.y; d.x *= a; float r2 = dot(d, d); d *= (1.0 + k * r2) / u_zoom; d.x /= a; return d + 0.5; }
void main(){
  vec4 c;
  c.r = texture(u_tex, dist(v_uv, u_k * (1.0 + u_fringe))).r;
  c.ga = texture(u_tex, dist(v_uv, u_k)).ga;
  c.b = texture(u_tex, dist(v_uv, u_k * (1.0 - u_fringe))).b;
  o = c;
}`;

const FS_DISPMAP = HDR + `
uniform sampler2D u_map; uniform vec2 u_amt; uniform int u_ch; uniform int u_wrap;
void main(){
  vec4 m = texture(u_map, u_wrap == 1 ? fract(v_uv) : v_uv);
  float v = u_ch == 0 ? luma(m.rgb) : u_ch == 1 ? m.r : u_ch == 2 ? m.g : m.b;
  vec2 off = (vec2(u_ch == 4 ? m.r : v, u_ch == 4 ? m.g : v) - 0.5) * 2.0 * u_amt;
  o = texture(u_tex, v_uv + off / u_size);
}`;

// mesh warp: grid of offsets (tex px) sampled bilinearly; three fixed-point steps invert the forward warp
const FS_MESH = HDR + `
uniform sampler2D u_grid;
void main(){
  vec2 x = v_uv;
  for (int i = 0; i < 4; i++) { vec2 off = texture(u_grid, x).xy; x = v_uv - off / u_size; }
  o = texture(u_tex, x);
}`;

// puppet pins: rigid moving-least-squares (Schaefer et al.) from the deformed pins back to the rest pins
const FS_PUPPET = HDR + `
uniform float u_pins[64]; uniform int u_n; uniform float u_alpha;
vec2 cmul(vec2 a, vec2 b){ return vec2(a.x * b.x - a.y * b.y, a.x * b.y + a.y * b.x); }
vec2 conj2(vec2 a){ return vec2(a.x, -a.y); }
void main(){
  vec2 v = v_uv * u_size;
  float ws = 0.0; vec2 qs = vec2(0.0), ps = vec2(0.0);
  float w[16];
  for (int i = 0; i < 16; i++) {
    if (i >= u_n) break;
    vec2 q = vec2(u_pins[i * 4 + 2], u_pins[i * 4 + 3]), p = vec2(u_pins[i * 4], u_pins[i * 4 + 1]);
    float d2 = dot(q - v, q - v);
    if (d2 < 1e-4) { o = texture(u_tex, p / u_size); return; }
    w[i] = 1.0 / pow(d2, u_alpha); ws += w[i]; qs += w[i] * q; ps += w[i] * p;
  }
  qs /= ws; ps /= ws;
  vec2 d = v - qs, fr = vec2(0.0);
  for (int i = 0; i < 16; i++) {
    if (i >= u_n) break;
    vec2 q = vec2(u_pins[i * 4 + 2], u_pins[i * 4 + 3]) - qs, p = vec2(u_pins[i * 4], u_pins[i * 4 + 1]) - ps;
    fr += w[i] * cmul(p, conj2(q));
  }
  vec2 src = length(fr) > 1e-6 ? length(d) * normalize(cmul(fr, d)) + ps : d + ps;
  o = texture(u_tex, src / u_size);
}`;

const px = (p: number[] | undefined, c: { rect: number[]; s: number }, d: number[]) => {
  const q = p ?? d;
  return [(q[0] - c.rect[0]) * c.s, (q[1] - c.rect[1]) * c.s];
};
const centre = (c: { rect: number[] }) => [c.rect[0] + c.rect[2] / 2, c.rect[1] + c.rect[3] / 2];

const mapCache = new WeakMap<object, Tex>();

export const distort: Record<string, ExtraFx> = {
  ripple: {
    time: (p) => (p.speed ?? 240) !== 0,
    pad: (p) => p.amplitude ?? 12,
    apply(e, src, p, c) {
      const t = c.frame / c.fps;
      const ring = p.shockwave ? (t - (p.start ?? 0)) * (p.speed ?? 900) * c.s : -1;
      return e.one(src, 'ripple', FS_RIPPLE, {
        u_c: px(p.center, c, centre(c)), u_amp: (p.amplitude ?? 12) * c.s * (p.shockwave ? Math.max(0, 1 - (t - (p.start ?? 0)) / (p.life ?? 1.2)) : 1),
        u_len: (p.wavelength ?? 80) * c.s, u_phase: p.shockwave ? 0 : (t * (p.speed ?? 240)) / (p.wavelength ?? 80) * Math.PI * 2,
        u_decay: (p.decay ?? 0) * c.s, u_ring: ring, u_ringW: (p.width ?? 90) * c.s,
      });
    },
  },
  twirl: {
    apply(e, src, p, c) {
      return e.one(src, 'twirl', FS_TWIRL, { u_c: px(p.center, c, centre(c)), u_ang: ((p.angle ?? 180) * Math.PI) / 180, u_rad: (p.radius ?? Math.min(c.rect[2], c.rect[3]) / 2) * c.s });
    },
  },
  bulge: {
    apply(e, src, p, c) {
      return e.one(src, 'bulge', FS_BULGE, { u_c: px(p.center, c, centre(c)), u_rad: (p.radius ?? Math.min(c.rect[2], c.rect[3]) / 3) * c.s, u_amt: Math.max(-0.95, Math.min(0.95, p.amount ?? 0.5)) });
    },
  },
  lensDistortion: {
    apply(e, src, p) {
      const k = p.amount ?? -0.2; // negative = barrel (GoPro), positive = pincushion
      return e.one(src, 'lensdist', FS_LENS, { u_k: k, u_zoom: p.zoom ?? 1 + Math.max(0, -k) * 0.25, u_fringe: p.fringe ?? 0.04 });
    },
  },
  displacementMap: {
    pad: (p) => Math.max(...[].concat(p.amount ?? 20).map(Math.abs)),
    apply(e, src, p, c) {
      const img = c.assets?.image(p.src);
      if (!img) throw Object.assign(new Error(`Displacement map "${p.src}" was not loaded`), { code: 'E_ASSET', hint: "fx.displacementMap({ src: 'map.png', amount: 30 })" });
      let t = mapCache.get(img as object);
      if (!t) { t = e.gl.upload(img as any); mapCache.set(img as object, t); }
      const a = Array.isArray(p.amount) ? p.amount : [p.amount ?? 20, p.amount ?? 20];
      const ch: Record<string, number> = { luma: 0, r: 1, g: 2, b: 3, rg: 4 };
      return e.one(src, 'dispmap', FS_DISPMAP, { u_map: t, u_amt: [a[0] * c.s, a[1] * c.s], u_ch: ch[p.channel ?? 'luma'] ?? 0, u_wrap: p.tile ? 1 : 0 });
    },
  },
  meshWarp: {
    pad: (p) => Math.max(0, ...((p.grid ?? []) as number[][][]).flat().flat().map(Math.abs)),
    apply(e, src, p, c) {
      const grid: number[][][] = p.grid ?? [[[0, 0], [0, 0]], [[0, 0], [0, 0]]];
      const rows = grid.length, cols = grid[0].length;
      const arr = new Float32Array(rows * cols * 4);
      grid.forEach((row, y) => row.forEach((v, x) => { const i = (y * cols + x) * 4; arr[i] = v[0] * c.s; arr[i + 1] = v[1] * c.s; }));
      const gt = e.gl.data(cols, rows, arr);
      const out = e.one(src, 'mesh', FS_MESH, { u_grid: gt });
      e.gl.destroy(gt);
      return out;
    },
  },
  puppet: {
    pad: (p) => Math.max(0, ...(p.pins ?? []).map((q: any) => Math.hypot(q.to[0] - q.from[0], q.to[1] - q.from[1]))),
    apply(e, src, p, c) {
      const pins = (p.pins ?? []).slice(0, 16);
      if (!pins.length) return e.copy(src);
      const data = new Array(64).fill(0);
      pins.forEach((q: any, i: number) => {
        const a = px(q.from, c, [0, 0]), b = px(q.to ?? q.from, c, [0, 0]);
        data[i * 4] = a[0]; data[i * 4 + 1] = a[1]; data[i * 4 + 2] = b[0]; data[i * 4 + 3] = b[1];
      });
      return e.one(src, 'puppet', FS_PUPPET, { u_pins: data, u_n: pins.length, u_alpha: p.stiffness ?? 1 });
    },
  },
};
