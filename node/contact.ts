/**
 * Agent eyes: contact sheets and filmstrips. An agent can't watch video, but it can read one image
 * that shows the motion over time — with timestamps, frame numbers and markers on every cell.
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve, basename } from 'node:path';
import { Session, type SessionOptions } from './session.ts';
import { toFrames, type TimeLike } from '../src/core/time.ts';
import { KinesisError } from '../src/core/errors.ts';

export interface ContactOptions extends SessionOptions {
  every?: TimeLike;
  count?: number;
  cols?: number;
  thumb?: number;
  from?: TimeLike;
  to?: TimeLike;
  out: string;
  title?: string;
}

function framesFor(s: Session, o: { every?: TimeLike; count?: number; from?: TimeLike; to?: TimeLike }) {
  const c = s.comp;
  const tctx = { fps: c.fps, duration: c.duration, marker: (n: string) => c.markers.get(n) };
  const from = o.from != null ? toFrames(o.from, tctx) : 0;
  const to = o.to != null ? Math.min(c.duration, toFrames(o.to, tctx)) : c.duration;
  let step: number;
  if (o.every != null) step = Math.max(1, toFrames(o.every, tctx));
  else step = Math.max(1, (to - from) / (o.count ?? 24));
  const frames: number[] = [];
  for (let f = from; f < to - 1e-6 && frames.length < 400; f += step) frames.push(Math.round(f * 1000) / 1000);
  if (frames.length && to - 1 > frames[frames.length - 1] + step * 0.5 && frames.length < 400) frames.push(to - 1);
  return frames;
}

const esc = (s: string) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]!);

function sheetHtml(title: string, sub: string, cells: { img: string; label: string; tag?: string }[], cols: number, cellW: number, aspect: number) {
  return `<!doctype html><html><head><meta charset="utf-8"><style>
  *{box-sizing:border-box} body{margin:0;background:#0d0d10;color:#e8e6e3;font:500 15px/1.3 Inter,system-ui,sans-serif;padding:22px}
  h1{font-size:20px;margin:0 0 2px;font-weight:700;letter-spacing:.01em} .sub{color:#8c8a86;font-size:13px;margin-bottom:16px}
  .grid{display:grid;grid-template-columns:repeat(${cols},${cellW}px);gap:12px}
  .cell{background:#18181c;border-radius:6px;overflow:hidden;border:1px solid #26262c}
  .img{width:${cellW}px;height:${Math.round(cellW / aspect)}px;background:repeating-conic-gradient(#222 0 25%,#2a2a2a 0 50%) 0 0/16px 16px;display:block}
  .img img{width:100%;height:100%;display:block}
  .lab{display:flex;justify-content:space-between;padding:6px 9px;font-size:14px;font-variant-numeric:tabular-nums}
  .lab b{color:#fff} .lab span{color:#9a9893} .tag{color:#f4c95d !important}
  </style></head><body><h1>${esc(title)}</h1><div class="sub">${esc(sub)}</div><div class="grid">
  ${cells.map((c) => `<div class="cell"><div class="img"><img src="${c.img}"></div><div class="lab"><b>${esc(c.label)}</b>${c.tag ? `<span class="tag">${esc(c.tag)}</span>` : ''}</div></div>`).join('')}
  </div></body></html>`;
}

async function screenshotHtml(s: Session, html: string, out: string, width: number) {
  const page = await s.browser.newPage({ viewport: { width, height: 400 }, deviceScaleFactor: 1 });
  await page.setContent(html, { waitUntil: 'load' });
  await page.evaluate(() => Promise.all([...document.images].map((i) => i.decode().catch(() => {}))));
  mkdirSync(dirname(resolve(out)), { recursive: true });
  await page.screenshot({ path: out, fullPage: true });
  await page.close();
}

export async function contactSheet(file: string, o: ContactOptions) {
  const s = await Session.open(file, { ...o, scale: o.scale ?? 1 });
  try {
    const c = s.comp;
    const frames = framesFor(s, o);
    const cols = o.cols ?? (c.height > c.width ? 6 : 4);
    const thumb = o.thumb ?? (c.height > c.width ? 220 : 360);
    const markers = [...c.markers.entries()];
    const step = frames.length > 1 ? frames[1] - frames[0] : 1;
    const cells: { img: string; label: string; tag?: string }[] = [];
    for (const f of frames) {
      const img = await s.eval<string>('thumb', f, thumb);
      const m = markers.filter(([, mf]) => mf >= f - step / 2 && mf < f + step / 2).map(([n]) => `◆ ${n}`).join(' ');
      cells.push({ img, label: `${(f / c.fps).toFixed(2)}s`, tag: m || `f${Math.round(f)}` });
    }
    const title = o.title ?? basename(s.file);
    const sub = `${c.width}×${c.height} · ${c.fps}fps · ${(c.duration / c.fps).toFixed(2)}s · ${frames.length} frames, every ${(step / c.fps).toFixed(2)}s${markers.length ? ` · markers: ${markers.map(([n, f]) => `${n}@${(f / c.fps).toFixed(2)}s`).join(', ')}` : ''}`;
    await screenshotHtml(s, sheetHtml(title, sub, cells, cols, thumb, c.width / c.height), o.out, cols * (thumb + 12) + 44);
    return { out: resolve(o.out), frames, cols, consoleErrors: s.consoleErrors.slice(0, 5) };
  } finally {
    await s.close();
  }
}

export interface StripOptions extends SessionOptions {
  layer?: string;
  from?: TimeLike;
  to?: TimeLike;
  every?: TimeLike;
  out: string;
  thumb?: number;
}

/** Dense filmstrip, optionally cropped to one layer's motion envelope. */
export async function filmstrip(file: string, o: StripOptions) {
  const s = await Session.open(file, { ...o, scale: 1 });
  try {
    const c = s.comp;
    const tctx = { fps: c.fps, duration: c.duration, marker: (n: string) => c.markers.get(n) };
    const from = o.from != null ? toFrames(o.from, tctx) : 0;
    const to = o.to != null ? toFrames(o.to, tctx) : Math.min(c.duration, from + c.fps);
    const step = o.every != null ? toFrames(o.every, tctx) : Math.max(1, Math.round((to - from) / 16));
    const frames: number[] = [];
    for (let f = from; f <= to && frames.length < 120; f += step) frames.push(f);
    let rect: [number, number, number, number] = [0, 0, c.width, c.height];
    if (o.layer) {
      let u: number[] | null = null;
      let found = false;
      for (const f of frames) {
        const info = await s.eval<any>('inspect', f);
        const r = info.layers.find((l: any) => l.name === o.layer);
        if (r) found = true;
        if (r?.bounds && r.visible) {
          const b = r.bounds;
          u = u ? [Math.min(u[0], b[0]), Math.min(u[1], b[1]), Math.max(u[2], b[0] + b[2]), Math.max(u[3], b[1] + b[3])] : [b[0], b[1], b[0] + b[2], b[1] + b[3]];
        }
      }
      if (!found) throw new KinesisError('E_LAYER', `No layer named "${o.layer}"`, { hint: `Layers: ${c.layers.map((l) => l.name).join(', ')}` });
      if (u) {
        const pad = 24;
        const x0 = Math.max(0, u[0] - pad), y0 = Math.max(0, u[1] - pad);
        rect = [x0, y0, Math.min(c.width, u[2] + pad) - x0, Math.min(c.height, u[3] + pad) - y0];
      }
    }
    const thumb = o.thumb ?? Math.min(420, Math.max(160, Math.round(rect[2] * 0.6)));
    const cells: { img: string; label: string; tag?: string }[] = [];
    for (const f of frames) cells.push({ img: await s.eval<string>('region', f, rect, thumb), label: `${(f / c.fps).toFixed(3)}s`, tag: `f${Math.round(f)}` });
    const cols = Math.max(1, Math.min(8, Math.floor(1800 / (thumb + 12))));
    await screenshotHtml(s, sheetHtml(`${basename(s.file)}${o.layer ? ` — layer "${o.layer}"` : ''}`, `frames ${from}–${to} every ${step}f · crop ${rect.map(Math.round).join(',')}`, cells, cols, thumb, rect[2] / rect[3]), o.out, cols * (thumb + 12) + 44);
    return { out: resolve(o.out), frames, rect, consoleErrors: s.consoleErrors.slice(0, 5) };
  } finally {
    await s.close();
  }
}
