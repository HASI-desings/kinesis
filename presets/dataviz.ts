/**
 * Animated data visualisation. Built on the dataviz rules:
 *   • one axis, recessive grid, thin marks, rounded data-ends anchored to the baseline
 *   • categorical colour in the style's fixed series order (validated for CVD + contrast)
 *   • text in text inks (never the series colour); direct labels instead of a legend where possible
 *   • numbers count up with tabular figures so they don't jitter
 */
import { key } from '../src/core/property.ts';
import { rect, ellipse, path, line } from '../src/core/shapes.ts';
import { gradient } from '../src/core/shapes.ts';
import { toEase } from '../src/core/easing.ts';
import { kit, display, body, label, fmtNum, prog, type BaseOptions, type PresetResult, type Kit } from './_kit.ts';

export interface Datum { label: string; value: number }

interface ChartBase extends BaseOptions {
  title?: string;
  subtitle?: string;
  /** value formatting */
  prefix?: string;
  suffix?: string;
  decimals?: number;
}

/** "nice" axis max + step (1, 2, 2.5, 5 × 10^n) */
export function niceScale(max: number, ticks = 4) {
  const raw = max / ticks;
  const mag = 10 ** Math.floor(Math.log10(raw || 1));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? raw;
  return { max: step * Math.ceil(max / step), step };
}

const counting = (k: Kit, o: ChartBase, to: number, t0: number, t1: number, ease = 'expoOut') =>
  ((ctx: any) => `${o.prefix ?? ''}${fmtNum(to * prog(ctx.time, t0, t1, ease as any), o.decimals ?? 0)}${o.suffix ?? ''}`) as any;

/** Chart frame: title block + plot rect (title-safe, responsive). */
function frame(k: Kit, o: ChartBase, fadeOut: any[]) {
  const padX = k.W * (k.portrait ? 0.08 : 0.09);
  const top = k.H * (k.portrait ? 0.2 : 0.14);
  const layers: Record<string, any> = {};
  if (o.title) {
    layers.title = k.c.text(o.title, display(k, (k.portrait ? 64 : 58) * k.u, { name: 'chartTitle', anchor: 'left', position: [padX, top], fit: [k.W - padX * 2, 90 * k.u], weight: k.weights.bold,
      tracking: 0, case: 'none', opacity: key([[0, 0], [k.s(0.5), 1, 'easeOutCubic'], ...fadeOut] as any), y: key([[0, top + 16 * k.u], [k.s(0.7), top, k.enter]]) }));
  }
  if (o.subtitle) {
    layers.subtitle = k.c.text(o.subtitle, body(k, 28 * k.u, { name: 'chartSubtitle', anchor: 'left', position: [padX, top + 58 * k.u], fit: [k.W - padX * 2, Math.max(40 * k.u, k.minText * 1.25)],
      opacity: key([[k.s(0.15), 0], [k.s(0.65), 1, 'easeOutCubic'], ...fadeOut] as any) }));
  }
  const plotTop = top + (o.subtitle ? 140 : o.title ? 100 : 0) * k.u;
  const plotBottom = k.H * (k.portrait ? 0.78 : 0.84);
  return { layers, x0: padX + 70 * k.u, x1: k.W - padX, y0: plotTop, y1: plotBottom };
}

function grid(k: Kit, f: { x0: number; x1: number; y0: number; y1: number }, max: number, step: number, o: ChartBase, fadeOut: any[]) {
  const layers: Record<string, any> = {};
  const n = Math.round(max / step);
  const items: any[] = [];
  for (let i = 0; i <= n; i++) {
    const y = f.y1 - ((f.y1 - f.y0) * i) / n;
    items.push(line([0, y - f.y1], [f.x1 - f.x0, y - f.y1], { stroke: i === 0 ? k.P.muted : k.P.line, strokeWidth: (i === 0 ? 2 : 1.25) * k.u }));
    layers[`tick${i}`] = k.c.text(`${o.prefix ?? ''}${fmtNum(step * i, step < 1 ? 1 : 0)}${o.suffix ?? ''}`, label(k, 20 * k.u, {
      name: `tick${i}`, anchor: 'right', position: [f.x0 - 16 * k.u, y], tracking: 0, case: 'none', tags: ['decorative'],
      opacity: key([[k.s(0.2), 0], [k.s(0.7), 1, 'easeOutCubic'], ...fadeOut] as any),
    }));
  }
  layers.grid = k.c.shape({ name: 'grid', position: [f.x0, f.y1], tags: ['decorative'], shapes: items,
    scale: key([[0, [0, 1]], [k.s(0.8), [1, 1], 'easeInOutCubic']]), opacity: key([[0, 1], ...fadeOut] as any) });
  return layers;
}

/** Vertical bars rise in sequence with counting value labels. `highlight` picks one bar in the accent. */
export function barChart(c: any, o: ChartBase & { data?: Datum[]; highlight?: number; max?: number } = {}): PresetResult {
  const k = kit(c, { style: 'corporate', ...o });
  const data = o.data ?? [{ label: 'Q1', value: 42 }, { label: 'Q2', value: 58 }, { label: 'Q3', value: 51 }, { label: 'Q4', value: 86 }];
  const hold = k.readTime(`${o.title ?? ''} ${data.map((d) => d.label).join(' ')}`, 2.6);
  const tIn = 0.6 + data.length * 0.12 + 1.0, tEnd = tIn + hold;
  const fadeOut = k.exit ? [[k.s(tEnd), 1, 'hold'], [k.s(tEnd + 0.5), 0, k.exitEase]] : [];
  const f = frame(k, { ...(o.data ? {} : { title: 'Revenue by quarter', subtitle: 'USD millions, FY2026 — sample data' }), ...o }, fadeOut);
  const { max, step } = niceScale(o.max ?? Math.max(...data.map((d) => d.value)));
  const layers: Record<string, any> = { ...f.layers, ...grid(k, f, max, step, o, fadeOut) };
  const slot = (f.x1 - f.x0) / data.length;
  const bw = Math.min(slot * 0.56, 160 * k.u);
  const ph = f.y1 - f.y0;
  const r = 6 * k.u;
  data.forEach((d, i) => {
    const h = (d.value / max) * ph;
    const cx = f.x0 + slot * (i + 0.5);
    const t0 = 0.5 + i * 0.12, t1 = t0 + 1.0;
    const hl = o.highlight == null || o.highlight === i;
    const fill = hl ? k.P.series[0] : k.P.muted;
    // bar grows from the baseline: a rect whose height and centre animate together; masked at the baseline
    layers[`bar${i}`] = c.shape({
      name: `bar ${d.label}`, position: [cx, f.y1], tags: ['decorative'],
      shapes: [rect({ size: key([[k.s(t0), [bw, r * 2]], [k.s(t1), [bw, h + r], 'expoOut']]), radius: r, fill, fillOpacity: hl ? 1 : 0.35,
        position: key([[k.s(t0), [0, 0]], [k.s(t1), [0, -(h - r) / 2], 'expoOut']]) })],
      masks: [{ path: `M${-bw} ${-ph * 1.5} H${bw} V0 H${-bw} Z` }],
      opacity: key([[0, 1], ...fadeOut] as any),
    });
    layers[`value${i}`] = c.text(counting(k, o, d.value, t0 / (o.speed ?? 1), t1 / (o.speed ?? 1)), {
      name: `value ${d.label}`, font: k.fonts.text, weight: 600, size: Math.max(30 * k.u, k.minText), color: k.P.text, features: ['tnum'],
      position: key([[k.s(t0), [cx, f.y1 - 28 * k.u]], [k.s(t1), [cx, f.y1 - h - 30 * k.u], 'expoOut']]),
      opacity: key([[k.s(t0), 0], [k.s(t0 + 0.3), hl ? 1 : 0.7], ...(k.exit ? [[k.s(tEnd), hl ? 1 : 0.7, 'hold'], [k.s(tEnd + 0.5), 0, k.exitEase]] : [])] as any),
    });
    layers[`label${i}`] = c.text(d.label, body(k, 24 * k.u, { name: `label ${d.label}`, position: [cx, f.y1 + 36 * k.u], fit: [slot * 0.95, Math.max(40 * k.u, k.minText * 1.25)],
      opacity: key([[k.s(t0), 0], [k.s(t0 + 0.4), 1, 'easeOutCubic'], ...fadeOut] as any) }));
  });
  return { duration: c.t(k.s(tEnd + (k.exit ? 0.5 : 0))), layers };
}

/** Lines draw themselves left→right; end dots carry direct labels (name + value). Area glow under the first series. */
export function lineChart(c: any, o: ChartBase & { labels?: string[]; series?: { name: string; values: number[] }[] } = {}): PresetResult {
  const k = kit(c, { style: 'tech', ...o });
  const series = o.series ?? [
    { name: 'Northwind', values: [12, 18, 17, 26, 31, 38, 47, 61] },
    { name: 'Industry', values: [10, 13, 15, 17, 19, 22, 24, 27] },
  ];
  const labels = o.labels ?? ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug'];
  const n = series[0].values.length;
  const hold = k.readTime(`${o.title ?? ''} ${series.map((s) => s.name).join(' ')}`, 2.6);
  const tDraw = 2.0, tIn = 0.5 + tDraw + 0.4, tEnd = tIn + hold;
  const fadeOut = k.exit ? [[k.s(tEnd), 1, 'hold'], [k.s(tEnd + 0.5), 0, k.exitEase]] : [];
  const f0 = frame(k, { ...(o.series ? {} : { title: 'Monthly active teams', subtitle: 'Thousands, 2026 — sample data' }), ...o }, fadeOut);
  const f = { ...f0, x1: f0.x1 - 190 * k.u }; // room for end labels
  const { max, step } = niceScale(Math.max(...series.flatMap((s) => s.values)));
  const layers: Record<string, any> = { ...f0.layers, ...grid(k, f, max, step, o, fadeOut) };
  const X = (i: number) => ((f.x1 - f.x0) * i) / (n - 1);
  const Y = (v: number) => -((f.y1 - f.y0) * v) / max;
  labels.forEach((lb, i) => {
    if (n > 8 && i % 2) return;
    layers[`x${i}`] = c.text(lb, label(k, 18 * k.u, { name: `x ${lb}`, position: [f.x0 + X(i), f.y1 + 34 * k.u], case: 'none', tracking: 0, tags: ['decorative'],
      opacity: key([[k.s(0.3), 0], [k.s(0.8), 1, 'easeOutCubic'], ...fadeOut] as any) }));
  });
  const ease = toEase('easeInOutCubic');
  series.forEach((s, si) => {
    const col = k.P.series[si % k.P.series.length];
    const d = s.values.map((v, i) => `${i ? 'L' : 'M'}${X(i).toFixed(1)} ${Y(v).toFixed(1)}`).join(' ');
    const t0 = 0.5 + si * 0.25, t1 = t0 + tDraw;
    const shapes: any[] = [];
    if (si === 0) {
      shapes.push(path(`${d} L${X(n - 1)} 0 L0 0 Z`, { fill: gradient.linear([[0, col], [1, 'rgba(0,0,0,0)']], [0, Y(max)], [0, 0]), stroke: null,
        fillOpacity: key([[k.s(t1 - 0.6), 0], [k.s(t1 + 0.4), 0.22, 'easeOutCubic']]) }));
    }
    shapes.push(path(d, { fill: null, stroke: col, strokeWidth: 5 * k.u, lineJoin: 'round', lineCap: 'round', trim: { end: key([[k.s(t0), 0], [k.s(t1), 1, 'easeInOutCubic']]) } }));
    layers[`line${si}`] = c.shape({ name: `line ${s.name}`, position: [f.x0, f.y1], shapes, tags: ['decorative'], opacity: key([[0, 1], ...fadeOut] as any) });
    // travelling head dot, then end label
    const head = (ctx: any) => {
      const p = ease(Math.min(1, Math.max(0, (ctx.time * (o.speed ?? 1) - t0) / tDraw)));
      const fi = p * (n - 1), i = Math.min(n - 2, Math.floor(fi)), fr = fi - i;
      const v = s.values[i] + (s.values[i + 1] - s.values[i]) * fr;
      return [f.x0 + X(i + fr), f.y1 + Y(v)];
    };
    layers[`dot${si}`] = c.shape({ name: `dot ${s.name}`, tags: ['decorative'], position: head as any,
      shapes: [ellipse({ size: [18 * k.u, 18 * k.u], fill: col, stroke: k.P.bg, strokeWidth: 4 * k.u })],
      opacity: key([[k.s(t0), 0], [k.s(t0 + 0.1), 1], ...fadeOut] as any) });
    const last = s.values[n - 1];
    const ly = f.y1 + Y(last);
    layers[`end${si}`] = c.text(s.name, body(k, 24 * k.u, { name: `end ${s.name}`, anchor: 'left', position: [f.x1 + 24 * k.u, ly - 16 * k.u], color: k.P.muted, fit: [(k.narrow ? 200 : 240) * k.u, Math.max(30 * k.u, k.minText * 1.25)],
      opacity: key([[k.s(t1 - 0.2), 0], [k.s(t1 + 0.3), 1, 'easeOutCubic'], ...fadeOut] as any) }));
    layers[`endValue${si}`] = c.text(counting(k, o, last, t0 / (o.speed ?? 1), t1 / (o.speed ?? 1), 'easeInOutCubic'), {
      name: `endValue ${s.name}`, font: k.fonts.text, weight: 700, size: Math.max(34 * k.u, k.minText), color: k.P.text, features: ['tnum'], anchor: 'left', position: [f.x1 + 24 * k.u, ly + 18 * k.u],
      opacity: key([[k.s(t1 - 0.2), 0], [k.s(t1 + 0.3), 1, 'easeOutCubic'], ...fadeOut] as any) });
  });
  return { duration: c.t(k.s(tEnd + (k.exit ? 0.5 : 0))), layers };
}

/** Donut segments sweep in one after another with a surface gap; the total counts up in the centre; labelled legend. */
export function donutChart(c: any, o: ChartBase & { data?: Datum[]; centerLabel?: string } = {}): PresetResult {
  const k = kit(c, { style: 'playful', ...o });
  const data = o.data ?? [{ label: 'Mobile', value: 48 }, { label: 'Desktop', value: 31 }, { label: 'Tablet', value: 13 }, { label: 'Other', value: 8 }];
  const total = data.reduce((a, d) => a + d.value, 0);
  const hold = k.readTime(`${o.title ?? ''} ${data.map((d) => d.label).join(' ')}`, 2.6);
  const tIn = 0.5 + data.length * 0.3 + 0.8, tEnd = tIn + hold;
  const fadeOut = k.exit ? [[k.s(tEnd), 1, 'hold'], [k.s(tEnd + 0.5), 0, k.exitEase]] : [];
  const f = frame(k, { ...(o.data ? {} : { title: 'Sessions by device', subtitle: 'Share of 1.2M sessions — sample data' }), ...o }, fadeOut);
  // layout by aspect: tall (9:16) stacks the legend under the ring; everything else sits side by side
  const stacked = k.W / k.H < 0.7;
  const fsz = Math.max(30 * k.u, k.minText), rowH = fsz * 1.9;
  const est = (t: string) => [...t].length * fsz * 0.56;
  const labW = Math.max(...data.map((d) => est(d.label))), pctW = fsz * 2.4;
  const legendW = 30 * k.u + labW + 28 * k.u + pctW;
  const R = stacked
    ? Math.min((k.W * 0.86) / 2, (f.y1 - f.y0 - 100 * k.u - data.length * rowH) / 2, 360 * k.u)
    : Math.min((f.y1 - f.y0) * 0.46, 300 * k.u, (f.x1 - f.x0 - legendW - 110 * k.u) / 2);
  const sw = R * 0.34;
  const ccx = stacked ? k.cx : f.x0 + R + 20 * k.u, ccy = stacked ? f.y0 + R + 30 * k.u : (f.y0 + f.y1) / 2;
  const layers: Record<string, any> = { ...f.layers };
  const gap = (3 * k.u) / (2 * Math.PI * R); // surface gap as a fraction of the circumference
  let acc = 0;
  const segs: any[] = [];
  data.forEach((d, i) => {
    const a0 = acc / total, a1 = (acc + d.value) / total;
    acc += d.value;
    const t0 = 0.5 + i * 0.3, t1 = t0 + 0.9;
    segs.push(ellipse({ size: [R * 2 - sw, R * 2 - sw], fill: null, stroke: k.P.series[i % k.P.series.length], strokeWidth: sw, lineCap: 'butt',
      trim: { start: a0 + gap, end: key([[k.s(t0), a0 + gap], [k.s(t1), a1 - gap, 'easeInOutCubic']]) } }));
    // legend row
    const lx = stacked ? k.W * 0.12 : Math.min(ccx + R + 110 * k.u, f.x1 - legendW);
    const ly = stacked ? ccy + R + 80 * k.u + i * rowH : ccy - ((data.length - 1) * rowH) / 2 + i * rowH;
    layers[`sw${i}`] = c.shape({ name: `swatch ${d.label}`, position: [lx, ly], tags: ['decorative'], shapes: [rect({ size: [22 * k.u, 22 * k.u], radius: 5 * k.u, fill: k.P.series[i % k.P.series.length] })],
      scale: key([[k.s(t0), 0], [k.s(t0 + 0.4), 1, 'backOut']]), opacity: key([[0, 1], ...fadeOut] as any) });
    layers[`lg${i}`] = c.text(d.label, body(k, fsz, { name: `legend ${d.label}`, anchor: 'left', position: [lx + 30 * k.u, ly], color: k.P.text,
      opacity: key([[k.s(t0), 0], [k.s(t0 + 0.4), 1, 'easeOutCubic'], ...fadeOut] as any) }));
    layers[`pc${i}`] = c.text(counting(k, { ...o, suffix: '%', prefix: '' }, (d.value / total) * 100, t0 / (o.speed ?? 1), t1 / (o.speed ?? 1)), {
      name: `pct ${d.label}`, font: k.fonts.text, weight: 600, size: fsz, color: k.P.muted, features: ['tnum'], anchor: 'right', position: [stacked ? k.W * 0.88 : lx + legendW, ly],
      opacity: key([[k.s(t0), 0], [k.s(t0 + 0.4), 1, 'easeOutCubic'], ...fadeOut] as any) });
  });
  layers.donut = c.shape({ name: 'donut', position: [ccx, ccy], rotation: key([[0, -110], [k.s(tIn), -90, 'expoOut']]), shapes: segs, tags: ['decorative'],
    opacity: key([[0, 1], ...fadeOut] as any) });
  layers.total = c.text(counting(k, o, total, 0.5 / (o.speed ?? 1), tIn / (o.speed ?? 1)), display(k, R * 0.42, { name: 'total', position: [ccx, ccy - R * 0.08], features: ['tnum'], tracking: 0, case: 'none',
    opacity: key([[k.s(0.4), 0], [k.s(0.8), 1], ...fadeOut] as any) }));
  // centre label only when the hole can hold it legibly (hole width ≈ 2R − 2sw); otherwise it joins the legend title
  const cl = k.cap(o.centerLabel ?? 'total');
  const clSize = Math.min(Math.max(R * 0.1, k.minText), ((2 * R - 2 * sw) * 0.8) / Math.max(1, [...cl].length * 0.78));
  if (clSize >= k.minText * 0.9) {
    layers.totalLabel = c.text(cl, label(k, clSize, { name: 'totalLabel', position: [ccx, ccy + R * 0.24], fit: [(2 * R - 2 * sw) * 0.85, clSize * 1.3], opacity: key([[k.s(0.6), 0], [k.s(1.0), 1], ...fadeOut] as any) }));
  }
  return { duration: c.t(k.s(tEnd + (k.exit ? 0.5 : 0))), layers };
}

/** Hero number: counts up with tabular figures, label beneath, optional delta chip. */
export function counter(c: any, o: ChartBase & { value?: number; label?: string; delta?: string; duration?: number } = {}): PresetResult {
  const k = kit(c, { style: 'minimal', ...o });
  const value = o.value ?? 1284500;
  const lbl = o.label ?? 'creators on the platform';
  const tCount = o.duration ?? 2.2;
  const hold = k.readTime(lbl, 2.0);
  const tEnd = 0.3 + tCount + hold;
  const fadeOut = k.exit ? [[k.s(tEnd), 1, 'hold'], [k.s(tEnd + 0.5), 0, k.exitEase]] : [];
  const size = (k.portrait ? 210 : 260) * k.u;
  const num = c.text(counting(k, o, value, 0.3 / (o.speed ?? 1), (0.3 + tCount) / (o.speed ?? 1), 'expoOut'), display(k, size, {
    name: 'number', position: [k.cx, k.cy - size * 0.18], features: ['tnum'], tracking: -size * 0.02, case: 'none', fit: [k.safeW, size * 1.3],
    opacity: key([[0, 0], [k.s(0.4), 1, 'easeOutCubic'], ...fadeOut] as any),
    scale: key([[0, 0.94], [k.s(0.3 + tCount), 1, 'expoOut']]),
  }));
  const l = c.text(lbl, body(k, 40 * k.u, { name: 'label', position: [k.cx, k.cy + size * 0.5], fit: [k.safeW, Math.max(60 * k.u, k.minText * 1.25)],
    opacity: key([[k.s(0.6), 0], [k.s(1.1), 1, 'easeOutCubic'], ...fadeOut] as any) }));
  const layers: Record<string, any> = { number: num, label: l };
  if (o.delta ?? true) {
    const dt = o.delta ?? '▲ 24% vs last year';
    const cw = dt.length * 15 * k.u + 48 * k.u;
    const cy = k.cy + size * 0.5 + 84 * k.u;
    layers.chip = c.shape({ name: 'chip', position: [k.cx, cy], tags: ['decorative'], shapes: [rect({ size: [cw, 52 * k.u], radius: 26 * k.u, fill: k.P.surface, stroke: k.P.line, strokeWidth: 1.5 * k.u })],
      scale: key([[k.s(0.3 + tCount - 0.4), 0.6], [k.s(0.3 + tCount + 0.1), 1, 'backOut']]), opacity: key([[k.s(0.3 + tCount - 0.4), 0], [k.s(0.3 + tCount - 0.2), 1], ...fadeOut] as any) });
    layers.delta = c.text(dt, label(k, 22 * k.u, { name: 'delta', position: [k.cx, cy], color: k.P.text, tracking: 22 * 0.06 * k.u, case: 'none',
      opacity: key([[k.s(0.3 + tCount - 0.3), 0], [k.s(0.3 + tCount), 1], ...fadeOut] as any) }));
  }
  return { duration: c.t(k.s(tEnd + (k.exit ? 0.5 : 0))), layers };
}
