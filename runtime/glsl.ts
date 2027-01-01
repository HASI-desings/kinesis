/** Shared GLSL prelude for effect shaders (premultiplied helpers, hashes, value noise, fbm). */
export const HDR = `#version 300 es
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
