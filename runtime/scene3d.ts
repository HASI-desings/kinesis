/**
 * scene3d renderer: real meshes, lit and shaded, rendered into a layer texture.
 *
 * Passes
 *   1. shadow map   depth from the key light (orthographic, fitted to the scene's bounds)
 *   2. beauty       MSAA ×4: floor reflection (mirrored meshes), meshes, shadow-catcher floor
 *   3. depth        linear view depth (only when depth of field is on)
 *   4. DOF          golden-angle gather blur driven by circle-of-confusion
 *
 * Shading: metal/rough PBR — GGX + Smith + Schlick for analytic lights; a procedural HDR studio
 * environment for image-based reflections (roughness widens the softboxes and blurs with a cone of
 * samples), Karis's analytic split-sum for the environment BRDF, a clearcoat lobe, fake refraction
 * for glass, toon banding, emissive. ACES filmic tone mapping, output premultiplied.
 */
import { GL, type Tex, VS_FULL } from './gl.ts';
import { buildGeometry, type MeshData } from './geometry3d.ts';
import { parseColor } from '../src/core/color.ts';

type V3 = [number, number, number];
type M4 = number[];

// ------------------------------------------------------------------ math (column-major, GL style)
const sub3 = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross3 = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot3 = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm3 = (a: V3): V3 => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
function mul4(a: M4, b: M4): M4 {
  const o = new Array(16).fill(0);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k]; o[c * 4 + r] = s; }
  return o;
}
const ident = (): M4 => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
function modelMatrix(pos: number[], rotDeg: number[], scale: number | number[]): M4 {
  const [rx, ry, rz] = rotDeg.map((d) => (d * Math.PI) / 180);
  const s = typeof scale === 'number' ? [scale, scale, scale] : [scale[0], scale[1] ?? scale[0], scale[2] ?? scale[0]];
  const cx = Math.cos(rx), sx = Math.sin(rx), cy = Math.cos(ry), sy = Math.sin(ry), cz = Math.cos(rz), sz = Math.sin(rz);
  const Rx: M4 = [1, 0, 0, 0, 0, cx, sx, 0, 0, -sx, cx, 0, 0, 0, 0, 1];
  const Ry: M4 = [cy, 0, -sy, 0, 0, 1, 0, 0, sy, 0, cy, 0, 0, 0, 0, 1];
  const Rz: M4 = [cz, sz, 0, 0, -sz, cz, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  const S: M4 = [s[0], 0, 0, 0, 0, s[1], 0, 0, 0, 0, s[2], 0, 0, 0, 0, 1];
  const T: M4 = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, pos[0] ?? 0, pos[1] ?? 0, pos[2] ?? 0, 1];
  return mul4(T, mul4(Rz, mul4(Ry, mul4(Rx, S))));
}
/** view basis for y-down, z-forward worlds (the AE convention) */
function lookAt(eye: V3, target: V3, roll = 0): M4 {
  const f = norm3(sub3(target, eye));
  let down: V3 = Math.abs(f[1]) > 0.999 ? [0, 0, 1] : [0, 1, 0];
  let r = norm3(cross3(down, f));
  let d = cross3(f, r);
  if (roll) { const c = Math.cos(roll), s = Math.sin(roll); const r2: V3 = [r[0] * c + d[0] * s, r[1] * c + d[1] * s, r[2] * c + d[2] * s]; d = cross3(f, r2); r = r2; }
  return [r[0], d[0], f[0], 0, r[1], d[1], f[1], 0, r[2], d[2], f[2], 0, -dot3(r, eye), -dot3(d, eye), -dot3(f, eye), 1];
}
function perspective(fovY: number, aspect: number, n: number, f: number): M4 {
  const t = 1 / Math.tan(fovY / 2);
  return [t / aspect, 0, 0, 0, 0, t, 0, 0, 0, 0, (f + n) / (f - n), 1, 0, 0, (-2 * f * n) / (f - n), 0];
}
function ortho(l: number, r: number, b: number, t: number, n: number, f: number): M4 {
  return [2 / (r - l), 0, 0, 0, 0, 2 / (t - b), 0, 0, 0, 0, 2 / (f - n), 0, -(r + l) / (r - l), -(t + b) / (t - b), -(f + n) / (f - n), 1];
}
const xform = (m: M4, p: V3): V3 => [m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12], m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13], m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14]];

// ------------------------------------------------------------------ shaders
const VS_MESH = `#version 300 es
layout(location=0) in vec3 a_p;
layout(location=1) in vec3 a_n;
layout(location=2) in float a_side;
uniform mat4 u_model, u_vp, u_lightVP;
uniform mat3 u_nmat;
out vec3 v_w; out vec3 v_n; out float v_side; out vec4 v_l;
void main() {
  vec4 w = u_model * vec4(a_p, 1.0);
  v_w = w.xyz; v_n = normalize(u_nmat * a_n); v_side = a_side;
  v_l = u_lightVP * w;
  gl_Position = u_vp * w;
}`;

const VS_DEPTH = `#version 300 es
layout(location=0) in vec3 a_p;
uniform mat4 u_model, u_vp, u_view;
out float v_z;
void main() { vec4 w = u_model * vec4(a_p, 1.0); v_z = (u_view * w).z; gl_Position = u_vp * w; }`;

const FS_SHADOWDEPTH = `#version 300 es
precision highp float;
out vec4 o;
void main() { o = vec4(1.0); }`;

const FS_LINDEPTH = `#version 300 es
precision highp float;
in float v_z; out vec4 o;
void main() { o = vec4(v_z, 0.0, 0.0, 1.0); }`;

const ENV = `
uniform int u_env; uniform float u_envI; uniform float u_envRot;
float box(vec3 d, vec3 c, vec2 sz, float soft) {
  vec3 cc = normalize(c);
  vec3 t = normalize(cross(abs(cc.y) > 0.99 ? vec3(0.0,0.0,1.0) : vec3(0.0,1.0,0.0), cc));
  vec3 b = cross(cc, t);
  float f = dot(d, cc);
  if (f <= 0.0) return 0.0;
  vec2 uv = vec2(dot(d, t), dot(d, b)) / f;
  vec2 q = abs(uv) - sz;
  float e = max(q.x, q.y);
  return 1.0 - smoothstep(-soft, soft, e);
}
vec3 envMap(vec3 d, float rough) {
  float ca = cos(u_envRot), sa = sin(u_envRot);
  d = vec3(ca * d.x + sa * d.z, d.y, -sa * d.x + ca * d.z);
  float up = -d.y;
  float soft = 0.015 + rough * 0.9;
  vec3 c;
  if (u_env == 1) { // sunset
    c = mix(vec3(0.05,0.03,0.04), mix(vec3(1.3,0.55,0.25), vec3(0.25,0.35,0.8), smoothstep(0.0, 0.7, up)), smoothstep(-0.25, 0.05, up));
    c += vec3(9.0,5.0,2.2) * box(d, vec3(-0.5,-0.08,-0.8), vec2(0.07), soft);
  } else if (u_env == 2) { // neon
    c = vec3(0.01,0.0,0.02) + vec3(0.02,0.0,0.05) * smoothstep(-0.2, 0.8, up);
    c += vec3(6.0,0.4,3.6) * box(d, vec3(-0.8,-0.2,-0.6), vec2(0.06, 1.2), soft);
    c += vec3(0.3,2.2,6.0) * box(d, vec3(0.8,-0.2,-0.6), vec2(0.06, 1.2), soft);
    c += vec3(2.5,0.6,5.0) * box(d, vec3(0.0,-1.0,-0.1), vec2(1.2, 0.05), soft);
  } else if (u_env == 3) { // night
    c = mix(vec3(0.004,0.005,0.01), vec3(0.03,0.04,0.08), smoothstep(-0.2, 0.8, up));
    c += vec3(2.2,2.4,3.0) * box(d, vec3(0.6,-0.7,-0.5), vec2(0.18, 0.5), soft);
  } else if (u_env == 4) { // white cyclorama
    c = mix(vec3(0.7), vec3(1.05), smoothstep(-0.3, 0.6, up));
    c += vec3(3.0) * box(d, vec3(0.0,-1.0,-0.2), vec2(0.8, 0.6), soft);
  } else { // studio: overhead softbox, key strip, gradient front card, fill, rim strips, dark floor
    c = mix(vec3(0.018,0.018,0.02), vec3(0.09,0.095,0.11), smoothstep(-0.15, 0.65, up));
    // big graduated card behind the camera: what front faces of chrome reflect (light top → dark bottom)
    float card = box(d, vec3(0.0,-0.15,-1.0), vec2(1.4, 0.55), soft * 2.0 + 0.08);
    c += vec3(1.05,1.07,1.12) * card * smoothstep(-0.45, 0.35, up);
    c += vec3(6.0) * box(d, vec3(0.0,-1.0,-0.25), vec2(0.55, 0.35), soft);
    c += vec3(5.0,4.8,4.5) * box(d, vec3(-0.9,-0.25,-0.55), vec2(0.1, 0.8), soft);
    c += vec3(1.4,1.45,1.6) * box(d, vec3(0.9,-0.05,-0.5), vec2(0.35, 0.45), soft);
    c += vec3(3.5,3.7,4.2) * box(d, vec3(0.75,-0.3,0.8), vec2(0.05, 0.9), soft);
    c += vec3(3.5,3.7,4.2) * box(d, vec3(-0.75,-0.3,0.8), vec2(0.05, 0.9), soft);
    c += vec3(3.2,3.3,3.6) * box(d, vec3(0.0,-0.8,0.7), vec2(0.6, 0.25), soft);
    // horizon line: the thin bright reflection that sells polished metal
    c += vec3(2.2) * (1.0 - smoothstep(0.0, 0.025 + rough * 0.4, abs(up + 0.02))) * step(d.z, 0.2);
  }
  return c * u_envI;
}
vec3 envCone(vec3 R, float rough) {
  if (rough < 0.05) return envMap(R, rough);
  vec3 t = normalize(cross(abs(R.y) > 0.9 ? vec3(1.0,0.0,0.0) : vec3(0.0,1.0,0.0), R));
  vec3 b = cross(R, t);
  float cone = rough * rough * 1.1;
  vec3 acc = vec3(0.0);
  for (int i = 0; i < 12; i++) {
    float fi = float(i) + 0.5;
    float r = sqrt(fi / 12.0) * cone, a = fi * 2.39996;
    acc += envMap(normalize(R + (t * cos(a) + b * sin(a)) * r), rough);
  }
  return acc / 12.0;
}`;

const FS_MESH = `#version 300 es
precision highp float;
in vec3 v_w; in vec3 v_n; in float v_side; in vec4 v_l;
uniform vec3 u_cam;
uniform vec3 u_color, u_sideColor, u_emissive;
uniform float u_metal, u_rough, u_coat, u_opacity, u_trans, u_ior, u_toon, u_exposure, u_reflect, u_floorY, u_fade;
uniform int u_nl;
uniform vec4 u_lDir[4];
uniform vec3 u_lCol[4];
uniform sampler2D u_shadow;
uniform int u_hasShadow; uniform float u_shadowTexel, u_shadowBias;
${ENV}
out vec4 o;
const float PI = 3.14159265;
float shadowAt(vec4 lp, float ndl) {
  if (u_hasShadow == 0) return 1.0;
  vec3 p = lp.xyz / lp.w * 0.5 + 0.5;
  if (p.x < 0.0 || p.x > 1.0 || p.y < 0.0 || p.y > 1.0 || p.z > 1.0) return 1.0;
  float bias = u_shadowBias * (1.0 + 2.0 * (1.0 - ndl));
  float s = 0.0;
  for (int y = -2; y <= 2; y++) for (int x = -2; x <= 2; x++) {
    float d = texture(u_shadow, p.xy + vec2(float(x), float(y)) * u_shadowTexel * 1.5).r;
    s += p.z - bias > d ? 0.0 : 1.0;
  }
  return s / 25.0;
}
vec3 aces(vec3 x) { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
void main() {
  vec3 N = normalize(v_n);
  vec3 V = normalize(u_cam - v_w);
  if (dot(N, V) < 0.0) N = -N;
  float NoV = max(dot(N, V), 1e-4);
  vec3 base = mix(u_color, u_sideColor, v_side);
  float rough = clamp(u_rough, 0.03, 1.0), a = rough * rough;
  vec3 F0 = mix(vec3(0.04), base, u_metal);
  vec3 diffC = base * (1.0 - u_metal);
  vec3 col = vec3(0.0);
  for (int i = 0; i < 4; i++) {
    if (i >= u_nl) break;
    vec4 L4 = u_lDir[i];
    vec3 L; float att = 1.0;
    if (L4.w < 0.5) L = normalize(-L4.xyz);
    else if (L4.w < 1.5) { vec3 dv = L4.xyz - v_w; float dd = length(dv); L = dv / dd; att = 1.0 / (1.0 + dd * dd / 1.0e6); }
    else { col += diffC * u_lCol[i]; continue; }
    float ndl = max(dot(N, L), 0.0);
    if (ndl <= 0.0) continue;
    float sh = i == 0 ? shadowAt(v_l, ndl) : 1.0;
    vec3 H = normalize(V + L);
    float NoH = max(dot(N, H), 0.0), VoH = max(dot(V, H), 0.0);
    float D = a * a / (PI * pow(NoH * NoH * (a * a - 1.0) + 1.0, 2.0));
    float k = (rough + 1.0) * (rough + 1.0) / 8.0;
    float G = (NoV / (NoV * (1.0 - k) + k)) * (ndl / (ndl * (1.0 - k) + k));
    vec3 F = F0 + (1.0 - F0) * pow(1.0 - VoH, 5.0);
    vec3 spec = D * G * F / (4.0 * NoV * ndl + 1e-4);
    float band = u_toon > 0.5 ? floor(ndl * u_toon + 0.5) / u_toon : ndl;
    col += ((1.0 - F) * diffC / PI * PI + spec * PI * 0.5) * u_lCol[i] * band * sh * att;
  }
  // image-based lighting
  vec3 R = reflect(-V, N);
  vec4 c0 = vec4(-1.0, -0.0275, -0.572, 0.022), c1 = vec4(1.0, 0.0425, 1.04, -0.04);
  vec4 r4 = rough * c0 + c1;
  float a004 = min(r4.x * r4.x, exp2(-9.28 * NoV)) * r4.x + r4.y;
  vec2 AB = vec2(-1.04, 1.04) * a004 + r4.zw;
  vec3 envSpec = envCone(R, rough) * (F0 * AB.x + AB.y);
  vec3 irr = (envMap(N, 1.0) + envMap(normalize(N + vec3(0.0,-0.6,0.0)), 1.0)) * 0.5;
  col += diffC * irr * (u_toon > 0.5 ? 0.35 : 0.6) + envSpec;
  if (u_coat > 0.0) {
    float Fc = 0.04 + 0.96 * pow(1.0 - NoV, 5.0);
    col = col * (1.0 - Fc * u_coat) + envMap(R, 0.03) * Fc * u_coat;
  }
  float alpha = u_opacity;
  if (u_trans > 0.0) {
    // thick glass acts as a lens: the world behind is seen inverted (bright overhead light pools at
    // the bottom), tinted by the body colour; the rim carries Fresnel reflections of the studio
    vec3 T = refract(-V, N, 1.0 / u_ior);
    vec3 inv = normalize(vec3(T.x * 1.6, T.y * 1.6, abs(T.z)));
    vec3 refr = envCone(inv, rough + 0.05) * base;
    float Fr = 0.04 + 0.96 * pow(1.0 - NoV, 5.0);
    vec3 refl = envCone(R, rough);
    col = mix(col, refr * 0.9 + refl * Fr * 1.4, u_trans);
    alpha *= mix(1.0, clamp(0.12 + Fr * 1.2 + dot(refr, vec3(0.12)), 0.0, 1.0), u_trans);
  }
  col += u_emissive;
  col *= exp2(u_exposure);
  col = pow(aces(col), vec3(1.0 / 2.2));
  if (u_reflect > 0.0) { float hgt = max(0.0, u_floorY - v_w.y); alpha *= u_reflect * exp(-hgt / max(1.0, u_fade)); }
  o = vec4(col * alpha, alpha);
}`;

const FS_FLOOR = `#version 300 es
precision highp float;
in vec3 v_w; in vec3 v_n; in float v_side; in vec4 v_l;
uniform sampler2D u_shadow; uniform float u_shadowTexel, u_shadowBias, u_opacity, u_radius; uniform vec3 u_center;
out vec4 o;
void main() {
  vec3 p = v_l.xyz / v_l.w * 0.5 + 0.5;
  float s = 0.0;
  if (p.x > 0.0 && p.x < 1.0 && p.y > 0.0 && p.y < 1.0) {
    for (int y = -3; y <= 3; y++) for (int x = -3; x <= 3; x++) {
      float d = texture(u_shadow, p.xy + vec2(float(x), float(y)) * u_shadowTexel * 2.0).r;
      s += p.z - u_shadowBias > d ? 1.0 : 0.0;
    }
    s /= 49.0;
  }
  float fade = 1.0 - smoothstep(u_radius * 0.55, u_radius, length(v_w.xz - u_center.xz));
  float a = s * u_opacity * fade;
  o = vec4(0.0, 0.0, 0.0, a);
}`;

const FS_DOF = `#version 300 es
precision highp float;
in vec2 v_uv;
uniform sampler2D u_tex, u_depth;
uniform vec2 u_px; uniform float u_focus, u_aperture;
out vec4 o;
float coc(float z) { if (z <= 0.0) return u_aperture; return min(u_aperture, u_aperture * abs(1.0 - u_focus / z) * 1.6); }
void main() {
  float zc = texture(u_depth, v_uv).r;
  float cc = coc(zc);
  vec4 acc = texture(u_tex, v_uv); float wsum = 1.0;
  for (int i = 1; i < 48; i++) {
    float fi = float(i);
    float r = sqrt(fi / 48.0) * u_aperture, a = fi * 2.39996;
    vec2 uv = v_uv + vec2(cos(a), sin(a)) * r * u_px;
    float zs = texture(u_depth, uv).r;
    float cs = coc(zs);
    // a sample contributes if its own blur reaches us; background can't bleed over sharp foreground
    float reach = smoothstep(r - 1.0, r + 1.0, (zs > 0.0 && zs < zc) ? cs : min(cs, cc));
    acc += texture(u_tex, uv) * reach; wsum += reach;
  }
  o = acc / wsum;
}`;

// ------------------------------------------------------------------ renderer
interface GpuMesh { vao: WebGLVertexArrayObject; count: number; buffers: WebGLBuffer[]; radius: number; used: number }

const ENV_IDS: Record<string, number> = { studio: 0, sunset: 1, neon: 2, night: 3, white: 4 };

export class Scene3DRenderer {
  private meshes = new Map<string, GpuMesh>();
  private tick = 0;
  private shadowTex: WebGLTexture | null = null;
  private shadowFbo: WebGLFramebuffer | null = null;
  private shadowSize = 2048;
  constructor(private g: GL) {}

  private mesh(geometry: any): GpuMesh {
    const key = JSON.stringify(geometry);
    let m = this.meshes.get(key);
    if (m) { m.used = this.tick; return m; }
    const d: MeshData = buildGeometry(geometry);
    const gl = this.g.gl;
    const vao = gl.createVertexArray()!;
    gl.bindVertexArray(vao);
    const buf = (arr: Float32Array, loc: number, n: number) => {
      const b = gl.createBuffer()!;
      gl.bindBuffer(gl.ARRAY_BUFFER, b);
      gl.bufferData(gl.ARRAY_BUFFER, arr, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, n, gl.FLOAT, false, 0, 0);
      return b;
    };
    const bs = [buf(d.pos, 0, 3), buf(d.nrm, 1, 3), buf(d.side, 2, 1)];
    const ib = gl.createBuffer()!;
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, d.idx, gl.STATIC_DRAW);
    bs.push(ib);
    gl.bindVertexArray(null);
    m = { vao, count: d.idx.length, buffers: bs, radius: d.radius, used: this.tick };
    this.meshes.set(key, m);
    // bound GPU memory: drop meshes unused for a while
    if (this.meshes.size > 64) for (const [k, v] of this.meshes) if (this.tick - v.used > 30) { v.buffers.forEach((b) => gl.deleteBuffer(b)); gl.deleteVertexArray(v.vao); this.meshes.delete(k); }
    return m;
  }

  private ensureShadow() {
    const gl = this.g.gl;
    if (this.shadowTex) return;
    this.shadowTex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, this.shadowTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.DEPTH_COMPONENT24, this.shadowSize, this.shadowSize, 0, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    this.shadowFbo = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowFbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, this.shadowTex, 0);
    gl.drawBuffers([gl.NONE]);
    gl.readBuffer(gl.NONE);
  }

  /** Render the evaluated scene3d content at scale s. Returns a pooled RGBA8 target (premultiplied). */
  render(c: any, s: number): Tex {
    this.tick++;
    const g = this.g, gl = g.gl;
    const q = Math.max(1, Math.min(3, c.quality ?? 1));
    const W = Math.max(1, Math.round(c.width * s)), H = Math.max(1, Math.round(c.height * s));
    const RW = Math.round(W * q), RH = Math.round(H * q);

    // ---- camera
    const cam = c.camera ?? {};
    const fov = ((cam.fov ?? 30) * Math.PI) / 180;
    const zoom = c.height / 2 / Math.tan(fov / 2);
    const target: V3 = (cam.target ?? [0, 0, 0]) as V3;
    let eye: V3 = (cam.position ?? [0, 0, -zoom]) as V3;
    if (cam.orbit || cam.distance) {
      const [yaw, pitch] = ((cam.orbit ?? [0, 0]) as number[]).map((d) => (d * Math.PI) / 180);
      const v = sub3(eye, target), L = Math.hypot(v[0], v[1], v[2]) * (cam.distance ?? 1);
      const base = norm3(v);
      const az = Math.atan2(base[0], -base[2]) + yaw;
      const el = Math.asin(Math.max(-1, Math.min(1, -base[1]))) + pitch;
      eye = [target[0] + L * Math.cos(el) * Math.sin(az), target[1] - L * Math.sin(el), target[2] - L * Math.cos(el) * Math.cos(az)];
    }
    const view = lookAt(eye, target, ((cam.roll ?? 0) * Math.PI) / 180);
    const dist = Math.hypot(...sub3(target, eye));
    const near = Math.max(1, dist * 0.02), far = dist * 30 + 5000;
    const proj = perspective(fov, c.width / c.height, near, far);
    const vp = mul4(proj, view);

    // ---- objects
    const objs = (c.objects ?? []).filter((o: any) => o && o.visible !== false && o.geometry).map((o: any) => {
      const m = this.mesh(o.geometry);
      const model = modelMatrix(o.position ?? [0, 0, 0], o.rotation ?? [0, 0, 0], o.scale ?? 1);
      const sc = typeof o.scale === 'number' ? Math.abs(o.scale) : Math.max(...((o.scale ?? [1]) as number[]).map(Math.abs));
      return { o, m, model, centre: xform(model, [0, 0, 0]), radius: m.radius * (sc || 1) };
    });

    // ---- lights
    const lights: any[] = (c.lights && c.lights.length ? c.lights : [
      { type: 'directional', direction: [0.45, 0.85, 0.55], intensity: 2.4, castShadow: true },
      { type: 'directional', direction: [-0.8, 0.25, 0.45], intensity: 0.5, color: '#c8d6ff' },
      { type: 'directional', direction: [0.1, 0.5, -1], intensity: 1.2 },
    ]).slice(0, 4);
    // the shadow light must be slot 0
    const si = lights.findIndex((l) => l.type === 'directional' && l.castShadow);
    if (si > 0) lights.unshift(lights.splice(si, 1)[0]);
    const lDir = new Float32Array(16), lCol = new Float32Array(12);
    lights.forEach((l, i) => {
      const v = l.type === 'point' ? l.position ?? [0, -500, -500] : l.direction ?? [0, 1, 0];
      lDir.set([v[0], v[1], v[2], l.type === 'directional' ? 0 : l.type === 'point' ? 1 : 2], i * 4);
      const col = parseColor(l.color ?? '#ffffff'), k = l.intensity ?? 1;
      lCol.set([Math.pow(col[0], 2.2) * k, Math.pow(col[1], 2.2) * k, Math.pow(col[2], 2.2) * k], i * 3);
    });

    // ---- shadow map
    let lightVP = ident();
    const shadowOn = c.shadows !== false && lights[0]?.type === 'directional' && (lights[0].castShadow ?? true) && objs.length > 0;
    let sceneR = 1, sceneC: V3 = [0, 0, 0];
    if (objs.length) {
      let lo: V3 = [Infinity, Infinity, Infinity], hi: V3 = [-Infinity, -Infinity, -Infinity];
      for (const ob of objs) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], ob.centre[k] - ob.radius); hi[k] = Math.max(hi[k], ob.centre[k] + ob.radius); }
      sceneC = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2];
      sceneR = Math.max(1, Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) / 2);
    }
    const floorR = Math.max(sceneR * 2.2, 400);
    if (shadowOn) {
      this.ensureShadow();
      const ld = norm3(lights[0].direction as V3);
      const R = c.floor ? Math.max(sceneR, floorR * 0.8) : sceneR;
      const leye: V3 = [sceneC[0] - ld[0] * R * 3, sceneC[1] - ld[1] * R * 3, sceneC[2] - ld[2] * R * 3];
      lightVP = mul4(ortho(-R, R, -R, R, R * 0.5, R * 6), lookAt(leye, sceneC));
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowFbo);
      gl.viewport(0, 0, this.shadowSize, this.shadowSize);
      gl.enable(gl.DEPTH_TEST);
      gl.depthFunc(gl.LESS);
      gl.depthMask(true);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      gl.disable(gl.BLEND);
      gl.disable(gl.CULL_FACE);
      for (const ob of objs) {
        if (ob.o.castShadow === false) continue;
        g.use('s3d-shadow', VS_DEPTH, FS_SHADOWDEPTH, { u_model: ob.model, u_vp: lightVP, u_view: ident() });
        gl.bindVertexArray(ob.m.vao);
        gl.drawElements(gl.TRIANGLES, ob.m.count, gl.UNSIGNED_INT, 0);
      }
    }
    const shadowTexObj = shadowOn ? ({ tex: this.shadowTex!, w: this.shadowSize, h: this.shadowSize } as Tex) : null;

    // ---- beauty pass (MSAA)
    const samples = Math.min(4, gl.getParameter(gl.MAX_SAMPLES) as number);
    const fb = gl.createFramebuffer()!;
    const rbC = gl.createRenderbuffer()!, rbD = gl.createRenderbuffer()!;
    gl.bindRenderbuffer(gl.RENDERBUFFER, rbC);
    gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, gl.RGBA8, RW, RH);
    gl.bindRenderbuffer(gl.RENDERBUFFER, rbD);
    gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, gl.DEPTH_COMPONENT24, RW, RH);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, rbC);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, rbD);
    gl.viewport(0, 0, RW, RH);
    gl.clearColor(0, 0, 0, 0);
    gl.clearDepth(1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);

    const envU = { u_env: ENV_IDS[c.environment ?? 'studio'] ?? 0, u_envI: c.envIntensity ?? 1, u_envRot: ((c.envRotation ?? 0) * Math.PI) / 180 };
    const drawObj = (ob: (typeof objs)[number], model: M4, reflect: number) => {
      const mat = ob.o.material ?? {};
      const lin = (hex: string | undefined, fb: string) => { const p = parseColor(hex ?? fb); return [Math.pow(p[0], 2.2), Math.pow(p[1], 2.2), Math.pow(p[2], 2.2)]; };
      const em = lin(mat.emissive, '#000000').map((v) => v * (mat.emissiveIntensity ?? 1));
      // normal matrix = inverse transpose of the upper 3×3
      const m = model, a00 = m[0], a01 = m[1], a02 = m[2], a10 = m[4], a11 = m[5], a12 = m[6], a20 = m[8], a21 = m[9], a22 = m[10];
      const b01 = a22 * a11 - a12 * a21, b11 = -a22 * a10 + a12 * a20, b21 = a21 * a10 - a11 * a20;
      const det = a00 * b01 + a01 * b11 + a02 * b21 || 1;
      const inv = [b01, -a22 * a01 + a02 * a21, a12 * a01 - a02 * a11, b11, a22 * a00 - a02 * a20, -a12 * a00 + a02 * a10, b21, -a21 * a00 + a01 * a20, a11 * a00 - a01 * a10].map((v) => v / det);
      const nmat = [inv[0], inv[3], inv[6], inv[1], inv[4], inv[7], inv[2], inv[5], inv[8]];
      const pr = g.use('s3d-mesh', VS_MESH, FS_MESH, {
        u_model: model, u_vp: vp, u_lightVP: lightVP, u_cam: eye as number[],
        u_color: lin(mat.color, '#dddddd'), u_sideColor: lin(mat.sideColor ?? mat.color, '#dddddd'), u_emissive: em,
        u_metal: mat.metalness ?? 0, u_rough: mat.roughness ?? 0.4, u_coat: mat.clearcoat ?? 0, u_opacity: mat.opacity ?? 1,
        u_trans: mat.transmission ?? 0, u_ior: mat.ior ?? 1.45, u_toon: mat.toon ?? 0, u_exposure: c.exposure ?? 0,
        u_reflect: reflect, u_floorY: c.floor?.y ?? 0, u_fade: sceneR * 0.9,
        u_nl: lights.length, u_hasShadow: shadowOn && reflect === 0 ? 1 : 0, u_shadowTexel: 1 / this.shadowSize, u_shadowBias: 0.0015,
        ...(shadowTexObj ? { u_shadow: shadowTexObj } : {}),
        ...envU,
      });
      gl.uniformMatrix3fv(gl.getUniformLocation(pr.p, 'u_nmat'), false, new Float32Array(nmat));
      gl.uniform4fv(gl.getUniformLocation(pr.p, 'u_lDir[0]'), lDir);
      gl.uniform3fv(gl.getUniformLocation(pr.p, 'u_lCol[0]'), lCol);
      gl.bindVertexArray(ob.m.vao);
      gl.drawElements(gl.TRIANGLES, ob.m.count, gl.UNSIGNED_INT, 0);
    };
    gl.enable(gl.BLEND);
    gl.blendEquation(gl.FUNC_ADD);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    // floor reflection: mirrored meshes, faded with height
    if (c.floor && (c.floor.reflection ?? 0) > 0) {
      const fy = c.floor.y;
      const mirror: M4 = [1, 0, 0, 0, 0, -1, 0, 0, 0, 0, 1, 0, 0, 2 * fy, 0, 1];
      gl.depthMask(true);
      for (const ob of objs) drawObj(ob, mul4(mirror, ob.model), c.floor.reflection);
      gl.clear(gl.DEPTH_BUFFER_BIT);
    }
    // opaque first, then transparent (back to front)
    const opaque = objs.filter((ob: any) => !((ob.o.material?.transmission ?? 0) > 0 || (ob.o.material?.opacity ?? 1) < 1));
    const clear = objs.filter((ob: any) => !opaque.includes(ob));
    gl.depthMask(true);
    for (const ob of opaque) drawObj(ob, ob.model, 0);
    clear.sort((a: any, b: any) => Math.hypot(...sub3(b.centre, eye)) - Math.hypot(...sub3(a.centre, eye)));
    for (const ob of clear) drawObj(ob, ob.model, 0);
    // shadow catcher
    if (c.floor && shadowOn) {
      const fy = c.floor.y;
      const model: M4 = [floorR, 0, 0, 0, 0, 0, floorR, 0, 0, 1, 0, 0, sceneC[0], fy, sceneC[2], 1];
      gl.depthMask(false);
      const fp = g.use('s3d-floor', VS_MESH, FS_FLOOR, { u_model: model, u_vp: vp, u_lightVP: lightVP, u_shadow: shadowTexObj!, u_shadowTexel: 1 / this.shadowSize, u_shadowBias: 0.002, u_opacity: c.floor.opacity ?? 0.55, u_radius: floorR, u_center: sceneC as number[] });
      gl.uniformMatrix3fv(gl.getUniformLocation(fp.p, 'u_nmat'), false, new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1]));
      const plane = this.mesh({ kind: 'plane', size: [2, 2] });
      gl.bindVertexArray(plane.vao);
      gl.drawElements(gl.TRIANGLES, plane.count, gl.UNSIGNED_INT, 0);
      gl.depthMask(true);
    }
    // resolve MSAA
    const res = g.target(RW, RH, false);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, fb);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, res.fbo!);
    gl.blitFramebuffer(0, 0, RW, RH, 0, 0, RW, RH, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);

    let out = res;
    // ---- depth of field
    if (c.dof && (c.dof.aperture ?? 12) > 0.5 && objs.length) {
      const depth = g.target(RW, RH, true);
      const dfb = gl.createFramebuffer()!, drb = gl.createRenderbuffer()!;
      gl.bindRenderbuffer(gl.RENDERBUFFER, drb);
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, RW, RH);
      gl.bindFramebuffer(gl.FRAMEBUFFER, dfb);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, depth.tex, 0);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, drb);
      gl.viewport(0, 0, RW, RH);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.disable(gl.BLEND);
      gl.depthMask(true);
      for (const ob of objs) {
        g.use('s3d-lindepth', VS_DEPTH, FS_LINDEPTH, { u_model: ob.model, u_vp: vp, u_view: view });
        gl.bindVertexArray(ob.m.vao);
        gl.drawElements(gl.TRIANGLES, ob.m.count, gl.UNSIGNED_INT, 0);
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.deleteFramebuffer(dfb);
      gl.deleteRenderbuffer(drb);
      gl.disable(gl.DEPTH_TEST);
      const blurred = g.target(RW, RH, false);
      g.pass('s3d-dof', FS_DOF, { u_tex: res, u_depth: depth, u_px: [1 / RW, 1 / RH], u_focus: c.dof.focus ?? dist, u_aperture: (c.dof.aperture ?? 12) * s * q }, blurred);
      g.release(depth);
      g.release(res);
      out = blurred;
    }

    // cleanup GL state for the compositor
    gl.bindVertexArray(null);
    gl.disable(gl.DEPTH_TEST);
    gl.depthMask(true);
    gl.deleteFramebuffer(fb);
    gl.deleteRenderbuffer(rbC);
    gl.deleteRenderbuffer(rbD);
    if (q === 1) return out;
    // downsample supersampled render (box filter via linear taps)
    const fin = g.target(W, H, false);
    g.pass('s3d-down', `#version 300 es
precision highp float; in vec2 v_uv; uniform sampler2D u_tex; uniform vec2 u_px; out vec4 o;
void main(){ vec4 a=vec4(0.0); for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++) a+=texture(u_tex, v_uv+vec2(float(x),float(y))*u_px*0.5); o=a/9.0; }`, { u_tex: out, u_px: [1 / RW, 1 / RH] }, fin);
    g.release(out);
    return fin;
  }
}
void VS_FULL;
