/**
 * Keying: pull mattes from footage. Chroma key measures distance in the CbCr plane (brightness-
 * independent, so shadows on the screen still key), with a soft edge, spill suppression and choke.
 */
import type { ExtraFx } from './index.ts';
import { HDR } from '../glsl.ts';
import { parseColor } from '../../src/core/color.ts';

const FS_CHROMA = HDR + `
uniform vec3 u_key; uniform float u_tol; uniform float u_soft; uniform float u_spill; uniform int u_view;
vec2 cbcr(vec3 c){ return vec2(-0.1687 * c.r - 0.3313 * c.g + 0.5 * c.b, 0.5 * c.r - 0.4187 * c.g - 0.0813 * c.b); }
void main(){
  vec4 c = texture(u_tex, v_uv); vec4 u = unpre(c);
  float d = distance(cbcr(u.rgb), cbcr(u_key));
  float m = smoothstep(u_tol, u_tol + u_soft, d);
  // spill: pull the key hue out of what remains (green/blue fringes on hair and edges)
  vec3 rgb = u.rgb;
  vec3 kn = u_key / max(max(u_key.r, max(u_key.g, u_key.b)), 1e-4);
  int dom = kn.g >= kn.r && kn.g >= kn.b ? 1 : (kn.b >= kn.r ? 2 : 0);
  float others = dom == 1 ? (rgb.r + rgb.b) * 0.5 : dom == 2 ? (rgb.r + rgb.g) * 0.5 : (rgb.g + rgb.b) * 0.5;
  float ex = max(0.0, rgb[dom] - others);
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
