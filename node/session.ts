/**
 * A render session = scene loaded in Node + assets prepared + a local HTTP server + N browser pages.
 * Every CLI command (still, contact, inspect, lint, render, preview) is built on this.
 */
import { parseCube } from './lut.ts';
import { runTrack } from './track.ts';
import type { TrackData } from '../src/core/tracking.ts';
import http from 'node:http';
import { createHash, randomBytes } from 'node:crypto';
import { createReadStream, existsSync, mkdirSync, readdirSync, statSync, readFileSync } from 'node:fs';
import { join, resolve, extname } from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { chromium, type Browser, type Page } from 'playwright';
import { loadSceneNode, bundleBrowser, CACHE } from './bundle.ts';
import { resolveFont } from './fonts.ts';
import { analyzeAudio } from './audio.ts';
import { KinesisError } from '../src/core/errors.ts';
import { makeAudioQuery, type AudioData } from '../src/core/audio.ts';
import type { Comp } from '../src/core/comp.ts';
import type { BootConfig } from '../runtime/index.ts';

export interface SessionOptions {
  format?: string;
  width?: number;
  height?: number;
  /** render scale (0.5 = draft) */
  scale?: number;
  workers?: number;
  transparent?: boolean;
  noMotionBlur?: boolean;
  /** keep browser visible (debug) */
  headed?: boolean;
  /** serve only (no Chromium) — used by `kinesis preview` */
  noBrowser?: boolean;
  /** fixed port for the HTTP server (0 = random) */
  port?: number;
  /** extra HTTP routes; return true when handled */
  routes?: (req: http.IncomingMessage, res: http.ServerResponse, path: string) => boolean;
}

const MIME: Record<string, string> = {
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.otf': 'font/otf', '.js': 'text/javascript', '.html': 'text/html',
};

/** Run every c.track() job in the comp tree and attach the results (Node side). Returns them for the browser. */
export function injectTracks(comp: Comp, dir: string): Record<string, TrackData> {
  const out: Record<string, TrackData> = {};
  for (const c of allComps(comp)) for (const t of c.tracks) out[t.key] ??= runTrack(dir, t);
  const m = new Map(Object.entries(out));
  for (const c of allComps(comp)) c.trackData = m;
  return out;
}

export function allComps(c: Comp, out = new Set<Comp>()): Set<Comp> {
  if (out.has(c)) return out;
  out.add(c);
  for (const ch of c.children) allComps(ch, out);
  return out;
}

/** Gather every font family/weight a scene uses. */
export function fontRequests(comp: Comp) {
  const req = new Map<string, { weights: Set<string>; italic: boolean; src?: string; stretch?: boolean }>();
  const add = (family: string, weight: any, italic = false, src?: string, stretch = false) => {
    if (!family || typeof family !== 'string') return;
    const e = req.get(family) ?? { weights: new Set<string>(), italic: false, src };
    e.weights.add(String(weight ?? 400));
    e.italic ||= italic;
    e.stretch ||= stretch;
    if (src) e.src = src;
    req.set(family, e);
  };
  for (const c of allComps(comp)) {
    for (const f of c.fonts) {
      if (f.weights?.length) for (const w of f.weights) add(f.family, w, f.italic, f.src);
      else add(f.family, 400, f.italic, f.src);
    }
    for (const l of c.layers) if (l.type === 'text') add(typeof l.props.font === 'string' ? l.props.font : 'Inter', typeof l.props.weight === 'number' || typeof l.props.weight === 'string' ? l.props.weight : 400, !!l.props.italic, undefined, typeof l.props.stretch === 'number' && l.props.stretch !== 100);
  }
  if (![...req.keys()].includes('Inter')) add('Inter', 400); // fallback face always available
  return req;
}

export class Session {
  comp!: Comp;
  file!: string;
  dir!: string;
  server!: http.Server;
  port = 0;
  browser!: Browser;
  pages: Page[] = [];
  config!: BootConfig;
  audio?: AudioData;
  private files = new Map<string, string>();
  private frameWaiters = new Map<string, (b: Buffer) => void>();
  private bundle = '';
  readonly token = randomBytes(6).toString('hex');
  consoleErrors: string[] = [];

  constructor(readonly opts: SessionOptions = {}) {}

  static async open(file: string, opts: SessionOptions = {}): Promise<Session> {
    const s = new Session(opts);
    await s.init(file);
    return s;
  }

  /** Real scene file:line for a top-level layer (browser bundle sites are not source-mapped). */
  siteOf(id: number): string | undefined {
    return this.comp.layers.find((l) => l.id === id)?.site;
  }

  /** Node-side comp at the requested format (for timing/lint). */
  async init(file: string) {
    await this.load(file);
    await this.startServer();
    if (this.opts.noBrowser) return;
    this.browser = await chromium.launch({
      headless: !this.opts.headed,
      args: ['--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-gpu-rasterization', '--force-color-profile=srgb', '--font-render-hinting=none', '--disable-lcd-text', '--hide-scrollbars'],
    });
    const n = Math.max(1, this.opts.workers ?? 1);
    this.pages = await Promise.all(Array.from({ length: n }, () => this.newPage()));
  }

  /** (Re)build the scene: Node comp, assets, fonts and the browser bundle. Safe to call again for hot reload. */
  async load(file = this.file) {
    const { comp, file: abs, dir } = await loadSceneNode(file);
    this.file = abs;
    this.dir = dir;
    this.comp = this.opts.format || this.opts.width ? comp.variant({ format: this.opts.format as any, width: this.opts.width, height: this.opts.height }) : comp;
    await this.prepare();
    this.bundle = await bundleBrowser(abs);
  }

  private register(abs: string): string {
    const id = createHash('sha1').update(abs).digest('hex').slice(0, 12);
    this.files.set(id, abs);
    return `/f/${id}/${encodeURIComponent(abs.split('/').pop()!)}`;
  }

  /** Resolve fonts, images, videos and audio referenced by the scene. */
  private async prepare() {
    const assets: Record<string, string> = {};
    const videos: BootConfig['videos'] = {};
    for (const c of allComps(this.comp)) {
      for (const l of c.layers) {
        const src: string | undefined = l.type === 'image' || l.type === 'video' || (l.type === 'svg' && l.props.src) ? l.props.src : undefined;
        if (!src) continue;
        if (/^https?:/.test(src)) {
          assets[src] = await this.fetchRemote(src);
          continue;
        }
        const abs = resolve(this.dir, src);
        if (!existsSync(abs)) throw new KinesisError('E_ASSET', `Missing ${l.type} file "${src}" (resolved to ${abs})`, { site: l.site, hint: 'Asset paths are relative to the scene file. Check the filename and extension.' });
        if (l.type === 'video') videos[src] = await this.extractVideo(abs, c.fps);
        else assets[src] = this.register(abs);
      }
    }
    // effect-referenced files: image maps are served like images; LUTs are parsed here into data
    const extras: Record<string, any> = {};
    for (const c of allComps(this.comp)) {
      for (const l of c.layers) {
        for (const e of (l.props as any).effects ?? []) {
          const src = e.params?.src;
          if (typeof src !== 'string') continue;
          const abs = resolve(this.dir, src);
          if (!/^https?:/.test(src) && !existsSync(abs)) throw new KinesisError('E_ASSET', `Missing file "${src}" for fx.${e.type} (resolved to ${abs})`, { site: l.site, hint: 'Effect file paths are relative to the scene file.' });
          if (e.type === 'lut') extras['lut:' + src] ??= parseCube(readFileSync(abs, 'utf8'), src);
          else if (!assets[src]) assets[src] = /^https?:/.test(src) ? await this.fetchRemote(src) : this.register(abs);
        }
      }
    }
    const fonts: BootConfig['fonts'] = [];
    for (const [family, r] of fontRequests(this.comp)) {
      const faces = await resolveFont(family, [...r.weights], r.italic, r.src, this.dir, r.stretch);
      for (const f of faces) fonts.push({ family: f.family, weight: f.weight, style: f.style, url: this.register(f.file), ...(f.unicodeRange ? { unicodeRange: f.unicodeRange } : {}), ...(f.stretch ? { stretch: f.stretch } : {}) } as any);
    }
    if (this.comp.audioSrc) {
      const abs = resolve(this.dir, this.comp.audioSrc);
      this.audio = await analyzeAudio(abs, this.comp.fps);
      const q = makeAudioQuery(this.audio);
      for (const c of allComps(this.comp)) c.audioQuery = q;
    }
    const tracks = injectTracks(this.comp, this.dir);
    this.config = {
      format: this.opts.format, width: this.opts.width, height: this.opts.height,
      scale: this.opts.scale ?? 1, assets, fonts, videos, audio: this.audio, extras, tracks,
      transparent: this.opts.transparent ?? this.comp.background == null, noMotionBlur: this.opts.noMotionBlur, token: this.token,
    };
  }

  private async fetchRemote(url: string): Promise<string> {
    const dir = join(CACHE, 'remote');
    mkdirSync(dir, { recursive: true });
    const out = join(dir, createHash('sha1').update(url).digest('hex').slice(0, 16) + (extname(new URL(url).pathname) || '.bin'));
    if (!existsSync(out)) {
      const r = await fetch(url);
      if (!r.ok) throw new KinesisError('E_ASSET', `Could not download ${url}: HTTP ${r.status}`);
      const { writeFileSync } = await import('node:fs');
      writeFileSync(out, Buffer.from(await r.arrayBuffer()));
    }
    return this.register(out);
  }

  /** Pre-extract video frames at the comp frame rate (deterministic seeking). */
  private async extractVideo(abs: string, fps: number) {
    const key = createHash('sha1').update(`${abs}|${statSync(abs).mtimeMs}|${fps}`).digest('hex').slice(0, 16);
    const dir = join(CACHE, 'video', key);
    if (!existsSync(join(dir, 'done'))) {
      mkdirSync(dir, { recursive: true });
      const r = spawnSync('ffmpeg', ['-v', 'error', '-y', '-i', abs, '-vf', `fps=${fps}`, '-q:v', '2', join(dir, '%06d.jpg')]);
      if (r.status !== 0) throw new KinesisError('E_ASSET', `ffmpeg could not read video ${abs}: ${r.stderr}`);
      spawnSync('touch', [join(dir, 'done')]);
    }
    const frames = readdirSync(dir).filter((f) => f.endsWith('.jpg')).length;
    const id = createHash('sha1').update(dir).digest('hex').slice(0, 12);
    this.files.set(id, dir);
    return { url: `/d/${id}/{n}.jpg`, fps, frames };
  }

  private async startServer() {
    this.server = http.createServer((req, res) => {
      const url = new URL(req.url!, 'http://x');
      const p = url.pathname;
      if (req.method === 'POST' && p.startsWith('/frame/')) {
        const chunks: Buffer[] = [];
        req.on('data', (d) => chunks.push(d));
        req.on('end', () => {
          const key = p.slice(7);
          const w = this.frameWaiters.get(key);
          this.frameWaiters.delete(key);
          w?.(Buffer.concat(chunks));
          res.writeHead(w ? 204 : 410).end();
        });
        return;
      }
      if (this.opts.routes?.(req, res, p)) return;
      if (p === '/' || p === '/index.html') {
        res.writeHead(200, { 'content-type': 'text/html' });
        res.end(this.html());
        return;
      }
      if (p === '/bundle.js') {
        res.writeHead(200, { 'content-type': 'text/javascript', 'cache-control': 'no-store' });
        res.end(this.bundle);
        return;
      }
      const m = /^\/(f|d)\/([0-9a-f]+)\/(.+)$/.exec(p);
      if (m) {
        const base = this.files.get(m[2]);
        const file = m[1] === 'f' ? base : base && join(base, decodeURIComponent(m[3]));
        if (file && existsSync(file)) {
          res.writeHead(200, { 'content-type': MIME[extname(file).toLowerCase()] ?? 'application/octet-stream', 'access-control-allow-origin': '*' });
          createReadStream(file).pipe(res);
          return;
        }
      }
      res.writeHead(404).end('not found');
    });
    await new Promise<void>((r) => this.server.listen(this.opts.port ?? 0, '127.0.0.1', r));
    this.port = (this.server.address() as any).port;
  }

  html() {
    return `<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0;background:transparent}canvas{display:block}</style></head><body>
<script>window.__KINESIS_CONFIG__ = ${JSON.stringify(this.config)};</script>
<script src="/bundle.js"></script></body></html>`;
  }

  get url() {
    return `http://127.0.0.1:${this.port}/`;
  }

  private async newPage(): Promise<Page> {
    const page = await this.browser.newPage({ viewport: { width: 800, height: 600 }, deviceScaleFactor: 1 });
    page.on('pageerror', (e) => this.consoleErrors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error') this.consoleErrors.push(m.text()); });
    await page.goto(this.url);
    const bootErr = await page.evaluate(() => (window as any).__KINESIS_BOOT_ERROR__);
    if (bootErr) throw new KinesisError(bootErr.code ?? 'E_SCENE', bootErr.message, { site: bootErr.site });
    try {
      await page.evaluate(() => (window as any).__kinesis.ready());
    } catch (e: any) {
      throw pageError(e);
    }
    return page;
  }

  /** Render a frame on a page and receive its raw RGBA via the HTTP side channel. */
  async capture(frame: number, page = this.pages[0]): Promise<Buffer> {
    const key = `${this.token}-${randomBytes(4).toString('hex')}`;
    const got = new Promise<Buffer>((res) => this.frameWaiters.set(key, res));
    try {
      await page.evaluate(([f, u]) => (window as any).__kinesis.capture(f, u), [frame, `/frame/${key}`] as const);
    } catch (e: any) {
      this.frameWaiters.delete(key);
      throw pageError(e);
    }
    return got;
  }

  async eval<T>(fn: string, ...args: any[]): Promise<T> {
    try {
      return await this.pages[0].evaluate(([f, a]) => (window as any).__kinesis[f as string](...(a as any[])), [fn, args] as const);
    } catch (e: any) {
      throw pageError(e);
    }
  }

  /** Output pixel size at the session's render scale. */
  get outSize(): [number, number] {
    const s = this.opts.scale ?? 1;
    return [Math.round(this.comp.width * s), Math.round(this.comp.height * s)];
  }

  async close() {
    await this.browser?.close().catch(() => {});
    await new Promise((r) => this.server?.close(r));
  }
}

function pageError(e: any): KinesisError {
  const msg = String(e?.message ?? e).replace(/^page\.evaluate: (Error: )?/, '').split('\n')[0];
  const code = /code: '?(E_[A-Z]+)/.exec(String(e?.message))?.[1] ?? (/Unknown effect/.test(msg) ? 'E_EFFECT' : /easing/i.test(msg) ? 'E_EASE' : /Cannot parse time/.test(msg) ? 'E_TIME' : 'E_RENDER');
  return new KinesisError(code, msg, { hint: code === 'E_RENDER' ? 'Run `kinesis lint` for a precise location; this error came from the browser renderer.' : undefined });
}

/** Check that ffmpeg exists. */
export function ensureFfmpeg() {
  const r = spawnSync('ffmpeg', ['-version']);
  if (r.error) throw new KinesisError('E_FFMPEG', 'ffmpeg is not installed or not on PATH', { hint: 'macOS: brew install ffmpeg' });
}

export { spawn };
