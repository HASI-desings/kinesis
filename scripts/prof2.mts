import { Session } from '../node/session.ts';
const s = await Session.open('tests/scenes/empty.ts', { scale: 1 });
const r = await s.pages[0].evaluate(async () => {
  const k = (window as any).__kinesis;
  const W = 1920, H = 1080;
  const c = document.querySelector('canvas') as HTMLCanvasElement;
  const gl = c.getContext('webgl2')!;
  const out: any = {};
  let t = performance.now();
  await k.seek(1); gl.finish();
  out.seekFinish = performance.now() - t;
  const fbo = gl.createFramebuffer(); const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, W, H, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  const px = new Uint8Array(W * H * 4);
  t = performance.now(); for (let i = 0; i < 5; i++) gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, px); out.readPixels = (performance.now() - t) / 5;
  // PBO async readback
  const pbo = gl.createBuffer(); gl.bindBuffer(gl.PIXEL_PACK_BUFFER, pbo); gl.bufferData(gl.PIXEL_PACK_BUFFER, W * H * 4, gl.STREAM_READ);
  t = performance.now(); for (let i = 0; i < 5; i++) { gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, 0); gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, px); } out.pbo = (performance.now() - t) / 5;
  gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
  t = performance.now(); for (let i = 0; i < 3; i++) await fetch('/frame/x', { method: 'POST', body: px }); out.fetch = (performance.now() - t) / 3;
  // float target readback through the pipeline
  t = performance.now(); for (let i = 0; i < 3; i++) { await k.pixels(1, { scale: 0.05 }); } out.tiny = (performance.now() - t) / 3;
  return out;
});
console.log(r);
await s.close();
