/**
 * Lower thirds — name + title supers. Placed in the title-safe lower-left (16:9) or above the
 * platform UI zone (9:16). Each takes `name`, `title`, optional `side: 'left' | 'right'`.
 */
import { mixColor, toHex } from '../src/core/color.ts';
import { key } from '../src/core/property.ts';
import { rect, ellipse } from '../src/core/shapes.ts';
import { fx } from '../src/core/effects.ts';
import { reveal } from '../src/core/text.ts';
import { kit, display, body, label, type BaseOptions, type PresetResult, type Kit, legible } from './_kit.ts';

export interface LowerThirdOptions extends BaseOptions {
  name?: string;
  title?: string;
  side?: 'left' | 'right';
  /** override the estimated panel width (px) */
  width?: number;
}

/** Where the block sits: [x of the leading edge, baseline y of the name] */
function placement(k: Kit, side: 'left' | 'right') {
  const marginX = k.W * (k.portrait ? 0.08 : 0.075);
  const y = k.portrait ? k.H * 0.7 : k.H * 0.8;
  return { x: side === 'left' ? marginX : k.W - marginX, y, dir: side === 'left' ? 1 : -1 };
}

/** rough text width estimate (px) — good enough to size panels; text also gets `fit` so it never overflows */
const est = (t: string, size: number, f = 0.56) => t.length * size * f;

/** Rect path with its left edge at x0 (layer space, anchor-relative) — for masks. */
const box = (x0: number, w: number, h: number) => `M${x0} ${-h / 2} H${x0 + w} V${h / 2} H${x0} Z`;

/** Accent bar grows, name slides out from behind it, title follows. Clean broadcast standard. */
export function lowerThirdBar(c: any, o: LowerThirdOptions = {}): PresetResult {
  const k = kit(c, { style: 'corporate', ...o });
  const side = o.side ?? 'left';
  const { x, y, dir } = placement(k, side);
  const name = o.name ?? 'Amara Okafor', title = o.title ?? 'Head of Product, Northwind';
  const ns = 58 * k.u, ts = Math.max(30 * k.u, k.minText);
  const w = o.width ?? Math.min(k.safeW * (k.portrait ? 1 : 0.8), Math.max(est(name, ns, 0.55), est(title, ts, 0.52)) + 40 * k.u);
  const barH = ns * 0.9 + ts * 1.5 + 20 * k.u;
  const hold = k.readTime(`${name} ${title}`, 2.2);
  const tIn = 0.9, tEnd = tIn + hold, tOut = 0.6;
  const anchor = side === 'left' ? 'left' : 'right';
  const tx = x + dir * 28 * k.u;
  const outO = k.exit ? [[k.s(tEnd), 1, 'hold'], [k.s(tEnd + tOut * 0.6), 0, k.exitEase]] : [];

  const bar = c.shape({
    name: 'bar', position: [x, y + (ns * 0.5 + ts * 0.9) / 2 + 2 * k.u], tags: ['decorative'],
    shapes: [rect({ size: [6 * k.u, barH], radius: 3 * k.u, fill: k.P.accent, position: [0, 0] })],
    scale: key([[0, [1, 0]], [k.s(0.45), [1, 1], 'expoOut'], ...(k.exit ? [[k.s(tEnd + 0.15), [1, 1], 'hold'], [k.s(tEnd + tOut), [1, 0], 'expoIn']] : [])] as any),
  });
  const slide = (start: number, dist: number) => reveal({ by: 'line', start: k.s(start), duration: k.s(0.7), ease: 'expoOut', from: { x: -dir * dist } });
  const nameL = c.text(name, display(k, ns, {
    name: 'name', anchor, align: side, position: [tx, y], color: k.P.text, fit: [w, ns * 1.4], tracking: k.track(ns),
    animators: [slide(0.25, w + 60 * k.u)],
    masks: [{ path: side === 'left' ? box(0, w + 80 * k.u, ns * 2) : box(-(w + 80 * k.u), w + 80 * k.u, ns * 2) }],
    opacity: key([[0, 1], ...outO] as any),
  }));
  const titleL = c.text(title, body(k, ts, {
    name: 'title', anchor, align: side, position: [tx, y + ns * 0.5 + ts * 0.9], color: k.P.muted, fit: [w, Math.max(ts * 1.4, k.minText * 1.25)],
    animators: [slide(0.4, w + 60 * k.u)],
    masks: [{ path: side === 'left' ? box(0, w + 80 * k.u, ts * 2) : box(-(w + 80 * k.u), w + 80 * k.u, ts * 2) }],
    opacity: key([[0, 1], ...outO] as any),
  }));
  return { duration: c.t(k.s(tEnd + (k.exit ? tOut : 0))), layers: { bar, name: nameL, title: titleL } };
}

/** Editorial: a hairline draws across, the name rises above it and the title drops below. */
export function lowerThirdLine(c: any, o: LowerThirdOptions = {}): PresetResult {
  const k = kit(c, { style: 'editorial', ...o });
  const side = o.side ?? 'left';
  const { x, y, dir } = placement(k, side);
  const name = o.name ?? 'Julien Moreau', title = o.title ?? 'Architect — Atelier Nord';
  const ns = 64 * k.u, ts = Math.max(22 * k.u, k.minText);
  const w = o.width ?? Math.min(k.safeW * (k.portrait ? 1 : 0.8), Math.max(est(name, ns, 0.5), est(title, ts, 0.75)) + 30 * k.u);
  const hold = k.readTime(`${name} ${title}`, 2.2);
  const tEnd = 1.0 + hold;
  const anchor = side === 'left' ? 'left' : 'right';
  const lineY = y + ns * 0.62;
  const outO = k.exit ? [[k.s(tEnd), 1, 'hold'], [k.s(tEnd + 0.5), 0, k.exitEase]] : [];
  const line = c.shape({
    name: 'rule', position: [x, lineY], tags: ['decorative'],
    shapes: [rect({ size: [w, 1.5 * k.u], position: [dir * w / 2, 0], fill: k.P.text })],
    scale: key([[0, [0, 1]], [k.s(0.8), [1, 1], 'easeInOutQuart']]),
    anchor: [0, 0],
    opacity: key([[0, 1], ...outO] as any),
  });
  const up = c.text(name, display(k, ns, {
    name: 'name', anchor, align: side, position: [x, y - 6 * k.u], fit: [w, ns * 1.4],
    animators: [reveal({ by: 'word', start: k.s(0.35), each: k.s(0.08), duration: k.s(0.9), ease: k.enter, from: { y: ns * 1.1 } })],
    masks: [{ path: side === 'left' ? box(-10 * k.u, w + 40 * k.u, ns * 1.5) : box(-(w + 30 * k.u), w + 40 * k.u, ns * 1.5) }],
    opacity: key([[0, 1], ...outO] as any),
  }));
  const down = c.text(title, label(k, ts, {
    name: 'title', anchor, align: side, position: [x, lineY + ts * 1.4], color: k.P.muted, fit: [w, ts * 1.6],
    animators: [reveal({ by: 'line', start: k.s(0.55), duration: k.s(0.8), ease: k.enter, from: { y: -ts * 1.6 } })],
    masks: [{ path: side === 'left' ? box(-10 * k.u, w + 40 * k.u, ts * 1.8) : box(-(w + 30 * k.u), w + 40 * k.u, ts * 1.8) }],
    opacity: key([[0, 1], ...outO] as any),
  }));
  return { duration: c.t(k.s(tEnd + (k.exit ? 0.5 : 0))), layers: { rule: line, name: up, title: down } };
}

/** Frosted glass card with an initials avatar; scales up from its corner with a soft shadow. */
export function lowerThirdGlass(c: any, o: LowerThirdOptions = {}): PresetResult {
  const k = kit(c, { style: 'minimal', inverted: true, ...o });
  const side = o.side ?? 'left';
  const { x, y, dir } = placement(k, side);
  const name = o.name ?? 'Sofia Lindqvist', title = o.title ?? 'Founder · Nordlys Studio';
  const ns = 40 * k.u, ts = Math.max(26 * k.u, k.minText), av = 84 * k.u, pad = 24 * k.u;
  const tw = o.width ?? Math.min(k.safeW * (k.portrait ? 0.82 : 0.7), Math.max(est(name, ns, 0.56), est(title, ts, 0.52)));
  const cw = pad + av + pad * 0.9 + tw + pad * 1.4, ch = av + pad * 2;
  const hold = k.readTime(`${name} ${title}`, 2.2);
  const tEnd = 0.9 + hold;
  const cxp = x + dir * cw / 2, cyp = y - ch / 2 + 20 * k.u;
  const initials = name.split(/\s+/).map((p) => p[0]).slice(0, 2).join('').toUpperCase();
  const pop = key([[0, 0.92], [k.s(0.6), 1, { stiffness: 210, damping: 20 }], ...(k.exit ? [[k.s(tEnd), 1, 'hold'], [k.s(tEnd + 0.4), 0.96, 'easeInCubic']] : [])] as any);
  const fade = key([[0, 0], [k.s(0.35), 1, 'easeOutCubic'], ...(k.exit ? [[k.s(tEnd), 1, 'hold'], [k.s(tEnd + 0.4), 0, 'easeInCubic']] : [])] as any);
  const card = c.null({ name: 'card', position: [cxp, cyp], scale: pop });
  const panel = c.shape({
    name: 'panel', parent: card, position: [0, 0], opacity: fade, tags: ['decorative'],
    shapes: [rect({ size: [cw, ch], radius: ch / 2, fill: k.P.surface, fillOpacity: 0.82, stroke: 'rgba(255,255,255,0.10)', strokeWidth: 1.5 * k.u })],
    effects: [fx.dropShadow({ color: '#000000', opacity: 0.45, distance: 18 * k.u, blur: 40 * k.u, angle: 90 })],
  });
  const avX = -cw / 2 + pad + av / 2;
  const avatar = c.shape({
    name: 'avatar', parent: card, position: [avX, 0], opacity: fade, tags: ['decorative'],
    shapes: [ellipse({ size: [av, av], fill: k.P.accent })],
    scale: key([[k.s(0.15), 0], [k.s(0.75), 1, { stiffness: 260, damping: 15 }]]),
  });
  const ini = c.text(initials, { parent: card, name: 'initials', tags: ['decorative'], font: k.fonts.display, weight: 700, size: av * 0.36, color: k.P.onAccent, position: [avX, 0], opacity: fade,
    scale: key([[k.s(0.2), 0], [k.s(0.8), 1, { stiffness: 260, damping: 15 }]]) });
  const tx = avX + av / 2 + pad * 0.9;
  const nameL = c.text(name, display(k, ns, {
    parent: card, name: 'name', anchor: 'left', position: [tx, -ns * 0.42], fit: [tw, ns * 1.3], weight: 600,
    animators: [reveal({ by: 'word', start: k.s(0.3), each: k.s(0.06), duration: k.s(0.6), ease: 'expoOut', from: { opacity: 0, x: -16 * k.u, blur: 6 } })],
    opacity: fade,
  }));
  const titleL = c.text(title, body(k, ts, {
    parent: card, name: 'title', anchor: 'left', position: [tx, ts * 0.78], color: legible(k, k.P.muted, toHex(mixColor(k.P.surface, '#ffffff', 0.18)), 4.8), // translucent card: assume a bright page behind it fit: [tw, Math.max(ts * 1.3, k.minText * 1.25)],
    animators: [reveal({ by: 'line', start: k.s(0.45), duration: k.s(0.6), ease: 'expoOut', from: { opacity: 0, x: -16 * k.u } })],
    opacity: fade,
  }));
  return { duration: c.t(k.s(tEnd + (k.exit ? 0.4 : 0))), layers: { card, panel, avatar, initials: ini, name: nameL, title: titleL } };
}

/** Stacked tags: an accent block wipes in with the name, a dark block with the title follows. Bold, newsy. */
export function lowerThirdTag(c: any, o: LowerThirdOptions = {}): PresetResult {
  const k = kit(c, { style: 'streetwear', ...o });
  const side = o.side ?? 'left';
  const { x, y, dir } = placement(k, side);
  const name = o.name ?? 'KAI NAKAMURA', title = o.title ?? 'Creative Director, DROP/23';
  const ns = 64 * k.u, ts = Math.max(28 * k.u, k.minText), px = 22 * k.u;
  const nw = (o.width ?? est(k.cap(name), ns, 0.47)) + px * 2, tw = est(title, ts, 0.56) + px * 2;
  const nh = ns * 1.25, th = ts * 1.8;
  const hold = k.readTime(`${name} ${title}`, 2.2);
  const tEnd = 0.8 + hold;
  const anchorPt = side === 'left' ? 'left' : 'right';
  const block = (nm: string, w: number, h: number, cy: number, fill: string, start: number) => c.shape({
    name: nm, position: [x, cy], anchor: [0, 0], tags: ['decorative'],
    shapes: [rect({ size: [w, h], position: [dir * w / 2, 0], fill })],
    scale: key([[k.s(start), [0, 1]], [k.s(start + 0.4), [1, 1], 'expoOut'],
      ...(k.exit ? [[k.s(tEnd + start * 0.5), [1, 1], 'hold'], [k.s(tEnd + start * 0.5 + 0.3), [0, 1], 'expoIn']] : [])] as any),
  });
  const nameY = y - nh / 2, titleY = y + th / 2 + 6 * k.u;
  const b1 = block('nameBlock', nw, nh, nameY, k.P.accent, 0);
  const b2 = block('titleBlock', tw, th, titleY, k.P.text, 0.15);
  const txt = (s: string, opts: any, start: number, cy: number) => c.text(s, {
    ...opts, anchor: anchorPt, align: side, position: [x + dir * px, cy],
    opacity: key([[k.s(start), 0], [k.s(start + 0.01), 1, 'hold'], ...(k.exit ? [[k.s(tEnd + start * 0.3), 1, 'hold'], [k.s(tEnd + start * 0.3 + 0.01), 0, 'hold']] : [])] as any),
    animators: [reveal({ by: 'char', start: k.s(start), each: k.s(0.02), duration: k.s(0.3), ease: 'expoOut', from: { x: -dir * 20 * k.u, opacity: 0 } })],
  });
  const nameL = txt(k.cap(name), display(k, ns, { name: 'name', color: k.P.onAccent, fit: [nw - px * 2, ns * 1.2] }), 0.2, nameY);
  const titleL = txt(title, body(k, ts, { name: 'title', color: k.P.bg, weight: 600, fit: [tw - px * 2, Math.max(ts * 1.3, k.minText * 1.25)] }), 0.35, titleY);
  return { duration: c.t(k.s(tEnd + (k.exit ? 0.6 : 0))), layers: { nameBlock: b1, titleBlock: b2, name: nameL, title: titleL } };
}
