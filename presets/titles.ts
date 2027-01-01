/**
 * Title cards — full-frame typographic openers and chapter cards.
 * `title` may contain '\n' for manual line breaks; every title is auto-fitted to title-safe.
 */
import { key } from '../src/core/property.ts';
import { rect } from '../src/core/shapes.ts';
import { fx } from '../src/core/effects.ts';
import { reveal, exit as exitAnim } from '../src/core/text.ts';
import { kit, display, body, label, type BaseOptions, type PresetResult, type Kit, legible } from './_kit.ts';

export interface TitleOptions extends BaseOptions {
  title?: string;
  subtitle?: string;
  /** small label above the title (e.g. 'Chapter 02') */
  kicker?: string;
  /** title font size at 1080 (auto-shrinks to fit) */
  size?: number;
}

const box = (x0: number, w: number, y0: number, h: number) => `M${x0} ${y0} H${x0 + w} V${y0 + h} H${x0} Z`;

/** One masked text layer per line, each line rising out of its own slot. */
function lineSlots(k: Kit, lines: string[], o: { size: number; y: number; start: number; each: number; dur: number; ease: any; opts: any; exitAt?: number; dir?: 1 | -1 }) {
  const lh = o.size * k.st.type.lineHeight * 1.04;
  const top = o.y - ((lines.length - 1) * lh) / 2;
  return lines.map((ln, i) => k.c.text(ln, display(k, o.size, {
    name: `line${i + 1}`, position: [k.cx, top + i * lh], fit: [k.safeW, o.size * 1.5],
    ...o.opts,
    animators: [
      reveal({ by: 'line', start: k.s(o.start + i * o.each), duration: k.s(o.dur), ease: o.ease, from: { y: (o.dir ?? 1) * o.size * 1.15 } }),
      ...(o.exitAt != null ? [exitAnim({ by: 'line', start: k.s(o.exitAt + i * o.each * 0.5), duration: k.s(0.5), ease: k.exitEase, to: { y: -(o.dir ?? 1) * o.size * 1.15 } })] : []),
    ],
    masks: [{ path: box(-k.W, k.W * 2, -o.size * 0.62, o.size * 1.28) }],
  })));
}

/** Wide tracking condenses into a crisp title through a soft blur; thin rules extend; slow push-in. */
export function titleCinematic(c: any, o: TitleOptions = {}): PresetResult {
  const k = kit(c, { style: 'luxury', ...o });
  const title = k.cap(o.title ?? 'The Long Light');
  const size = (o.size ?? 150) * k.u;
  const hold = k.readTime(`${title} ${o.subtitle ?? ''}`, 2.2);
  const tEnd = 1.8 + hold, tOut = 0.9;
  const fadeOut = k.exit ? [[k.s(tEnd), 1, 'hold'], [k.s(tEnd + tOut), 0, 'easeInOutSine']] : [];
  const group = c.null({ name: 'push', position: [k.cx, k.cy], scale: key([[0, 1], [k.s(tEnd + tOut), 1.06, 'linear']]) });
  const t = c.text(title, display(k, size, {
    name: 'title', parent: group, position: [0, o.subtitle ? -size * 0.2 : 0], fit: [k.safeW * (k.narrow ? 0.9 : 1), size * 1.4],
    tracking: key([[0, size * 0.9], [k.s(2.4), Math.max(size * 0.12, k.track(size)), 'easeOutQuart']]),
    opacity: key([[0, 0], [k.s(1.1), 1, 'easeInOutSine'], ...fadeOut] as any),
    effects: [fx.blur({ radius: key([[0, 30 * k.u], [k.s(1.6), 0, 'easeOutCubic']]) })],
  }));
  const ruleW = Math.min(k.safeW * 0.5, 520 * k.u);
  const rule = (yy: number, nm: string) => c.shape({
    name: nm, parent: group, position: [0, yy], tags: ['decorative'],
    shapes: [rect({ size: [ruleW, 1.5 * k.u], fill: k.P.accent })],
    scale: key([[k.s(0.6), [0, 1]], [k.s(2.0), [1, 1], 'easeInOutQuart']]),
    opacity: key([[0, 1], ...fadeOut] as any),
  });
  const layers: Record<string, any> = { push: group, title: t, ruleTop: rule(-size * 0.2 - size * 0.85, 'ruleTop') };
  if (o.subtitle) {
    layers.subtitle = c.text(o.subtitle, label(k, 26 * k.u, {
      name: 'subtitle', parent: group, position: [0, size * 0.62], tracking: 26 * 0.45 * k.u, fit: [k.safeW, Math.max(50 * k.u, k.minText * 1.25)],
      opacity: key([[k.s(1.4), 0], [k.s(2.4), 1, 'easeInOutSine'], ...fadeOut] as any),
    }));
  }
  layers.ruleBottom = rule(o.subtitle ? size * 1.05 : size * 0.85, 'ruleBottom');
  return { duration: c.t(k.s(tEnd + (k.exit ? tOut : 0))), layers };
}

/** Magazine chapter card: kicker label, serif headline rising line by line, hairlines, italic subtitle. */
export function titleEditorial(c: any, o: TitleOptions = {}): PresetResult {
  const k = kit(c, { style: 'editorial', ...o });
  const title = o.title ?? 'The architecture\nof quiet places';
  const lines = title.split('\n');
  const size = (o.size ?? (k.portrait ? 120 : 132)) * k.u;
  const hold = k.readTime(`${title} ${o.subtitle ?? ''} ${o.kicker ?? ''}`, 2.4);
  const tEnd = 1.4 + hold;
  const lh = size * k.st.type.lineHeight * 1.04;
  const blockH = lines.length * lh;
  const exitAt = k.exit ? tEnd : undefined;
  const fadeOut = k.exit ? [[k.s(tEnd), 1, 'hold'], [k.s(tEnd + 0.6), 0, k.exitEase]] : [];
  const ls = lineSlots(k, lines, { size, y: k.cy, start: 0.35, each: 0.12, dur: 1.1, ease: k.enter, opts: {}, exitAt });
  const layers: Record<string, any> = {};
  ls.forEach((l, i) => (layers[`line${i + 1}`] = l));
  const ruleW = Math.min(k.safeW, 1000 * k.u);
  const rule = (yy: number, nm: string, d: number) => c.shape({
    name: nm, position: [k.cx, yy], tags: ['decorative'], shapes: [rect({ size: [ruleW, 1.2 * k.u], fill: k.P.text })],
    scale: key([[k.s(d), [0, 1]], [k.s(d + 1.0), [1, 1], 'easeInOutQuart'], ...(k.exit ? [[k.s(tEnd + 0.1), [1, 1], 'hold'], [k.s(tEnd + 0.7), [0, 1], 'easeInOutQuart']] : [])] as any),
  });
  layers.ruleTop = rule(k.cy - blockH / 2 - 70 * k.u, 'ruleTop', 0);
  layers.ruleBottom = rule(k.cy + blockH / 2 + 50 * k.u, 'ruleBottom', 0.1);
  if (o.kicker ?? true) {
    layers.kicker = c.text(o.kicker ?? 'Chapter 02', label(k, 22 * k.u, {
      name: 'kicker', position: [k.cx, k.cy - blockH / 2 - 110 * k.u], color: legible(k, k.P.accent),
      opacity: key([[k.s(0.6), 0], [k.s(1.2), 1, 'easeOutCubic'], ...fadeOut] as any),
    }));
  }
  if (o.subtitle ?? true) {
    layers.subtitle = c.text(o.subtitle ?? 'Notes from a year of slow building', body(k, 34 * k.u, {
      name: 'subtitle', position: [k.cx, k.cy + blockH / 2 + 110 * k.u], font: k.fonts.display, italic: true, weight: 400, color: k.P.muted, fit: [k.safeW, Math.max(60 * k.u, k.minText * 1.25)],
      animators: [reveal({ by: 'word', start: k.s(0.9), each: k.s(0.05), duration: k.s(0.8), ease: k.enter, from: { opacity: 0, y: 10 * k.u } })],
      opacity: key([[0, 1], ...fadeOut] as any),
    }));
  }
  return { duration: c.t(k.s(tEnd + (k.exit ? 0.75 : 0))), layers };
}

/** Two lines enter from opposite sides through masks while an accent bar slices between them. */
export function titleSplit(c: any, o: TitleOptions = {}): PresetResult {
  const k = kit(c, { style: 'tech', ...o });
  const [l1, l2] = (o.title ?? 'Build faster\nShip calmer').split('\n').concat(['']);
  const size = (o.size ?? 140) * k.u;
  const hold = k.readTime(`${l1} ${l2} ${o.subtitle ?? ''}`, 2.0);
  const tEnd = 1.1 + hold;
  const gapY = size * 0.62;
  const barW = Math.min(k.safeW, 1100 * k.u);
  const bar = c.shape({
    name: 'bar', position: [k.cx, k.cy], tags: ['decorative'],
    shapes: [rect({ size: [barW, 6 * k.u], radius: 3 * k.u, fill: gradient2(k) })],
    scale: key([[0, [0, 1]], [k.s(0.6), [1, 1], 'expoOut'], ...(k.exit ? [[k.s(tEnd + 0.2), [1, 1], 'hold'], [k.s(tEnd + 0.6), [0, 1], 'expoIn']] : [])] as any),
  });
  const mk = (txt: string, yy: number, dir: 1 | -1, start: number, nm: string) => c.text(txt, display(k, size, {
    name: nm, position: [k.cx, yy], fit: [k.safeW, size * 1.3],
    animators: [
      reveal({ by: 'line', start: k.s(start), duration: k.s(0.8), ease: 'expoOut', from: { y: dir * size * 1.1 } }),
      ...(k.exit ? [exitAnim({ by: 'line', start: k.s(tEnd), duration: k.s(0.45), ease: 'expoIn', to: { y: dir * size * 1.1 } })] : []),
    ],
    // each line is clipped on the bar side, so it appears to emerge from the bar
    masks: [{ path: dir === 1 ? box(-k.W, k.W * 2, -size * 0.8, size * 0.8 + size * 0.5 - 3 * k.u) : box(-k.W, k.W * 2, -size * 0.5 + 3 * k.u, size * 1.3) }],
  }));
  const a = mk(l1, k.cy - gapY, 1, 0.25, 'line1');
  const b = mk(l2, k.cy + gapY, -1, 0.35, 'line2');
  const layers: Record<string, any> = { bar, line1: a, line2: b };
  if (o.subtitle) {
    layers.subtitle = c.text(o.subtitle, label(k, 24 * k.u, {
      name: 'subtitle', position: [k.cx, k.cy + gapY + size * 0.85], color: k.P.accent,
      opacity: key([[k.s(0.9), 0], [k.s(1.4), 1, 'easeOutCubic'], ...(k.exit ? [[k.s(tEnd), 1, 'hold'], [k.s(tEnd + 0.3), 0]] : [])] as any),
    }));
  }
  return { duration: c.t(k.s(tEnd + (k.exit ? 0.6 : 0))), layers };
}

function gradient2(k: Kit) {
  return { kind: 'gradient' as const, type: 'linear' as const, stops: [[0, k.P.accent], [1, k.P.accent2]] as [number, string][], from: [-500, 0], to: [500, 0] };
}

/** Stacked heavy words punch in one by one with overshoot; one word flashes in the accent colour. */
export function titleStack(c: any, o: TitleOptions & { highlight?: number } = {}): PresetResult {
  const k = kit(c, { style: 'streetwear', ...o });
  const words = k.cap(o.title ?? 'No rules\nNo days\nOff').split('\n');
  const size = (o.size ?? (k.portrait ? 230 : 210)) * k.u;
  const lh = size * Math.max(0.88, k.st.type.lineHeight);
  const top = k.cy - ((words.length - 1) * lh) / 2;
  const hl = o.highlight ?? words.length - 1;
  const each = 0.22;
  const tIn = each * words.length + 0.4;
  const hold = k.readTime(words.join(' '), 1.6);
  const tEnd = tIn + hold;
  // a small rotational jolt on each landing, via a parent null
  const shake = c.null({ name: 'shake', position: [k.cx, k.cy], rotation: key(words.flatMap((_, i) => [[k.s(0.1 + i * each + 0.12), 0], [k.s(0.1 + i * each + 0.16), i % 2 ? -1.2 : 1.2], [k.s(0.1 + i * each + 0.3), 0, 'easeOutCubic']]) as any) });
  // slow push during the hold so the frame never freezes
  shake.props.scale = key([[k.s(tIn), 1], [k.s(tEnd), 1.035, 'linear']]);
  const layers: Record<string, any> = { shake };
  words.forEach((w, i) => {
    const st = 0.1 + i * each;
    layers[`word${i + 1}`] = c.text(w, display(k, size, {
      name: `word${i + 1}`, parent: shake, position: [0, top + i * lh - k.cy], fit: [k.safeW, size * 1.2],
      color: i === hl ? k.P.accent : k.P.text,
      scale: key([[k.s(st), 1.6], [k.s(st + 0.35), 1, { stiffness: 380, damping: 22 }]]),
      opacity: key([[k.s(st), 0], [k.s(st + 0.06), 1, 'hold'],
        ...(k.exit ? [[k.s(tEnd + i * 0.06), 1, 'hold'], [k.s(tEnd + i * 0.06 + 0.01), 0, 'hold']] : [])] as any),
      effects: [fx.directionalBlur({ angle: 90, length: key([[k.s(st), 40 * k.u], [k.s(st + 0.25), 0, 'easeOutCubic']]) })],
    }));
  });
  return { duration: c.t(k.s(tEnd + (k.exit ? 0.3 : 0))), layers };
}

/** Giant outlined type echoed three times; the centre copy fills with a wipe. Graphic and loud. */
export function titleOutline(c: any, o: TitleOptions = {}): PresetResult {
  const k = kit(c, { style: 'brutalist', ...o });
  const title = k.cap(o.title ?? 'Form follows');
  const size = (o.size ?? 190) * k.u;
  const lh = size * 0.92;
  const hold = k.readTime(title, 1.8);
  const tEnd = 1.6 + hold;
  const layers: Record<string, any> = {};
  const out = k.exit ? [[k.s(tEnd), 1, 'hold'], [k.s(tEnd + 0.01), 0, 'hold']] : [];
  [-1, 0, 1].forEach((r, i) => {
    layers[`echo${i}`] = c.text(title, display(k, size, {
      name: r === 0 ? 'outline' : `echo${i}`, position: [k.cx, k.cy + r * lh], fit: [k.safeW, size * 1.2],
      color: 'rgba(0,0,0,0)', stroke: k.P.text, strokeWidth: 2.5 * k.u, tags: ['decorative'],
      y: key([[k.s(0.1 * i), k.cy + r * lh + (r === 0 ? 0 : -r * lh)], [k.s(0.1 * i + 0.8), k.cy + r * lh, 'expoOut']]),
      opacity: key([[k.s(0.1 * i), 0], [k.s(0.1 * i + 0.2), r === 0 ? 1 : 0.5], ...(k.exit ? [[k.s(tEnd), r === 0 ? 1 : 0.5, 'hold'], [k.s(tEnd + 0.01), 0, 'hold']] : [])] as any),
    }));
  });
  layers.fill = c.text(title, display(k, size, {
    name: 'title', position: [k.cx, k.cy], fit: [k.safeW, size * 1.2], color: k.P.accent,
    effects: [fx.linearWipe({ completion: key([[k.s(0.7), 1], [k.s(1.5), 0, 'easeInOutQuart']]), angle: 90, feather: 0 })],
    opacity: key([[0, 1], ...out] as any),
  }));
  if (o.subtitle) layers.subtitle = c.text(o.subtitle, label(k, 24 * k.u, { name: 'subtitle', position: [k.cx, k.cy + lh * 1.75], color: k.P.text, opacity: key([[k.s(1.4), 0], [k.s(1.41), 1, 'hold'], ...out] as any) }));
  return { duration: c.t(k.s(tEnd + 0.05)), layers };
}
