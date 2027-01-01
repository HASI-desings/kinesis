/**
 * Browser entry. Exposes window.__kinesis, the control surface the Node host drives:
 *
 *   await __kinesis.ready()          fonts, images, video frames loaded (no font flash on frame 0)
 *   await __kinesis.seek(frame)      render a frame to the on-page canvas
 *   await __kinesis.capture(frame)   render + POST raw RGBA to the host (fast binary path)
 *   await __kinesis.inspect(frame)   per-layer computed bounds/opacity/transforms (JSON)
 *   await __kinesis.thumb(frame, w)  PNG data URL (contact sheets)
 */
import { Compositor } from './compositor.ts';
import type { Comp } from '../src/core/comp.ts';
import type { Assets } from './raster.ts';
import { makeAudioQuery, type AudioData } from '../src/core/audio.ts';

export interface BootConfig {
  format?: string;
  width?: number;
  height?: number;
  scale: number;
  /** asset path -> served URL */
  assets: Record<string, string>;
  fonts: { family: string; weight: string; style: string; url: string; unicodeRange?: string; stretch?: string }[];
  videos: Record<string, { url: string; fps: number; frames: number }>;
  audio?: AudioData;
  transparent?: boolean;
  noMotionBlur?: boolean;
  token?: string;
  /** data prepared in Node for effects (parsed LUTs, …), keyed 'kind:src' */
  extras?: Record<string, any>;
  /** motion-tracking results keyed by request */
  tracks?: Record<string, any>;
}

declare global {
  interface Window {
    __KINESIS_CONFIG__: BootConfig;
    __kinesis: any;
  }
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((res, rej) => {
    const img = new Image();
    img.decoding = 'sync';
    img.onload = () => img.decode().then(() => res(img), () => res(img));
    img.onerror = () => rej(Object.assign(new Error(`Failed to load image ${url}`), { code: 'E_ASSET' }));
    img.src = url;
  });
}

function collectComps(c: Comp, out = new Set<Comp>()): Set<Comp> {
  if (out.has(c)) return out;
  out.add(c);
  for (const ch of c.children) collectComps(ch, out);
  return out;
}

export function boot(sceneModule: any) {
  const cfg = window.__KINESIS_CONFIG__;
  let comp: Comp = sceneModule?.default ?? sceneModule;
  if (!comp || !(comp as any).__comp) throw Object.assign(new Error('Scene must `export default comp(...)`'), { code: 'E_SCENE' });
  if (cfg.format || cfg.width) comp = comp.variant({ format: cfg.format as any, width: cfg.width, height: cfg.height });

  const images = new Map<string, HTMLImageElement>();
  const svgs = new Map<string, HTMLImageElement>();
  const videoFrames = new Map<string, HTMLImageElement>();
  const assets: Assets = {
    image: (src) => images.get(src),
    svg: (key) => svgs.get(key),
    extra: (kind, key) => cfg.extras?.[`${kind}:${key}`],
    video: (src, time, loop) => {
      const v = cfg.videos[src];
      if (v && loop) time = time % (v.frames / v.fps);
      if (!v) return undefined;
      return videoFrames.get(`${src}#${videoIndex(v, time)}`);
    },
  };
  const videoIndex = (v: { fps: number; frames: number }, time: number) => Math.max(0, Math.min(v.frames - 1, Math.floor(time * v.fps + 1e-6)));

  const canvas = document.createElement('canvas');
  canvas.id = 'kinesis';
  document.body.appendChild(canvas);
  const comp0 = comp;
  const W = Math.round(comp.width * cfg.scale), H = Math.round(comp.height * cfg.scale);
  canvas.width = W;
  canvas.height = H;
  const compositor = new Compositor(canvas, assets);
  if (cfg.tracks) {
    const m = new Map(Object.entries(cfg.tracks));
    for (const c of collectComps(comp)) c.trackData = m;
  }
  if (cfg.audio) {
    const q = makeAudioQuery(cfg.audio);
    for (const c of collectComps(comp)) c.audioQuery = q;
  }

  let readyP: Promise<void> | null = null;
  async function ready() {
    readyP ??= (async () => {
      // fonts: register every face, then force-load them before frame 0
      await Promise.all(cfg.fonts.map(async (f) => {
        const face = new FontFace(f.family, `url(${f.url})`, { weight: f.weight, style: f.style, ...(f.unicodeRange ? { unicodeRange: f.unicodeRange } : {}), ...((f as any).stretch ? { stretch: (f as any).stretch } : {}) });
        await face.load();
        document.fonts.add(face);
      }));
      await document.fonts.ready;
      // images + svgs used anywhere in the comp tree
      const jobs: Promise<any>[] = [];
      for (const c of collectComps(comp)) {
        for (const l of c.layers) {
          if (l.type === 'image' && !images.has(l.props.src)) {
            const url = cfg.assets[l.props.src];
            if (!url) throw Object.assign(new Error(`Missing image asset "${l.props.src}"`), { code: 'E_ASSET', site: l.site });
            images.set(l.props.src, undefined as any);
            jobs.push(loadImage(url).then((img) => images.set(l.props.src, img)));
          }
          for (const e of (l.props as any).effects ?? []) {
            const src = (e.params as any)?.src;
            if (typeof src !== 'string' || e.type === 'lut' || images.has(src) || !cfg.assets[src]) continue;
            images.set(src, undefined as any);
            jobs.push(loadImage(cfg.assets[src]).then((img) => images.set(src, img)));
          }
          if (l.type === 'svg') {
            const key = l.props.src ?? l.props.markup;
            if (svgs.has(key)) continue;
            svgs.set(key, undefined as any);
            let url: string;
            if (l.props.markup) {
              let m: string = l.props.markup;
              if (!/xmlns=/.test(m)) m = m.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
              url = URL.createObjectURL(new Blob([m], { type: 'image/svg+xml' }));
            } else {
              url = cfg.assets[l.props.src];
              if (!url) throw Object.assign(new Error(`Missing svg asset "${l.props.src}"`), { code: 'E_ASSET', site: l.site });
            }
            jobs.push(loadImage(url).then((img) => svgs.set(key, img)));
          }
        }
      }
      await Promise.all(jobs);
    })();
    return readyP;
  }

  /** Load the video frames needed at this frame (async, before drawing). */
  async function prepareFrame(frame: number) {
    const need: [string, number][] = [];
    const visit = (c: Comp, f: number) => {
      const tree = c.evaluate(f);
      for (const l of tree.layers) {
        if (l.type === 'video') {
          const v = cfg.videos[l.content.src];
          if (v) need.push([l.content.src, videoIndex(v, l.content.loop ? l.content.time % (v.frames / v.fps) : l.content.time)]);
        }
        if (l.type === 'precomp' && l.content.tree) {
          const child = c.layers.find((x) => x.id === l.id)?.props.comp;
          if (child) visit(child, l.content.childFrame);
        }
      }
    };
    if (Object.keys(cfg.videos).length) {
      visit(comp, frame);
      await Promise.all(need.map(async ([src, i]) => {
        const k = `${src}#${i}`;
        if (videoFrames.has(k)) return;
        const img = await loadImage(cfg.videos[src].url.replace('{n}', String(i + 1).padStart(6, '0')));
        videoFrames.set(k, img);
        if (videoFrames.size > 240) videoFrames.delete(videoFrames.keys().next().value!);
      }));
    }
  }

  async function renderFrame(frame: number, opts: { inspect?: boolean; hide?: number[]; scale?: number } = {}) {
    await ready();
    await prepareFrame(frame);
    compositor.records = [];
    const buf = compositor.renderComp(comp, frame, { scale: opts.scale ?? cfg.scale, inspect: opts.inspect, hide: opts.hide ? new Set(opts.hide) : undefined, noMotionBlur: cfg.noMotionBlur });
    const out = compositor.finalize(buf, !!cfg.transparent);
    compositor.g.release(buf);
    return out;
  }

  window.__kinesis = {
    comp,
    info: () => ({ width: comp.width, height: comp.height, fps: comp.fps, duration: comp.duration, scale: cfg.scale, layers: comp.layers.map((l) => ({ id: l.id, name: l.name, type: l.type, site: l.site })) }),
    ready,
    async seek(frame: number) {
      const out = await renderFrame(frame);
      compositor.present(out);
      compositor.g.release(out);
      return true;
    },
    async capture(frame: number, url: string) {
      const out = await renderFrame(frame);
      const px = compositor.g.readPixels(out);
      compositor.g.release(out);
      // a Blob body is ~10x faster than a typed-array body through Chromium's network service
      const r = await fetch(url, { method: 'POST', body: new Blob([px as Uint8Array<ArrayBuffer>]), headers: { 'content-type': 'application/octet-stream' } });
      if (!r.ok) throw new Error(`frame upload failed: ${r.status}`);
      return px.length;
    },
    /** raw pixels as base64 (small images only — thumbnails, contrast probes) */
    async pixels(frame: number, opts: { hide?: number[]; scale?: number } = {}) {
      const out = await renderFrame(frame, opts);
      const px = compositor.g.readPixels(out);
      const w = out.w, h = out.h;
      compositor.g.release(out);
      return { w, h, data: toBase64(px) };
    },
    async inspect(frame: number) {
      const out = await renderFrame(frame, { inspect: true });
      compositor.g.release(out);
      return { frame, time: frame / comp.fps, width: comp.width, height: comp.height, layers: compositor.records };
    },
    /** PNG data URL of a region (comp px) at a given output width — for filmstrips of one layer. */
    async region(frame: number, rect: [number, number, number, number], width: number) {
      const k = Math.min(2, width / rect[2]);
      const out = await renderFrame(frame, { scale: k });
      compositor.present(out);
      compositor.g.release(out);
      const c2 = document.createElement('canvas');
      c2.width = Math.round(rect[2] * k);
      c2.height = Math.round(rect[3] * k);
      const x = c2.getContext('2d')!;
      x.drawImage(canvas, rect[0] * k, rect[1] * k, rect[2] * k, rect[3] * k, 0, 0, c2.width, c2.height);
      return c2.toDataURL('image/png');
    },
    async thumb(frame: number, width: number) {
      const out = await renderFrame(frame, { scale: Math.min(cfg.scale, width / comp.width) });
      compositor.present(out);
      compositor.g.release(out);
      const c2 = document.createElement('canvas');
      c2.width = width;
      c2.height = Math.round((width * comp.height) / comp.width);
      const x = c2.getContext('2d')!;
      x.imageSmoothingQuality = 'high';
      x.drawImage(canvas, 0, 0, c2.width, c2.height);
      return c2.toDataURL('image/png');
    },
    comp0,
  };
}

function toBase64(u8: Uint8Array): string {
  let s = '';
  const chunk = 0x8000;
  for (let i = 0; i < u8.length; i += chunk) s += String.fromCharCode.apply(null, u8.subarray(i, i + chunk) as any);
  return btoa(s);
}
