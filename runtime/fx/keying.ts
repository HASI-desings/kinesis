/**
 * Keying: pull mattes from footage. Chroma key measures distance in the CbCr plane (brightness-
 * independent, so shadows on the screen still key), with a soft edge, spill suppression and choke.
 */
import type { ExtraFx } from './index.ts';
import { HDR } from '../glsl.ts';
import { parseColor } from '../../src/core/color.ts';

/**
 * Colour-difference keyer (the principle behind Keylight/Primatte-style keys):
 *   screen = (C[dom] − max(other channels)) / (K[dom] − max(K others))
 * i.e. how much this pixel's dominant screen channel exceeds the rest, relative to the screen colour
 * itself. Darks, neutrals and off-hue colours score ≤ 0 and stay solid; soft edges (hair, motion
 * blur) get proportional alpha. A hue gate keeps strongly different hues that happen to share the
 * dominant channel (e.g. cyan on green) from leaking.
 */
const FS_CHROMA = HDR + `
uniform vec3 u_key; uniform float u_tol; uniform float u_soft; uniform float u_spill; uniform int u_view;
vec2 cbcr(vec3 c){ return vec2(-0.1687 * c.r - 0.3313 * c.g + 0.5 * c.b, 0.5 * c.r - 0.4187 * c.g - 0.0813 * c.b); }
void main(){
  vec4 c = texture(u_tex, v_uv); vec4 u = unpre(c);
  vec3 rgb = u.rgb;
  int dom = u_key.g >= u_key.r && u_key.g >= u_key.b ? 1 : (u_key.b >= u_key.r ? 2 : 0);
  float kOther = dom == 1 ? max(u_key.r, u_key.b) : dom == 2 ? max(u_key.r, u_key.g) : max(u_key.g, u_key.b);
  float cOther = dom == 1 ? max(rgb.r, rgb.b) : dom == 2 ? max(rgb.r, rgb.g) : max(rgb.g, rgb.b);
  float screen = (rgb[dom] - cOther) / max(u_key[dom] - kOther, 1e-3);
  // hue gate: direction of chroma vs the screen's (1 = same hue)
  vec2 pc = cbcr(rgb), kc = cbcr(u_key);
  float hue = dot(pc, kc) / max(length(pc) * length(kc), 1e-5);
  screen *= smoothstep(0.55, 0.85, hue);
  float hi = 1.0 - u_tol, lo = hi - max(0.06, u_soft * 3.0);
  float m = 1.0 - smoothstep(lo, hi, screen);
  // spill: pull the key hue out of what remains (green/blue fringes on hair and edges)
  float others = dom == 1 ? (rgb.r + rgb.b) * 0.5 : dom == 2 ? (rgb.r + rgb.g) * 0.5 : (rgb.g + rgb.b) * 0.5;
  float ex = max(0.0, rgb[dom] - max(others, cOther * 0.9));
  rgb[dom] -= ex * u_spill;
  rgb += vec3(ex * u_spill * 0.3); // keep luminance after removing the cast
  float a = u.a * m;
  if (u_view == 1) { o = vec4(vec3(a), 1.0); return; }
  o = pre(vec4(rgb, a));
}`;

const FS_LUMA = HDR + `
uniform float u_lo; uniform float u_hi; uniform int u_inv;
void main(){ vec4 c = texture(u_tex, v_uv); float l = luma(unpre(c).rgb); float m = smoothstep(u_lo, u_hi, l); if (u_inv == 1) m = 1.0 - m; o = c * m; }`;

// choke/spread: tighten a blurred alpha back into an edge; negative choke spreads
const FS_CHOKE = HDR + `
uniform sampler2D u_orig; uniform float u_choke;
void main(){
  vec4 b = texture(u_tex, v_uv); vec4 src = texture(u_orig, v_uv);
  float a = clamp((b.a - 0.5 - u_choke * 0.5) * 2.5 + 0.5, 0.0, 1.0);
  vec3 col = src.a > 1e-4 ? src.rgb / src.a : (b.a > 1e-4 ? b.rgb / b.a : vec3(0.0));
  o = vec4(col * a, a);
}`;

export const keying: Record<string, ExtraFx> = {
  chromaKey: {
    apply(e, src, p, c) {
      const k = parseColor(p.color ?? '#00ff00');
      let out = e.one(src, 'chroma', FS_CHROMA, { u_key: [k[0], k[1], k[2]], u_tol: p.tolerance ?? 0.12, u_soft: p.softness ?? 0.08, u_spill: p.spill ?? 0.8, u_view: p.view === 'matte' ? 1 : 0 });
      if (p.choke) {
        const b = e.blur(out, Math.max(1, Math.abs(p.choke) * c.s));
        const ch = e.one(b, 'choke', FS_CHOKE, { u_orig: out, u_choke: Math.sign(p.choke) * 0.6 });
        e.gl.release(b); e.gl.release(out);
        out = ch;
      }
      return out;
    },
  },
  lumaKey: {
    apply(e, src, p) {
      const lo = p.threshold ?? 0.1, soft = p.softness ?? 0.1;
      return e.one(src, 'lumakey', FS_LUMA, { u_lo: lo, u_hi: lo + Math.max(1e-3, soft), u_inv: p.keyOut === 'bright' ? 1 : 0 });
    },
  },
  choke: {
    apply(e, src, p, c) {
      const b = e.blur(src, Math.max(1, Math.abs(p.amount ?? 2) * c.s));
      const out = e.one(b, 'choke', FS_CHOKE, { u_orig: src, u_choke: Math.sign(p.amount ?? 2) * 0.6 });
      e.gl.release(b);
      return out;
    },
  },
};
