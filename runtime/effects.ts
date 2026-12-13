/**
 * GPU effect stack. Every effect is a WebGL2 fragment-shader pass over a premultiplied-alpha texture
 * in layer space. `s` = texture pixels per layer unit, so params expressed in px stay correct at any
 * render scale (draft vs final) and any layer scale.
 */
import { GL, type Tex } from './gl.ts';
import { parseColor } from '../src/core/color.ts';
import { hashFloat } from '../src/core/noise.ts';

export interface FxCtx {
  s: number;
  /** layer-space rect covered by the texture */
  rect: [number, number, number, number];
  frame: number;
  fps: number;
}

const HDR = `#version 300 es
precision highp float;
in vec2 v_uv;
out vec4 o;
uniform sampler2D u_tex;
uniform vec2 u_size;
vec4 unpre(vec4 c){ return c.a > 0.0 ? vec4(c.rgb / c.a, c.a) : vec4(0.0); }
vec4 pre(vec4 c){ return vec4(c.rgb * c.a, c.a); }
float luma(vec3 c){ return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
float hash12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
vec3 hash33(vec3 p3){ p3 = fract(p3 * vec3(.1031, .1030, .0973)); p3 += dot(p3, p3.yxz + 33.33); return fract((p3.xxy + p3.yxx) * p3.zyx); }
float vnoise(vec3 p){
  vec3 i = floor(p), f = fract(p); vec3 u = f*f*f*(f*(f*6.0-15.0)+10.0);
  float n = 0.0;
  float a = hash33(i).x, b = hash33(i+vec3(1,0,0)).x, c = hash33(i+vec3(0,1,0)).x, d = hash33(i+vec3(1,1,0)).x;
  float e = hash33(i+vec3(0,0,1)).x, f1 = hash33(i+vec3(1,0,1)).x, g = hash33(i+vec3(0,1,1)).x, h = hash33(i+vec3(1,1,1)).x;
  return mix(mix(mix(a,b,u.x), mix(c,d,u.x), u.y), mix(mix(e,f1,u.x), mix(g,h,u.x), u.y), u.z);
}
float fbm(vec3 p, int oct){ float s = 0.0, a = 0.5, n = 0.0; for (int k = 0; k < 8; k++){ if (k >= oct) break; s += a * vnoise(p); n += a; p = p * 2.03 + vec3(17.1, 9.2, 3.7); a *= 0.5; } return s / n; }
`;

const FS_COPY = HDR + `void main(){ o = texture(u_tex, v_uv); }`;

const FS_BLUR = HDR + `
uniform vec2 u_dir;    // texel step direction
uniform float u_sigma; // in texels
uniform int u_taps;    // samples per side
void main(){
  vec4 acc = texture(u_tex, v_uv); float wsum = 1.0;
  float inv = -0.5 / (u_sigma * u_sigma);
  // linear-filtering trick: one fetch covers two texels (offset 2i-0.5 .. 2i+0.5)
  for (int i = 1; i <= u_taps; i++) {
    float x1 = float(2 * i - 1), x2 = float(2 * i);
    float w1 = exp(x1 * x1 * inv), w2 = exp(x2 * x2 * inv);
    float w = w1 + w2; float off = (x1 * w1 + x2 * w2) / w;
    vec2 d = u_dir * off / u_size;
    acc += (texture(u_tex, v_uv + d) + texture(u_tex, v_uv - d)) * w; wsum += 2.0 * w;
  }
  o = acc / wsum;
}`;

const FS_DOWN = HDR + `
uniform vec2 u_src;
void main(){
  vec2 t = 0.5 / u_src;
  o = 0.25 * (texture(u_tex, v_uv + vec2(-t.x,-t.y)) + texture(u_tex, v_uv + vec2(t.x,-t.y)) + texture(u_tex, v_uv + vec2(-t.x,t.y)) + texture(u_tex, v_uv + vec2(t.x,t.y)));
}`;

const FS_DIRBLUR = HDR + `
uniform vec2 u_vec; // full streak length in uv
void main(){
  vec4 acc = vec4(0.0);
  for (int i = 0; i < 48; i++) { float t = float(i) / 47.0 - 0.5; acc += texture(u_tex, v_uv + u_vec * t); }
  o = acc / 48.0;
}`;

const FS_RADBLUR = HDR + `
uniform vec2 u_center; uniform float u_amount; uniform int u_spin; uniform float u_decay;
void main(){
  vec4 acc = vec4(0.0); float ws = 0.0;
  vec2 d = v_uv - u_center;
  for (int i = 0; i < 48; i++) {
    float t = float(i) / 47.0;
    vec2 uv;
    if (u_spin == 1) { float a = (t - 0.5) * u_amount; float c = cos(a), s = sin(a); uv = u_center + vec2(c*d.x - s*d.y, s*d.x + c*d.y); }
    else uv = u_center + d * (1.0 - u_amount * t);
    float w = u_decay > 0.0 ? pow(1.0 - t * 0.98, u_decay) : 1.0;
    acc += texture(u_tex, uv) * w; ws += w;
  }
  o = acc / ws * (u_decay > 0.0 ? 1.0 + u_decay * 0.15 : 1.0);
}`;

const FS_THRESH = HDR + `
uniform float u_thr;
void main(){ vec4 c = texture(u_tex, v_uv); vec4 u = unpre(c); float l = luma(u.rgb); float k = smoothstep(u_thr, u_thr + 0.15, l); o = c * k; }`;

const FS_ADD = HDR + `
uniform sampler2D u_add; uniform float u_k; uniform vec3 u_tint; uniform int u_useTint; uniform float u_inner;
void main(){
  vec4 a = texture(u_tex, v_uv), b = texture(u_add, v_uv) * u_k;
  if (u_useTint == 1) b.rgb = u_tint * b.a;
  // bloom shows mostly OUTSIDE the source (like light spilling); a little inner bloom keeps it alive
  vec4 outside = b * (1.0 - a.a);
  vec3 inner = b.rgb * a.a * u_inner;
  vec3 rgb = a.rgb + outside.rgb + inner * (1.0 - a.rgb);
  o = vec4(min(rgb, vec3(1.0)), min(1.0, a.a + outside.a));
}`;

const FS_SHADOW = HDR + `
uniform sampler2D u_shadow; uniform vec2 u_off; uniform vec4 u_col;
void main(){
  vec4 src = texture(u_tex, v_uv);
  float a = texture(u_shadow, v_uv - u_off).a * u_col.a;
  vec4 sh = vec4(u_col.rgb * a, a);
  o = src + sh * (1.0 - src.a);
}`;

const FS_COLOR = HDR + `
uniform int u_op;
uniform vec4 u_a; uniform vec4 u_b; uniform vec4 u_c;
uniform sampler2D u_lut;
vec3 rgb2hsl(vec3 c){ float mx = max(c.r, max(c.g, c.b)), mn = min(c.r, min(c.g, c.b)); float l = (mx + mn) * 0.5; if (mx == mn) return vec3(0.0, 0.0, l);
  float d = mx - mn; float s = l > 0.5 ? d / (2.0 - mx - mn) : d / (mx + mn); float h;
  if (mx == c.r) h = (c.g - c.b) / d + (c.g < c.b ? 6.0 : 0.0); else if (mx == c.g) h = (c.b - c.r) / d + 2.0; else h = (c.r - c.g) / d + 4.0; return vec3(h / 6.0, s, l); }
float h2r(float p, float q, float t){ if (t < 0.0) t += 1.0; if (t > 1.0) t -= 1.0; if (t < 1.0/6.0) return p + (q - p) * 6.0 * t; if (t < 0.5) return q; if (t < 2.0/3.0) return p + (q - p) * (2.0/3.0 - t) * 6.0; return p; }
vec3 hsl2rgb(vec3 h){ if (h.y == 0.0) return vec3(h.z); float q = h.z < 0.5 ? h.z * (1.0 + h.y) : h.z + h.y - h.z * h.y; float p = 2.0 * h.z - q; return vec3(h2r(p,q,h.x+1.0/3.0), h2r(p,q,h.x), h2r(p,q,h.x-1.0/3.0)); }
void main(){
  vec4 c = unpre(texture(u_tex, v_uv));
  vec3 x = c.rgb;
  if (u_op == 0) { // levels: a=(inB,inW,gamma,_) b=(outB,outW)
    x = clamp((x - u_a.x) / max(1e-4, u_a.y - u_a.x), 0.0, 1.0); x = pow(x, vec3(1.0 / u_a.z)); x = mix(vec3(u_b.x), vec3(u_b.y), x);
  } else if (u_op == 1) { // curves via LUT
    x = vec3(texture(u_lut, vec2(x.r, 0.5)).r, texture(u_lut, vec2(x.g, 0.5)).g, texture(u_lut, vec2(x.b, 0.5)).b);
  } else if (u_op == 2) { // hue/sat a=(hue deg, sat, light, colorize) b.x = colorizeHue
    vec3 h = rgb2hsl(x);
    if (u_a.w > 0.5) { h.x = u_b.x / 360.0; h.y = clamp(0.25 + u_a.y, 0.0, 1.0); }
    else { h.x = fract(h.x + u_a.x / 360.0); h.y = clamp(h.y * (1.0 + u_a.y), 0.0, 1.0); }
    x = hsl2rgb(h);
    x = u_a.z >= 0.0 ? mix(x, vec3(1.0), u_a.z) : x * (1.0 + u_a.z);
  } else if (u_op == 3) { // tint a=black b=white c.x=amount
    x = mix(x, mix(u_a.rgb, u_b.rgb, luma(x)), u_c.x);
  } else if (u_op == 4) { // brightness/contrast
    x = (x - 0.5) * (1.0 + u_a.y) + 0.5 + u_a.x;
  } else if (u_op == 5) { // exposure a.x stops, a.y gamma
    x = pow(max(x * exp2(u_a.x), 0.0), vec3(1.0 / max(0.01, u_a.y)));
  } else if (u_op == 6) { // fill
    x = mix(x, u_a.rgb, u_a.w);
  } else if (u_op == 7) { // invert
    x = mix(x, 1.0 - x, u_a.x);
  }
  o = pre(vec4(clamp(x, 0.0, 1.0), c.a));
}`;

const FS_RAMP = HDR + `
uniform vec2 u_from; uniform vec2 u_to; uniform vec4 u_c0; uniform vec4 u_c1; uniform int u_radial; uniform float u_blend; uniform vec4 u_rect;
void main(){
  vec4 src = texture(u_tex, v_uv);
  vec2 p = u_rect.xy + v_uv * u_rect.zw; // layer space
  float t;
  if (u_radial == 1) t = length(p - u_from) / max(1e-3, length(u_to - u_from));
  else { vec2 d = u_to - u_from; t = dot(p - u_from, d) / max(1e-3, dot(d, d)); }
  t = clamp(t, 0.0, 1.0);
  vec4 g = mix(u_c0, u_c1, t);
  float dither = (hash12(gl_FragCoord.xy) - 0.5) / 255.0;
  vec4 rampP = vec4((g.rgb + dither) * src.a, src.a);
  o = mix(rampP, src, u_blend);
}`;

const FS_NOISE = HDR + `
uniform float u_scale; uniform float u_contrast; uniform float u_bright; uniform float u_evo; uniform int u_oct; uniform float u_seed;
uniform float u_opacity; uniform int u_mode; uniform vec4 u_ca; uniform vec4 u_cb; uniform vec4 u_rect; uniform vec2 u_off;
void main(){
  vec4 src = texture(u_tex, v_uv);
  vec2 p = (u_rect.xy + v_uv * u_rect.zw + u_off) / u_scale;
  float n = fbm(vec3(p + u_seed * 13.7, u_evo), u_oct);
  n = clamp((n - 0.5) * u_contrast + 0.5 + u_bright, 0.0, 1.0);
  vec3 c = mix(u_ca.rgb, u_cb.rgb, n);
  vec4 s = unpre(src);
  vec3 r;
  if (u_mode == 0) r = c;                                  // replace
  else if (u_mode == 1) r = s.rgb * c;                     // multiply
  else if (u_mode == 2) r = 1.0 - (1.0 - s.rgb) * (1.0 - c); // screen
  else if (u_mode == 3) r = mix(2.0 * s.rgb * c, 1.0 - 2.0 * (1.0 - s.rgb) * (1.0 - c), step(0.5, s.rgb)); // overlay
  else r = s.rgb + c * 0.5;                                // add
  o = pre(vec4(mix(s.rgb, clamp(r, 0.0, 1.0), u_opacity), s.a));
}`;

const FS_DISPLACE = HDR + `
uniform float u_amount; uniform float u_sz; uniform float u_evo; uniform float u_seed; uniform vec4 u_rect;
void main(){
  vec2 p = (u_rect.xy + v_uv * u_rect.zw) / u_sz;
  vec2 d = vec2(fbm(vec3(p + u_seed, u_evo), 3), fbm(vec3(p + u_seed + 31.4, u_evo), 3)) - 0.5;
  o = texture(u_tex, v_uv + d * 2.0 * u_amount / u_rect.zw);
}`;

const FS_CA = HDR + `
uniform vec2 u_off; uniform int u_radial;
void main(){
  vec2 off = u_off;
  if (u_radial == 1) off = (v_uv - 0.5) * length(u_off) * 2.0;
  vec4 r = texture(u_tex, v_uv + off), g = texture(u_tex, v_uv), b = texture(u_tex, v_uv - off);
  o = vec4(r.r, g.g, b.b, max(max(r.a, g.a), b.a));
}`;

const FS_GRAIN = HDR + `
uniform float u_amount; uniform float u_gsize; uniform float u_seed;
void main(){
  vec4 c = texture(u_tex, v_uv);
  vec2 p = floor(gl_FragCoord.xy / max(1.0, u_gsize));
  float n = (hash12(p + u_seed * 101.3) + hash12(p * 1.7 + u_seed * 7.1) - 1.0);
  vec4 u = unpre(c);
  float w = 1.0 - abs(luma(u.rgb) - 0.5) * 1.2; // grain sits mostly in midtones
  u.rgb = clamp(u.rgb + n * u_amount * w, 0.0, 1.0);
  o = pre(u);
}`;

const FS_VIGNETTE = HDR + `
uniform float u_amount; uniform float u_soft; uniform float u_round; uniform vec4 u_col; uniform vec2 u_aspect;
void main(){
  vec4 c = texture(u_tex, v_uv);
  vec2 d = (v_uv - 0.5) * 2.0;
  d.x *= mix(1.0, u_aspect.x / u_aspect.y, u_round);
  float r = length(d);
  float v = smoothstep(1.0 - u_soft, 1.0 + u_soft * 0.5, r * 0.82);
  float k = v * u_amount;
  vec4 u = unpre(c);
  u.rgb = mix(u.rgb, u_col.rgb, k);
  o = pre(u);
}`;

const FS_GLITCH = HDR + `
uniform float u_amount; uniform float u_seed; uniform float u_blocks;
void main(){
  float row = floor(v_uv.y * u_blocks);
  float h = hash12(vec2(row, u_seed));
  float on = step(1.0 - u_amount * 0.6, h);
  float shift = (hash12(vec2(row * 3.1, u_seed + 1.0)) - 0.5) * 0.15 * u_amount * on;
  vec2 uv = v_uv + vec2(shift, 0.0);
  float split = 0.012 * u_amount;
  vec4 r = texture(u_tex, uv + vec2(split, 0.0)), g = texture(u_tex, uv), b = texture(u_tex, uv - vec2(split, 0.0));
  o = vec4(r.r, g.g, b.b, max(g.a, max(r.a, b.a)));
}`;

const FS_PIX = HDR + `
uniform float u_px;
void main(){ vec2 c = (floor(v_uv * u_size / u_px) + 0.5) * u_px / u_size; o = texture(u_tex, c); }`;

const FS_WAVE = HDR + `
uniform float u_amp; uniform float u_len; uniform float u_phase; uniform float u_ang; uniform vec4 u_rect;
void main(){
  vec2 p = u_rect.xy + v_uv * u_rect.zw;
  vec2 dir = vec2(cos(u_ang), sin(u_ang)); vec2 nrm = vec2(-dir.y, dir.x);
  float w = sin(dot(p, dir) / u_len * 6.2831853 + u_phase) * u_amp;
  o = texture(u_tex, v_uv + nrm * w / u_rect.zw);
}`;

const FS_SHARPEN = HDR + `
uniform float u_amount;
void main(){
  vec2 t = 1.0 / u_size; vec4 c = texture(u_tex, v_uv);
  vec4 b = (texture(u_tex, v_uv + vec2(t.x,0.0)) + texture(u_tex, v_uv - vec2(t.x,0.0)) + texture(u_tex, v_uv + vec2(0.0,t.y)) + texture(u_tex, v_uv - vec2(0.0,t.y))) * 0.25;
  o = clamp(c + (c - b) * u_amount, 0.0, 1.0); o.rgb = min(o.rgb, vec3(o.a));
}`;

const FS_WIPE = HDR + `
uniform float u_done; uniform float u_ang; uniform float u_feather; uniform int u_radial; uniform vec2 u_center; uniform vec4 u_rect;
void main(){
  vec4 c = texture(u_tex, v_uv);
  vec2 p = u_rect.xy + v_uv * u_rect.zw;
  float k;
  if (u_radial == 1) {
    vec2 d = p - u_center;
    float a = fract((atan(d.x, -d.y) - u_ang) / 6.2831853);
    k = smoothstep(u_done - u_feather, u_done, a);
    if (u_done >= 1.0) k = 0.0;
  } else {
    vec2 dir = vec2(cos(u_ang), sin(u_ang));
    vec2 hs = u_rect.zw * 0.5;
    float ext = abs(dir.x) * hs.x + abs(dir.y) * hs.y;
    float x = (dot(p - (u_rect.xy + hs), dir) / ext) * 0.5 + 0.5; // 0..1 across layer
    float fe = max(1e-4, u_feather / (2.0 * ext));
    k = smoothstep(u_done * (1.0 + fe) - fe, u_done * (1.0 + fe), x);
  }
  o = c * k;
}`;

// ------------------------------------------------------------------ helpers
function col(c: string | undefined, d: string): [number, number, number, number] {
  return parseColor(c ?? d) as [number, number, number, number];
}

/** Layer-space padding needed so the effect stack isn't clipped. */
export function effectPadding(effects: { type: string; params: any }[]): number {
  let pad = 0;
  for (const e of effects) {
    const p = e.params ?? {};
    switch (e.type) {
      case 'blur': pad += (p.radius ?? 10) * 2; break;
      case 'glow': pad += (p.radius ?? 30) * 2; break;
      case 'dropShadow': pad += (p.distance ?? 10) + (p.blur ?? 20) * 2; break;
      case 'directionalBlur': pad += (p.length ?? 30) * 0.6; break;
      case 'turbulentDisplace': pad += p.amount ?? 20; break;
      case 'waveWarp': pad += p.amplitude ?? 10; break;
      case 'lightRays': pad += (p.length ?? 0.5) * 300; break;
      case 'chromaticAberration': pad += (p.amount ?? 6) * 2; break;
    }
  }
  return Math.ceil(pad);
}

/** Effects that need the whole comp-sized buffer even on small layers. */
export const GENERATOR_FX = new Set(['fractalNoise', 'gradientRamp', 'vignette', 'filmGrain']);
/** Effects whose output changes with time even when params are constant. */
export function isTimeDependent(e: { type: string; params: any }) {
  return e.type === 'filmGrain' || e.type === 'glitch' || (e.type === 'waveWarp' && (e.params?.speed ?? 1) !== 0);
}

export class Effects {
  constructor(private g: GL) {}

  private lutTex = new Map<string, Tex>();

  blur(src: Tex, sigmaPx: number, dims: 'both' | 'horizontal' | 'vertical' = 'both'): Tex {
    const g = this.g;
    if (sigmaPx < 0.3) return this.copy(src);
    // downsample large blurs for speed and smoothness
    let cur = src, factor = 1;
    const owned: Tex[] = [];
    while (sigmaPx / factor > 10 && cur.w > 8 && cur.h > 8) {
      const nw = Math.max(1, Math.ceil(cur.w / 2)), nh = Math.max(1, Math.ceil(cur.h / 2));
      const t = g.target(nw, nh);
      g.pass('down', FS_DOWN, { u_tex: cur, u_size: [nw, nh], u_src: [cur.w, cur.h] }, t);
      owned.push(t);
      cur = t;
      factor *= 2;
    }
    const sig = sigmaPx / factor;
    let a = cur;
    if (dims !== 'vertical') {
      const t = g.target(cur.w, cur.h);
      g.pass('blur', FS_BLUR, { u_tex: a, u_size: [cur.w, cur.h], u_dir: [1, 0], u_sigma: sig, u_taps: Math.ceil((sig * 3) / 2) }, t);
      owned.push(t);
      a = t;
    }
    if (dims !== 'horizontal') {
      const t = g.target(cur.w, cur.h);
      g.pass('blur', FS_BLUR, { u_tex: a, u_size: [cur.w, cur.h], u_dir: [0, 1], u_sigma: sig, u_taps: Math.ceil((sig * 3) / 2) }, t);
      owned.push(t);
      a = t;
    }
    let out = a;
    if (factor > 1) {
      out = g.target(src.w, src.h);
      g.pass('copy', FS_COPY, { u_tex: a, u_size: [src.w, src.h] }, out);
    }
    for (const t of owned) if (t !== out) g.release(t);
    return out;
  }

  copy(src: Tex): Tex {
    const t = this.g.target(src.w, src.h);
    this.g.pass('copy', FS_COPY, { u_tex: src, u_size: [src.w, src.h] }, t);
    return t;
  }

  private one(src: Tex, key: string, fs: string, u: Record<string, any>): Tex {
    const t = this.g.target(src.w, src.h);
    this.g.pass(key, fs, { u_tex: src, u_size: [src.w, src.h], ...u }, t);
    return t;
  }

  private curveLut(points: [number, number][][]): Tex {
    const key = JSON.stringify(points);
    let t = this.lutTex.get(key);
    if (t) return t;
    const data = new Uint8Array(256 * 4);
    for (let ch = 0; ch < 3; ch++) {
      const f = monotoneSpline(points[ch]);
      for (let i = 0; i < 256; i++) data[i * 4 + ch] = Math.round(Math.max(0, Math.min(1, f(i / 255))) * 255);
    }
    for (let i = 0; i < 256; i++) data[i * 4 + 3] = 255;
    const gl = this.g.gl;
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 256, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    t = { tex, w: 256, h: 1 };
    this.lutTex.set(key, t);
    return t;
  }

  /** Apply one effect. Returns a NEW texture (caller releases input if owned). */
  apply(src: Tex, type: string, p: any, c: FxCtx): Tex {
    const g = this.g;
    const s = c.s;
    const W = src.w, H = src.h;
    switch (type) {
      case 'blur':
        return this.blur(src, ((p.radius ?? 10) * s) / 2, p.dimensions ?? 'both');
      case 'directionalBlur': {
        const a = ((p.angle ?? 0) * Math.PI) / 180, L = (p.length ?? 30) * s;
        return this.one(src, 'dirblur', FS_DIRBLUR, { u_vec: [(Math.cos(a) * L) / W, (Math.sin(a) * L) / H] });
      }
      case 'radialBlur': {
        const ctr = p.center ?? [c.rect[0] + c.rect[2] / 2, c.rect[1] + c.rect[3] / 2];
        return this.one(src, 'radblur', FS_RADBLUR, {
          u_center: [(ctr[0] - c.rect[0]) / c.rect[2], (ctr[1] - c.rect[1]) / c.rect[3]],
          u_amount: p.type === 'spin' ? ((p.amount ?? 0.2) * Math.PI) / 2 : (p.amount ?? 0.2),
          u_spin: p.type === 'spin' ? 1 : 0, u_decay: 0,
        });
      }
      case 'glow': {
        const bright = this.one(src, 'thresh', FS_THRESH, { u_thr: p.threshold ?? 0.6 });
        const b1 = this.blur(bright, ((p.radius ?? 30) * s) / 2);
        const b2 = this.blur(bright, ((p.radius ?? 30) * s) / 6);
        g.release(bright);
        const tint = p.color ? col(p.color, '#fff') : null;
        const mid = this.one(src, 'add', FS_ADD, { u_add: b2, u_k: (p.intensity ?? 1) * 0.6, u_tint: tint ? tint.slice(0, 3) : [1, 1, 1], u_useTint: tint ? 1 : 0, u_inner: 0.35 });
        const out = this.one(mid, 'add', FS_ADD, { u_add: b1, u_k: (p.intensity ?? 1), u_tint: tint ? tint.slice(0, 3) : [1, 1, 1], u_useTint: tint ? 1 : 0, u_inner: 0.2 });
        g.release(b1); g.release(b2); g.release(mid);
        return out;
      }
      case 'lightRays': {
        const bright = this.one(src, 'thresh', FS_THRESH, { u_thr: p.threshold ?? 0.3 });
        const ctr = p.center ?? [c.rect[0] + c.rect[2] / 2, c.rect[1] + c.rect[3] / 2];
        const cuv = [(ctr[0] - c.rect[0]) / c.rect[2], (ctr[1] - c.rect[1]) / c.rect[3]];
        const rays = this.one(bright, 'radblur', FS_RADBLUR, { u_center: cuv, u_amount: p.length ?? 0.5, u_spin: 0, u_decay: 1.5 });
        const rays2 = this.one(rays, 'radblur', FS_RADBLUR, { u_center: cuv, u_amount: (p.length ?? 0.5) * 0.4, u_spin: 0, u_decay: 0.8 });
        g.release(bright); g.release(rays);
        const tint = p.color ? col(p.color, '#fff') : null;
        const out = this.one(src, 'add', FS_ADD, { u_add: rays2, u_k: (p.intensity ?? 1), u_tint: tint ? tint.slice(0, 3) : [1, 1, 1], u_useTint: tint ? 1 : 0, u_inner: 0.6 });
        g.release(rays2);
        return out;
      }
      case 'dropShadow': {
        const b = this.blur(src, ((p.blur ?? 20) * s) / 2);
        const a = (((p.angle ?? 135) - 90) * Math.PI) / 180, d = (p.distance ?? 10) * s;
        const cc = col(p.color, '#000');
        const out = this.one(src, 'shadow', FS_SHADOW, { u_shadow: b, u_off: [(Math.cos(a) * d) / W, (Math.sin(a) * d) / H], u_col: [cc[0], cc[1], cc[2], (p.opacity ?? 0.5) * cc[3]] });
        g.release(b);
        return out;
      }
      case 'levels':
        return this.one(src, 'color', FS_COLOR, { u_op: 0 as any, u_a: [p.inBlack ?? 0, p.inWhite ?? 1, p.gamma ?? 1, 0], u_b: [p.outBlack ?? 0, p.outWhite ?? 1, 0, 0], u_c: [0, 0, 0, 0] });
      case 'curves': {
        const base = p.points ?? [[0, 0], [1, 1]];
        const lut = this.curveLut([p.red ?? base, p.green ?? base, p.blue ?? base]);
        return this.colorOp(src, 1, {}, lut);
      }
      case 'hueSat':
        return this.colorOp(src, 2, { u_a: [p.hue ?? 0, p.saturation ?? 0, p.lightness ?? 0, p.colorize ? 1 : 0], u_b: [p.colorizeHue ?? 0, 0, 0, 0] });
      case 'tint':
        return this.colorOp(src, 3, { u_a: col(p.black, '#000'), u_b: col(p.white, '#fff'), u_c: [p.amount ?? 1, 0, 0, 0] });
      case 'brightnessContrast':
        return this.colorOp(src, 4, { u_a: [p.brightness ?? 0, p.contrast ?? 0, 0, 0] });
      case 'exposure':
        return this.colorOp(src, 5, { u_a: [p.exposure ?? 0, p.gamma ?? 1, 0, 0] });
      case 'fill': {
        const cc = col(p.color, '#fff');
        return this.colorOp(src, 6, { u_a: [cc[0], cc[1], cc[2], p.opacity ?? 1] });
      }
      case 'invert':
        return this.colorOp(src, 7, { u_a: [p.amount ?? 1, 0, 0, 0] });
      case 'gradientRamp': {
        const r = c.rect;
        return this.one(src, 'ramp', FS_RAMP, {
          u_from: p.from ?? [r[0], r[1]], u_to: p.to ?? [r[0], r[1] + r[3]],
          u_c0: col(p.startColor, '#000'), u_c1: col(p.endColor, '#fff'), u_radial: (p.type === 'radial' ? 1 : 0) as any, u_blend: p.blend ?? 0, u_rect: c.rect,
        });
      }
      case 'fractalNoise': {
        const modes: Record<string, number> = { replace: 0, multiply: 1, screen: 2, overlay: 3, add: 4 };
        return this.one(src, 'noise', FS_NOISE, {
          u_scale: p.scale ?? 200, u_contrast: p.contrast ?? 1, u_bright: p.brightness ?? 0, u_evo: (p.evolution ?? 0) / 90,
          u_oct: (p.octaves ?? 6) as any, u_seed: p.seed ?? 1, u_opacity: p.opacity ?? 1, u_mode: (modes[p.mode ?? 'replace'] ?? 0) as any,
          u_ca: col(p.colorA, '#000'), u_cb: col(p.colorB, '#fff'), u_rect: c.rect, u_off: p.offset ?? [0, 0],
        });
      }
      case 'turbulentDisplace':
        return this.one(src, 'displace', FS_DISPLACE, { u_amount: p.amount ?? 20, u_sz: p.size ?? 120, u_evo: (p.evolution ?? 0) / 90, u_seed: p.seed ?? 1, u_rect: c.rect });
      case 'chromaticAberration': {
        const a = ((p.angle ?? 0) * Math.PI) / 180, d = (p.amount ?? 6) * s;
        return this.one(src, 'ca', FS_CA, { u_off: [(Math.cos(a) * d) / W, (Math.sin(a) * d) / H], u_radial: (p.radial === false ? 0 : 1) as any });
      }
      case 'filmGrain': {
        const step = p.fps ? Math.floor((c.frame / c.fps) * p.fps) : Math.floor(c.frame);
        return this.one(src, 'grain', FS_GRAIN, { u_amount: p.amount ?? 0.08, u_gsize: (p.size ?? 1) * s, u_seed: hashFloat(p.seed ?? 1, step) * 100 });
      }
      case 'vignette': {
        const cc = col(p.color, '#000');
        return this.one(src, 'vignette', FS_VIGNETTE, { u_amount: p.amount ?? 0.5, u_soft: p.softness ?? 0.6, u_round: p.roundness ?? 1, u_col: cc, u_aspect: [W, H] });
      }
      case 'glitch': {
        const step = Math.floor((c.frame / c.fps) * (p.fps ?? 12));
        return this.one(src, 'glitch', FS_GLITCH, { u_amount: p.amount ?? 0.5, u_seed: hashFloat(p.seed ?? 3, step) * 100, u_blocks: p.blocks ?? 24 });
      }
      case 'pixelate':
        return this.one(src, 'pix', FS_PIX, { u_px: Math.max(1, (p.size ?? 8) * s) });
      case 'waveWarp':
        return this.one(src, 'wave', FS_WAVE, {
          u_amp: p.amplitude ?? 10, u_len: p.wavelength ?? 120, u_phase: (p.phase ?? 0) * (Math.PI / 180) + (c.frame / c.fps) * (p.speed ?? 1) * Math.PI * 2,
          u_ang: ((p.angle ?? 0) * Math.PI) / 180, u_rect: c.rect,
        });
      case 'sharpen':
        return this.one(src, 'sharpen', FS_SHARPEN, { u_amount: p.amount ?? 0.5 });
      case 'linearWipe':
        return this.one(src, 'wipe', FS_WIPE, { u_done: p.completion ?? 0, u_ang: ((p.angle ?? 0) * Math.PI) / 180, u_feather: p.feather ?? 0, u_radial: 0 as any, u_center: [0, 0], u_rect: c.rect });
      case 'radialWipe': {
        const ctr = p.center ?? [c.rect[0] + c.rect[2] / 2, c.rect[1] + c.rect[3] / 2];
        return this.one(src, 'wipe', FS_WIPE, { u_done: p.completion ?? 0, u_ang: ((p.startAngle ?? 0) * Math.PI) / 180, u_feather: p.feather ?? 0.02, u_radial: 1 as any, u_center: ctr, u_rect: c.rect });
      }
      default:
        throw Object.assign(new Error(`Unknown effect "${type}"`), { code: 'E_EFFECT', hint: 'See fx.* in the API cheat sheet' });
    }
  }

  private colorOp(src: Tex, op: number, u: Record<string, any>, lut?: Tex): Tex {
    return this.one(src, 'color', FS_COLOR, { u_op: op as any, u_a: [0, 0, 0, 0], u_b: [0, 0, 0, 0], u_c: [0, 0, 0, 0], ...u, ...(lut ? { u_lut: lut } : { u_lut: src }) });
  }
}

/** Monotone cubic (Fritsch–Carlson) through points sorted by x. */
export function monotoneSpline(pts: [number, number][]): (x: number) => number {
  const p = [...pts].sort((a, b) => a[0] - b[0]);
  if (p[0][0] > 0) p.unshift([0, p[0][1]]);
  if (p[p.length - 1][0] < 1) p.push([1, p[p.length - 1][1]]);
  const n = p.length;
  const d: number[] = [], m: number[] = new Array(n).fill(0);
  for (let i = 0; i < n - 1; i++) d.push((p[i + 1][1] - p[i][1]) / (p[i + 1][0] - p[i][0] || 1e-6));
  m[0] = d[0]; m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2;
  for (let i = 0; i < n - 1; i++) {
    if (d[i] === 0) { m[i] = 0; m[i + 1] = 0; continue; }
    const a = m[i] / d[i], b = m[i + 1] / d[i], h = a * a + b * b;
    if (h > 9) { const t = 3 / Math.sqrt(h); m[i] = t * a * d[i]; m[i + 1] = t * b * d[i]; }
  }
  return (x: number) => {
    let i = 0;
    while (i < n - 2 && x > p[i + 1][0]) i++;
    const h = p[i + 1][0] - p[i][0] || 1e-6, t = (x - p[i][0]) / h;
    const t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * p[i][1] + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * p[i + 1][1] + (t3 - t2) * h * m[i + 1];
  };
}
