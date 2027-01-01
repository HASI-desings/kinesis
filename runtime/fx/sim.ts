/**
 * Procedural simulations that read as real: fire and smoke rise out of the layer's own shape (so text,
 * logos or a thin emitter line can burn or smoulder), gooey merges shapes like liquid metaballs, and
 * caustics lay moving pool-light over anything.
 */
import type { ExtraFx } from './index.ts';
import { HDR } from '../glsl.ts';
import { parseColor } from '../../src/core/color.ts';

const rgb = (c: string | undefined, d: string) => parseColor(c ?? d).slice(0, 3) as [number, number, number];

// fire: sample the emitter below each pixel along turbulent paths; heat → blackbody-ish colour ramp
const FS_FIRE = HDR + `
uniform float u_t; uniform float u_h; uniform float u_turb; uniform float u_k; uniform float u_scale; uniform float u_seed;
uniform vec3 u_c0; uniform vec3 u_c1; uniform vec3 u_c2; uniform int u_keep; uniform int u_smoke; uniform vec3 u_smokeCol;
void main(){
  vec4 src = texture(u_tex, v_uv);
  vec2 px = v_uv * u_size;
  float heat = 0.0;
  float jit = hash12(px + fract(u_t) * 91.0); // per-pixel dither hides the sample steps
  for (int i = 1; i <= 28; i++) {
    float t = (float(i) - jit) / 28.0;
    vec3 q = vec3(px / u_scale * vec2(1.0, 0.6) + vec2(0.0, u_t * 2.2), u_t * 0.6 + u_seed);
    float n = fbm(q + vec3(0.0, t * 3.0, 0.0), 4) - 0.5;
    vec2 s = px + vec2(n * u_turb * t * 2.0, t * u_h);      // the emitter point this flame lick came from
    float a = texture(u_tex, s / u_size).a;
    float flick = fbm(vec3(px / (u_scale * 0.5) + vec2(0.0, u_t * 4.0), u_seed + 3.0), 3);
    heat += a * pow(1.0 - t, u_smoke == 1 ? 0.8 : 1.6) * (0.55 + flick);
  }
  heat = heat / 9.0 * u_k;
  float h = clamp(heat, 0.0, 1.5);
  vec3 col = u_smoke == 1 ? u_smokeCol : mix(mix(u_c0, u_c1, smoothstep(0.1, 0.55, h)), u_c2, smoothstep(0.55, 1.2, h));
  float a = u_smoke == 1 ? clamp(h * 0.85, 0.0, 0.9) : clamp(h * 1.4, 0.0, 1.0);
  vec4 f = vec4(col * a, a);
  vec4 base = u_keep == 1 ? src : vec4(0.0);
  // fire is light (adds over); smoke is matter (sits over, normal blend)
  o = u_smoke == 1 ? f + base * (1.0 - f.a) : vec4(base.rgb + f.rgb * (1.0 - base.a * 0.3), max(base.a, f.a));
}`;

// gooey: blur then re-threshold alpha — nearby shapes melt into each other like liquid
const FS_GOO = HDR + `
uniform float u_thr; uniform float u_sharp;
void main(){
  vec4 b = texture(u_tex, v_uv);
  float a = clamp((b.a - u_thr) * u_sharp + 0.5, 0.0, 1.0);
  vec3 c = b.a > 1e-4 ? b.rgb / b.a : vec3(0.0);
  o = vec4(c * a, a);
}`;

const FS_CAUSTIC = HDR + `
uniform float u_t; uniform float u_scale; uniform float u_k; uniform vec3 u_col; uniform int u_mode;
float caust(vec2 p, float t){
  vec2 i = p; float c = 1.0; float inten = 0.005;
  for (int n = 0; n < 5; n++) {
    float tt = t * (1.0 - (3.5 / float(n + 1)));
    i = p + vec2(cos(tt - i.x) + sin(tt + i.y), sin(tt - i.y) + cos(tt + i.x));
    c += 1.0 / length(vec2(p.x / (sin(i.x + tt) / inten), p.y / (cos(i.y + tt) / inten)));
  }
  c /= 5.0; c = 1.17 - pow(c, 1.4);
  return pow(abs(c), 8.0);
}
void main(){
  vec4 src = texture(u_tex, v_uv);
  vec2 p = mod(v_uv * u_size / u_scale * 6.2831853, 6.2831853) - 250.0;
  float c = clamp(caust(p, u_t * 0.5 + 23.0), 0.0, 1.0) * u_k;
  vec3 add = u_col * c;
  o = u_mode == 1 ? vec4(src.rgb + add * src.a, src.a) : vec4(src.rgb + add, max(src.a, clamp(c, 0.0, 1.0)));
}`;

export const sim: Record<string, ExtraFx> = {
  fire: {
    time: () => true,
    pad: (p) => (p.height ?? 220) + (p.turbulence ?? 60),
    apply(e, src, p, c) {
      return e.one(src, 'fire', FS_FIRE, {
        u_t: (c.frame / c.fps) * (p.speed ?? 1), u_h: (p.height ?? 220) * c.s, u_turb: (p.turbulence ?? 60) * c.s, u_k: p.intensity ?? 1,
        u_scale: (p.scale ?? 60) * c.s, u_seed: p.seed ?? 1, u_c0: rgb(p.colors?.[0], '#8a1500'), u_c1: rgb(p.colors?.[1], '#ff6a00'), u_c2: rgb(p.colors?.[2], '#ffe9a3'),
        u_keep: p.keepSource === false ? 0 : 1, u_smoke: 0, u_smokeCol: [0, 0, 0],
      });
    },
  },
  smoke: {
    time: () => true,
    pad: (p) => (p.height ?? 380) + (p.turbulence ?? 120),
    apply(e, src, p, c) {
      return e.one(src, 'fire', FS_FIRE, {
        u_t: (c.frame / c.fps) * (p.speed ?? 0.35), u_h: (p.height ?? 380) * c.s, u_turb: (p.turbulence ?? 120) * c.s, u_k: (p.density ?? 0.6),
        u_scale: (p.scale ?? 140) * c.s, u_seed: p.seed ?? 4, u_c0: [0, 0, 0], u_c1: [0, 0, 0], u_c2: [0, 0, 0],
        u_keep: p.keepSource === false ? 0 : 1, u_smoke: 1, u_smokeCol: rgb(p.color, '#c9c9c9'),
      });
    },
  },
  gooey: {
    pad: (p) => (p.radius ?? 18) * 2,
    apply(e, src, p, c) {
      const b = e.blur(src, ((p.radius ?? 18) * c.s) / 2);
      const out = e.one(b, 'goo', FS_GOO, { u_thr: p.threshold ?? 0.5, u_sharp: p.sharpness ?? 12 });
      e.gl.release(b);
      return out;
    },
  },
  caustics: {
    time: () => true,
    generator: true,
    apply(e, src, p, c) {
      return e.one(src, 'caustic', FS_CAUSTIC, { u_t: (c.frame / c.fps) * (p.speed ?? 1), u_scale: (p.scale ?? 420) * c.s, u_k: p.intensity ?? 0.6, u_col: rgb(p.color, '#bfefff'), u_mode: p.onlyOnLayer ? 1 : 0 });
    },
  },
};
