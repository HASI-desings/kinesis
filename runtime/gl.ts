/**
 * Minimal WebGL2 toolkit: programs, textures, framebuffer pool, quad drawing.
 *
 * Orientation convention used EVERYWHERE in the runtime: texture coordinate v=0 is the TOP row of
 * the image. Canvas uploads naturally satisfy this; framebuffers are rendered with a projection that
 * maps comp y=0 to clip y=-1 (FBO row 0), so FBO textures match too. readPixels therefore returns
 * rows top-to-bottom with no flip.
 */
export interface Tex {
  tex: WebGLTexture;
  w: number;
  h: number;
  fbo?: WebGLFramebuffer;
  /** pooled render target? */
  pooled?: boolean;
  float?: boolean;
}

export const VS_QUAD = `#version 300 es
in vec2 a_pos;            // unit quad 0..1
uniform mat4 u_mvp;       // maps layer-space rect corners to clip
uniform vec4 u_rect;      // x, y, w, h in layer space
out vec2 v_uv;
void main() {
  v_uv = a_pos;
  vec2 p = u_rect.xy + a_pos * u_rect.zw;
  gl_Position = u_mvp * vec4(p, 0.0, 1.0);
}`;

export const VS_FULL = `#version 300 es
in vec2 a_pos;
out vec2 v_uv;
void main() { v_uv = a_pos; gl_Position = vec4(a_pos * 2.0 - 1.0, 0.0, 1.0); }`;

export class GL {
  gl: WebGL2RenderingContext;
  canvas: HTMLCanvasElement | OffscreenCanvas;
  private progs = new Map<string, { p: WebGLProgram; u: Map<string, WebGLUniformLocation | null>; ints: Set<string> }>();
  private quad: WebGLBuffer;
  private vaoQuad: WebGLVertexArrayObject;
  private pool: Tex[] = [];
  floatOK: boolean;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const gl = canvas.getContext('webgl2', { premultipliedAlpha: true, alpha: true, antialias: false, preserveDrawingBuffer: true });
    if (!gl) throw new Error('WebGL2 is not available in this browser');
    this.gl = gl;
    this.floatOK = !!gl.getExtension('EXT_color_buffer_float') || !!gl.getExtension('EXT_color_buffer_half_float');
    gl.getExtension('OES_texture_float_linear');
    this.quad = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quad);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
    this.vaoQuad = gl.createVertexArray()!;
    gl.bindVertexArray(this.vaoQuad);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
  }

  program(key: string, vs: string, fs: string) {
    let e = this.progs.get(key);
    if (e) return e;
    const gl = this.gl;
    const sh = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(`Shader "${key}" failed: ${gl.getShaderInfoLog(s)}\n${src.split('\n').map((l, i) => `${i + 1}: ${l}`).join('\n')}`);
      return s;
    };
    const p = gl.createProgram()!;
    gl.attachShader(p, sh(gl.VERTEX_SHADER, vs));
    gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fs));
    gl.bindAttribLocation(p, 0, 'a_pos');
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(`Program "${key}" link failed: ${gl.getProgramInfoLog(p)}`);
    const ints = new Set<string>();
    const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let k = 0; k < n; k++) {
      const info = gl.getActiveUniform(p, k)!;
      if (info.type === gl.INT || info.type === gl.BOOL) ints.add(info.name);
    }
    e = { p, u: new Map(), ints };
    this.progs.set(key, e);
    return e;
  }

  use(key: string, vs: string, fs: string, uniforms: Record<string, number | number[] | Tex | Float32Array | boolean>) {
    const gl = this.gl;
    const pr = this.program(key, vs, fs);
    gl.useProgram(pr.p);
    let unit = 0;
    for (const [name, v] of Object.entries(uniforms)) {
      let loc = pr.u.get(name);
      if (loc === undefined) {
        loc = gl.getUniformLocation(pr.p, name);
        pr.u.set(name, loc);
      }
      if (loc == null) continue;
      if (typeof v === 'number') {
        if (pr.ints.has(name)) gl.uniform1i(loc, Math.round(v));
        else gl.uniform1f(loc, v);
      }
      else if (typeof v === 'boolean') gl.uniform1i(loc, v ? 1 : 0);
      else if (v && (v as Tex).tex) {
        gl.activeTexture(gl.TEXTURE0 + unit);
        gl.bindTexture(gl.TEXTURE_2D, (v as Tex).tex);
        gl.uniform1i(loc, unit++);
      } else {
        const a = v as number[];
        if (a.length === 16) gl.uniformMatrix4fv(loc, false, new Float32Array(a));
        else if (a.length === 2) gl.uniform2fv(loc, a);
        else if (a.length === 3) gl.uniform3fv(loc, a);
        else if (a.length === 4) gl.uniform4fv(loc, a);
        else gl.uniform1fv(loc, a);
      }
    }
    return pr;
  }

  createTexture(w: number, h: number, float = false): Tex {
    const gl = this.gl;
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    const useFloat = float && this.floatOK;
    gl.texImage2D(gl.TEXTURE_2D, 0, useFloat ? gl.RGBA16F : gl.RGBA8, w, h, 0, gl.RGBA, useFloat ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE, null);
    this.params();
    return { tex, w, h, float: useFloat };
  }

  private params() {
    const gl = this.gl;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }

  /** Upload a canvas/image into a (new or reused) texture. */
  upload(src: TexImageSource & { width: number; height: number }, reuse?: Tex): Tex {
    const gl = this.gl;
    const t = reuse && reuse.w === src.width && reuse.h === src.height && !reuse.fbo ? reuse : { tex: gl.createTexture()!, w: src.width, h: src.height };
    gl.bindTexture(gl.TEXTURE_2D, t.tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, src);
    this.params();
    return t;
  }

  /** Upload raw RGBA data (Float32 → RGBA16F, Uint8 → RGBA8), e.g. LUT strips or warp grids. */
  data(w: number, h: number, arr: Float32Array | Uint8Array, nearest = false): Tex {
    const gl = this.gl;
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    if (arr instanceof Float32Array) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.FLOAT, arr);
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, arr);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    this.params();
    if (nearest) {
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    }
    return { tex, w, h, float: arr instanceof Float32Array };
  }

  /** Get a render target from the pool (cleared to transparent). */
  target(w: number, h: number, float = true): Tex {
    w = Math.max(1, Math.ceil(w));
    h = Math.max(1, Math.ceil(h));
    const useFloat = float && this.floatOK;
    const i = this.pool.findIndex((t) => t.w === w && t.h === h && !!t.float === useFloat);
    let t: Tex;
    if (i >= 0) t = this.pool.splice(i, 1)[0];
    else {
      t = this.createTexture(w, h, useFloat);
      const gl = this.gl;
      t.fbo = gl.createFramebuffer()!;
      gl.bindFramebuffer(gl.FRAMEBUFFER, t.fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t.tex, 0);
    }
    t.pooled = true;
    this.bind(t);
    this.clear();
    return t;
  }

  release(t: Tex | null | undefined) {
    if (t && t.pooled && !this.pool.includes(t)) {
      this.pool.push(t);
      // bound memory: keep at most 24 pooled targets
      while (this.pool.length > 24) this.destroy(this.pool.shift()!);
    }
  }

  destroy(t: Tex) {
    const gl = this.gl;
    gl.deleteTexture(t.tex);
    if (t.fbo) gl.deleteFramebuffer(t.fbo);
  }

  bind(t: Tex | null) {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, t ? t.fbo! : null);
    gl.viewport(0, 0, t ? t.w : this.canvas.width, t ? t.h : this.canvas.height);
  }

  clear(r = 0, g = 0, b = 0, a = 0) {
    const gl = this.gl;
    gl.disable(gl.BLEND);
    gl.clearColor(r, g, b, a);
    gl.clear(gl.COLOR_BUFFER_BIT);
  }

  /** Draw the unit quad with the currently bound program. */
  drawQuad() {
    const gl = this.gl;
    gl.bindVertexArray(this.vaoQuad);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  blend(mode: 'none' | 'premult' | 'add') {
    const gl = this.gl;
    if (mode === 'none') gl.disable(gl.BLEND);
    else {
      gl.enable(gl.BLEND);
      gl.blendEquation(gl.FUNC_ADD);
      if (mode === 'premult') gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      else gl.blendFunc(gl.ONE, gl.ONE);
    }
  }

  /** Full-screen shader pass into target. */
  pass(key: string, fs: string, uniforms: Record<string, any>, target: Tex | null) {
    this.bind(target);
    this.blend('none');
    this.use(key, VS_FULL, fs, uniforms);
    this.drawQuad();
  }

  private pbo: WebGLBuffer | null = null;
  private pboSize = 0;
  /** Read back via a pixel-pack buffer (≈3x faster than a direct readPixels on SwiftShader/ANGLE). */
  readPixels(t: Tex): Uint8Array {
    const gl = this.gl;
    this.bind(t);
    const n = t.w * t.h * 4;
    const out = new Uint8Array(n);
    if (!this.pbo) this.pbo = gl.createBuffer();
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, this.pbo);
    if (this.pboSize !== n) {
      gl.bufferData(gl.PIXEL_PACK_BUFFER, n, gl.STREAM_READ);
      this.pboSize = n;
    }
    gl.readPixels(0, 0, t.w, t.h, gl.RGBA, gl.UNSIGNED_BYTE, 0);
    gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, out);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    return out;
  }
}
