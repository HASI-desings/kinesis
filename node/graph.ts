/**
 * Graph-editor equivalent: plot a property's VALUE graph and SPEED graph to a PNG, with keyframes
 * and their easing names marked. Pure Node evaluation + an SVG rasterized by Chromium.
 */
import { chromium } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve, basename } from 'node:path';
import { loadSceneNode } from './bundle.ts';
import { evalProp, isTrack } from '../src/core/property.ts';
import { toFrames, type TimeLike } from '../src/core/time.ts';
import { KinesisError } from '../src/core/errors.ts';
import type { Comp, Layer } from '../src/core/comp.ts';

export interface GraphOptions { layer: string; prop: string; out: string; from?: TimeLike; to?: TimeLike; format?: string; samples?: number }

const getPath = (o: any, p: string) => p.split('.').reduce((a, k) => (a == null ? undefined : a[k]), o);

/** Sample a layer property over time (Node only). */
export function sampleProp(comp: Comp, layer: Layer, prop: string, from: number, to: number, n: number) {
  const raw = getPath(layer.props, prop);
  if (raw === undefined) throw new KinesisError('E_PROP', `Layer "${layer.name}" has no property "${prop}"`, { site: layer.site, hint: `Set properties: ${Object.keys(layer.props).filter((k) => layer.props[k] != null).join(', ')}` });
  const times: number[] = [], values: number[][] = [];
  for (let i = 0; i <= n; i++) {
    const f = from + ((to - from) * i) / n;
    const v = evalProp(raw, comp.ctxFor(layer, f, prop));
    const arr = typeof v === 'number' ? [v] : Array.isArray(v) ? v.filter((x) => typeof x === 'number') : [];
    times.push(f);
    values.push(arr);
  }
  const keys = isTrack(raw) ? raw.compiled(comp.ctxFor(layer, 0, prop)).map((k) => ({ frame: k.f + layer.offset, ease: k.ease.easeName ?? 'custom', value: k.v })) : [];
  return { times, values, keys, isTrack: isTrack(raw), isExpr: typeof raw === 'function' };
}

export async function graph(file: string, o: GraphOptions) {
  const { comp: base } = await loadSceneNode(file);
  const comp = o.format ? base.variant({ format: o.format as any }) : base;
  const layer = comp.layerByName(o.layer);
  if (!layer) throw new KinesisError('E_LAYER', `No layer named "${o.layer}"`, { hint: `Layers: ${comp.layers.map((l) => l.name).join(', ')}` });
  const tctx = { fps: comp.fps, duration: comp.duration, marker: (n: string) => comp.markers.get(n) };
  const from = o.from != null ? toFrames(o.from, tctx) : 0;
  const to = o.to != null ? toFrames(o.to, tctx) : comp.duration;
  const n = o.samples ?? Math.min(1200, Math.max(200, Math.round((to - from) * 4)));
  const s = sampleProp(comp, layer, o.prop, from, to, n);
  const ch = Math.max(0, ...s.values.map((v) => v.length));
  if (!ch) throw new KinesisError('E_PROP', `"${o.prop}" is not numeric — graphs need numbers or number arrays`);
  // speed = |dv/dt| per second (vector magnitude for arrays)
  const dt = (to - from) / n / comp.fps;
  const speed = s.values.map((v, i) => {
    const a = s.values[Math.max(0, i - 1)], b = s.values[Math.min(n, i + 1)];
    const span = (Math.min(n, i + 1) - Math.max(0, i - 1)) * dt || 1;
    return Math.hypot(...b.map((x, k) => (x - (a[k] ?? x)) / span));
  });
  let peak = 0, peakAt = 0;
  speed.forEach((v, i) => { if (v > peak) { peak = v; peakAt = s.times[i] / comp.fps; } });
  const svg = renderSvg(`${basename(file)} · ${o.layer}.${o.prop}`, s, speed, ch, comp.fps, from, to, [...comp.markers]);
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1400, height: 820 } });
    await page.setContent(`<html><body style="margin:0;background:#0f0f13">${svg}</body></html>`);
    mkdirSync(dirname(resolve(o.out)), { recursive: true });
    await page.screenshot({ path: o.out, fullPage: true });
  } finally {
    await browser.close();
  }
  return {
    out: resolve(o.out), channels: ch, peakSpeed: +peak.toFixed(2), peakAt: +peakAt.toFixed(3),
    keyframes: s.keys.map((k) => ({ time: +(k.frame / comp.fps).toFixed(3), ease: k.ease, value: k.value })),
    expression: s.isExpr,
  };
}

const COLORS = ['#f87171', '#4ade80', '#60a5fa', '#facc15'];

/** tick label with just enough decimals to tell neighbouring ticks apart */
function tick(v: number, step: number) {
  const d = Math.max(0, Math.min(4, Math.ceil(-Math.log10(Math.abs(step) || 1)) + 1));
  return v.toFixed(step >= 10 ? 0 : d);
}

function renderSvg(title: string, s: ReturnType<typeof sampleProp>, speed: number[], ch: number, fps: number, from: number, to: number, markers: [string, number][]) {
  const W = 1400, PH = 330, L = 80, R = 30, top1 = 110, top2 = 490;
  const x = (f: number) => L + ((f - from) / (to - from || 1)) * (W - L - R);
  const all = s.values.flat();
  let lo = Math.min(...all), hi = Math.max(...all);
  if (hi - lo < 1e-9) { lo -= 1; hi += 1; }
  const pad = (hi - lo) * 0.08;
  lo -= pad; hi += pad;
  const y1 = (v: number) => top1 + PH - ((v - lo) / (hi - lo)) * PH;
  const sp = Math.max(...speed, 1e-9);
  const y2 = (v: number) => top2 + PH - (v / (sp * 1.1)) * PH;
  const grid = (top: number, labels: (i: number) => string) => Array.from({ length: 5 }, (_, i) => {
    const yy = top + (PH * i) / 4;
    return `<line x1="${L}" x2="${W - R}" y1="${yy}" y2="${yy}" stroke="#26262e"/><text x="${L - 10}" y="${yy + 4}" fill="#77757f" font-size="12" text-anchor="end">${labels(i)}</text>`;
  }).join('');
  const tticks = Array.from({ length: 11 }, (_, i) => {
    const f = from + ((to - from) * i) / 10;
    return `<line x1="${x(f)}" x2="${x(f)}" y1="${top1}" y2="${top2 + PH}" stroke="#1c1c22"/><text x="${x(f)}" y="${top2 + PH + 22}" fill="#77757f" font-size="12" text-anchor="middle">${(f / fps).toFixed(2)}s</text>`;
  }).join('');
  const lines = Array.from({ length: ch }, (_, c) => `<polyline fill="none" stroke="${COLORS[c % 4]}" stroke-width="2.5" points="${s.values.map((v, i) => `${x(s.times[i]).toFixed(1)},${y1(v[c] ?? 0).toFixed(1)}`).join(' ')}"/>`).join('');
  const speedLine = `<polyline fill="rgba(167,139,250,0.12)" stroke="#a78bfa" stroke-width="2.5" points="${x(s.times[0])},${y2(0)} ${speed.map((v, i) => `${x(s.times[i]).toFixed(1)},${y2(v).toFixed(1)}`).join(' ')} ${x(s.times[s.times.length - 1])},${y2(0)}"/>`;
  const keys = s.keys.map((k, i) => ({ k, i })).filter(({ k }) => k.frame >= from && k.frame <= to).map(({ k, i }) => `<line x1="${x(k.frame)}" x2="${x(k.frame)}" y1="${top1}" y2="${top2 + PH}" stroke="#f4c95d" stroke-dasharray="4 4" opacity="0.6"/><rect x="${x(k.frame) - 5}" y="${top1 - 14}" width="10" height="10" transform="rotate(45 ${x(k.frame)} ${top1 - 9})" fill="#f4c95d"/><text x="${x(k.frame) + 8}" y="${top1 - 4}" fill="#f4c95d" font-size="12">${i === 0 ? '' : k.ease}</text>`).join('');
  const mk = markers.filter(([, f]) => f >= from && f <= to).map(([n, f]) => `<text x="${x(f)}" y="${top2 + PH + 40}" fill="#38bdf8" font-size="12" text-anchor="middle">◆ ${n}</text>`).join('');
  const legend = Array.from({ length: ch }, (_, c) => `<tspan fill="${COLORS[c % 4]}">■ ${['x', 'y', 'z', 'w'][c] ?? c}  </tspan>`).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${top2 + PH + 60}" font-family="Inter, system-ui, sans-serif">
  <text x="${L}" y="30" fill="#eee" font-size="20" font-weight="700">${title}</text>
  <text x="${W - R}" y="30" fill="#aaa" font-size="13" text-anchor="end">${s.isExpr ? 'expression' : s.isTrack ? `${s.keys.length} keyframes` : 'static'}</text>
  ${tticks}
  <text x="${L}" y="${top1 - 30}" fill="#bbb" font-size="14" font-weight="600">VALUE GRAPH <tspan font-weight="400">${ch > 1 ? legend : ''}</tspan></text>
  ${grid(top1, (i) => tick(hi - ((hi - lo) * i) / 4, (hi - lo) / 4))}${lines}${keys}
  <text x="${L}" y="${top2 - 14}" fill="#bbb" font-size="14" font-weight="600">SPEED GRAPH <tspan font-weight="400" fill="#888">(units / second)</tspan></text>
  ${grid(top2, (i) => tick((sp * 1.1 * (4 - i)) / 4, (sp * 1.1) / 4))}${speedLine}${mk}
  </svg>`;
}
