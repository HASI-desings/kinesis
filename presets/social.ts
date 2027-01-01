/**
 * Social formats — designed 9:16 first (safe from platform UI: top 12%, bottom 20%, right 15%),
 * and they adapt to 1:1 / 4:5 / 16:9.
 */
import { key } from '../src/core/property.ts';
import { rect, ellipse, path, gradient } from '../src/core/shapes.ts';
import { fx } from '../src/core/effects.ts';
import { reveal } from '../src/core/text.ts';
import { kit, display, body, label, markPath, type BaseOptions, type PresetResult, type Kit } from './_kit.ts';
import { parseEmphasis } from './kinetic.ts';

/** The region that's never covered by platform UI. */
export function socialSafe(k: Kit) {
  if (!k.portrait) return { x0: k.W * 0.07, x1: k.W * 0.93, y0: k.H * 0.08, y1: k.H * 0.92 };
  return { x0: k.W * 0.07, x1: k.W * 0.85, y0: k.H * 0.12, y1: k.H * 0.8 };
}

/** Big stacked hook with an accent pill; words punch in on a beat; a story progress bar runs across the top. */
export function socialHook(c: any, o: BaseOptions & { text?: string; pill?: string; duration?: number } = {}): PresetResult {
  const k = kit(c, { style: 'streetwear', ...o });
  const sf = socialSafe(k);
  const { words, em } = parseEmphasis(o.text ?? 'Stop *scrolling*. This changes everything.');
  const total = o.duration ?? 4.5;
  const size = (k.portrait ? 150 : 120) * k.u;
  const lines: string[][] = [];
  // greedy wrap by estimated width
  const maxW = sf.x1 - sf.x0;
  for (const w of words) {
    const cur = lines[lines.length - 1];
    if (cur && (cur.join(' ').length + w.length + 1) * size * 0.5 < maxW) cur.push(w);
    else lines.push([w]);
  }
  const lh = size * 1.0;
  const top = (sf.y0 + sf.y1) / 2 - (lines.length * lh) / 2 + lh / 2;
  const layers: Record<string, any> = {};
  let wi = 0;
  lines.forEach((ln, li) => {
    const n = ln.length;
    const lineEm = ln.map((_, j) => em.includes(wi + j));
    const start = 0.35 + wi * 0.16;
    const txt = ln.join(' ');
    layers[`line${li}`] = c.text(k.cap(txt), display(k, size, {
      name: `line${li + 1}`, anchor: 'left', align: 'left', position: [sf.x0, top + li * lh], fit: [maxW, size * 1.2],
      animators: [
        reveal({ by: 'word', start: k.s(start), each: k.s(0.16), duration: k.s(0.3), ease: { stiffness: 420, damping: 22 }, from: { scale: 1.5, opacity: 0 } }),
        ...lineEm.flatMap((isEm, j) => isEm ? [{ by: 'word' as const, range: { start: j / n, end: (j + 1) / n }, props: { color: k.P.accent } }] : []),
      ],
    }));
    wi += n;
  });
  if (o.pill !== '') {
    const pt = o.pill ?? 'NEW DROP';
    const pw = pt.length * 22 * k.u + 56 * k.u;
    const py = top - lh * 0.5 - 70 * k.u;
    layers.pill = c.shape({ name: 'pill', position: [sf.x0 + pw / 2, py], rotation: key([[0, -12], [k.s(0.5), -4, { stiffness: 300, damping: 12 }]]),
      shapes: [rect({ size: [pw, 64 * k.u], radius: 32 * k.u, fill: k.P.accent2 })], tags: ['decorative'],
      scale: key([[0, 0], [k.s(0.45), 1, { stiffness: 320, damping: 14 }]]) });
    layers.pillText = c.text(pt, label(k, 26 * k.u, { name: 'pillText', parent: layers.pill, position: [0, 0], color: '#0d0d0d', weight: 700, tracking: 26 * 0.12 * k.u }));
  }
  // story progress bar
  const barW = k.W - 2 * k.W * 0.04;
  layers.progressTrack = c.shape({ name: 'progressTrack', position: [k.W * 0.04, k.H * 0.035], tags: ['decorative'], shapes: [rect({ size: [barW, 6 * k.u], radius: 3 * k.u, position: [barW / 2, 0], fill: 'rgba(255,255,255,0.25)' })] });
  layers.progress = c.shape({ name: 'progress', position: [k.W * 0.04, k.H * 0.035], tags: ['decorative'], shapes: [rect({ size: [barW, 6 * k.u], radius: 3 * k.u, position: [barW / 2, 0], fill: k.P.text })],
    scale: key([[0, [0, 1]], [k.s(total), [1, 1], 'linear']]) });
  return { duration: c.t(k.s(total)), layers };
}

/** Product card: hero image (or a stylised placeholder), price sticker that slaps on, name, and a CTA bar. */
export function socialProduct(c: any, o: BaseOptions & { image?: string; name?: string; price?: string; cta?: string; tagline?: string } = {}): PresetResult {
  const k = kit(c, { style: 'playful', ...o });
  const sf = socialSafe(k);
  const name = o.name ?? 'Cloud Runner 2';
  const hold = k.readTime(`${name} ${o.tagline ?? ''} ${o.cta ?? ''}`, 2.4);
  const tEnd = 1.6 + hold;
  const fadeOut = k.exit ? [[k.s(tEnd), 1, 'hold'], [k.s(tEnd + 0.5), 0, k.exitEase]] : [];
  const cx = (sf.x0 + sf.x1) / 2;
  const heroS = Math.min(sf.x1 - sf.x0, (sf.y1 - sf.y0) * 0.5);
  const heroY = sf.y0 + heroS * 0.55;
  const layers: Record<string, any> = {};
  layers.backdrop = c.shape({ name: 'backdrop', position: [cx, heroY], tags: ['decorative'],
    shapes: [ellipse({ size: [heroS * 1.05, heroS * 1.05], fill: gradient.radial([[0, k.P.accent2], [1, k.P.accent]], [0, -heroS * 0.2], heroS * 0.6) })],
    scale: key([[0, 0], [k.s(0.7), 1, { stiffness: 180, damping: 15 }]]), opacity: key([[0, 1], ...fadeOut] as any) });
  const float = () => key([[0, heroY], [k.s(1.6), heroY - 14 * k.u, 'easeInOutSine'], [k.s(3.2), heroY, 'easeInOutSine']]).loopOut('cycle');
  if (o.image) {
    layers.hero = c.image(o.image, { name: 'hero', position: [cx, heroY], width: heroS * 0.95, height: heroS * 0.95, fit: 'contain',
      scale: key([[k.s(0.2), 0.6], [k.s(0.9), 1, { stiffness: 200, damping: 14 }]]), rotation: key([[k.s(0.2), -14], [k.s(1.0), -6, 'expoOut']]),
      effects: [fx.dropShadow({ opacity: 0.35, distance: 30 * k.u, blur: 40 * k.u, angle: 90 })], opacity: key([[k.s(0.2), 0], [k.s(0.4), 1], ...fadeOut] as any), y: float() });
  } else {
    // stylised product placeholder: a pill-shaped "object" with a highlight
    layers.hero = c.shape({ name: 'hero', position: [cx, heroY], tags: ['decorative'], y: float(),
      shapes: [rect({ size: [heroS * 0.62, heroS * 0.36], radius: heroS * 0.18, fill: gradient.linear([k.P.surface, '#ffffff'], [0, -heroS * 0.2], [0, heroS * 0.2]) }),
        rect({ size: [heroS * 0.4, heroS * 0.05], radius: heroS * 0.025, position: [0, -heroS * 0.08], fill: 'rgba(255,255,255,0.9)' })],
      scale: key([[k.s(0.2), 0.6], [k.s(0.9), 1, { stiffness: 200, damping: 14 }]]), rotation: key([[k.s(0.2), -24], [k.s(1.0), -12, 'expoOut']]),
      effects: [fx.dropShadow({ opacity: 0.3, distance: 30 * k.u, blur: 40 * k.u, angle: 90 })], opacity: key([[k.s(0.2), 0], [k.s(0.4), 1], ...fadeOut] as any) });
  }
  const sticker = o.price ?? '$129';
  const sr = heroS * 0.17;
  layers.sticker = c.shape({ name: 'sticker', position: [cx + heroS * 0.36, heroY - heroS * 0.34], tags: ['decorative'],
    shapes: [path(markPath('spark'), { fill: k.P.text, scale: (sr * 2.2) / 200 }), ellipse({ size: [sr * 1.5, sr * 1.5], fill: k.P.text })],
    scale: key([[k.s(0.9), 2.4], [k.s(1.15), 1, 'easeInCubic'], [k.s(1.4), 1.06, 'easeOutQuad'], [k.s(1.6), 1, 'easeInOutSine']]),
    rotation: key([[k.s(0.9), -30], [k.s(1.15), 10, 'easeInCubic']]),
    opacity: key([[k.s(0.9), 0], [k.s(0.95), 1], ...fadeOut] as any) });
  layers.price = c.text(sticker, display(k, sr * 0.62, { name: 'price', parent: layers.sticker, position: [0, 0], color: k.P.bg, rotation: 0, case: 'none', tracking: 0, fit: [sr * 1.4, sr] }));
  const ny = heroY + heroS * 0.62;
  layers.name = c.text(name, display(k, (k.portrait ? 96 : 84) * k.u, { name: 'productName', position: [cx, ny], fit: [sf.x1 - sf.x0, 120 * k.u],
    animators: [reveal({ by: 'char', start: k.s(0.6), each: k.s(0.03), duration: k.s(0.6), ease: { stiffness: 300, damping: 16 }, from: { y: 50 * k.u, opacity: 0 } })], opacity: key([[0, 1], ...fadeOut] as any) }));
  if (o.tagline ?? true) layers.tagline = c.text(o.tagline ?? 'Feels like nothing. Goes forever.', body(k, 36 * k.u, { name: 'tagline', position: [cx, ny + 80 * k.u], fit: [sf.x1 - sf.x0, Math.max(60 * k.u, k.minText * 1.25)],
    opacity: key([[k.s(0.9), 0], [k.s(1.3), 1, 'easeOutCubic'], ...fadeOut] as any) }));
  const cta = o.cta ?? 'Shop now →';
  const bw = Math.min(sf.x1 - sf.x0, cta.length * 26 * k.u + 120 * k.u), by = ny + 200 * k.u;
  layers.cta = c.shape({ name: 'ctaButton', position: [cx, by], tags: ['decorative'], shapes: [rect({ size: [bw, 96 * k.u], radius: 48 * k.u, fill: k.P.accent })],
    scale: key([[k.s(1.2), [0.2, 0.9]], [k.s(1.6), [1, 1], { stiffness: 260, damping: 18 }], [k.s(2.6), [1, 1], 'hold'], [k.s(2.75), [1.05, 1.05], 'easeOutQuad'], [k.s(2.9), [1, 1], 'easeInOutSine']]),
    opacity: key([[k.s(1.2), 0], [k.s(1.25), 1], ...fadeOut] as any) });
  layers.ctaText = c.text(cta, body(k, 38 * k.u, { name: 'ctaText', position: [cx, by], color: k.P.onAccent, weight: 700, opacity: key([[k.s(1.35), 0], [k.s(1.55), 1], ...fadeOut] as any) }));
  return { duration: c.t(k.s(tEnd + (k.exit ? 0.5 : 0))), layers };
}

/** Auto captions: 2–4 word chunks, the spoken word highlighted in an accent box. Feed text + words/second. */
export function socialCaptions(c: any, o: BaseOptions & { text?: string; wps?: number; chunk?: number; y?: number } = {}): PresetResult {
  const k = kit(c, { style: 'streetwear', ...o });
  const sf = socialSafe(k);
  const { words, em } = parseEmphasis(o.text ?? 'So I tried shipping a feature every day for a *month* and here is what *happened*');
  const wps = (o.wps ?? 2.8) * (o.speed ?? 1);
  const chunk = o.chunk ?? 3;
  const size = (k.portrait ? 92 : 72) * k.u;
  const y = o.y ?? (k.portrait ? k.H * 0.66 : k.H * 0.8);
  const layers: Record<string, any> = {};
  for (let ci = 0; ci * chunk < words.length; ci++) {
    const ws = words.slice(ci * chunk, ci * chunk + chunk);
    const t0 = (ci * chunk) / wps, t1 = Math.min(words.length, ci * chunk + chunk) / wps;
    const n = ws.length;
    const txt = ws.join(' ');
    // highlight: each word's range is selected during its own time slot
    const hl = ws.map((_, j) => ({
      by: 'word' as const,
      range: { start: j / n, end: (j + 1) / n, amount: key([[`${t0 + j / wps}s`, 0], [`${t0 + j / wps + 0.001}s`, 1, 'hold'], [`${t0 + (j + 1) / wps}s`, 0, 'hold']]) as any },
      props: { color: k.P.accent, scale: 1.08 },
    }));
    const emph = ws.map((_, j) => em.includes(ci * chunk + j)).flatMap((isEm, j) => isEm ? [{ by: 'word' as const, range: { start: j / n, end: (j + 1) / n }, props: { color: k.P.accent2 } }] : []);
    layers[`cap${ci}`] = c.text(k.cap(txt), display(k, size, {
      name: `caption${ci + 1}`, tags: ['caption'], position: [(sf.x0 + sf.x1) / 2, y], box: sf.x1 - sf.x0, align: 'center', fit: [sf.x1 - sf.x0, size * 2.4], stroke: '#000000', strokeWidth: size * 0.08,
      in: `${t0}s`, out: `${t1}s`,
      scale: key([[`${t0}s`, 0.86], [`${t0 + 0.12}s`, 1, { stiffness: 500, damping: 24 }]]),
      animators: [...emph, ...hl],
      shadow: { color: 'rgba(0,0,0,0.55)', blur: 18 * k.u, offset: [0, 6 * k.u] },
    }));
  }
  return { duration: c.t(`${words.length / wps + 0.4}s`), layers };
}

/** End card: logo mark, handle, a pulsing follow button and a bouncing arrow. */
export function socialCTA(c: any, o: BaseOptions & { handle?: string; button?: string; mark?: string; line?: string } = {}): PresetResult {
  const k = kit(c, { style: 'neon', ...o });
  const sf = socialSafe(k);
  const cx = (sf.x0 + sf.x1) / 2, cy = (sf.y0 + sf.y1) / 2;
  const handle = o.handle ?? '@afterglow.live';
  const hold = k.readTime(`${o.line ?? ''} ${handle}`, 2.4);
  const tEnd = 1.2 + hold;
  const fadeOut = k.exit ? [[k.s(tEnd), 1, 'hold'], [k.s(tEnd + 0.4), 0, k.exitEase]] : [];
  const ms = 220 * k.u;
  const layers: Record<string, any> = {};
  layers.mark = c.shape({ name: 'mark', position: [cx, cy - 260 * k.u], shapes: [path(markPath(o.mark ?? 'hex'), { fill: null, stroke: k.P.accent, strokeWidth: 8, lineJoin: 'round', trim: { end: key([[0, 0], [k.s(0.8), 1, 'easeInOutCubic']]) } })],
    scale: ms / 200, effects: [fx.glow({ radius: 30, intensity: 1, threshold: 0.2 })], opacity: key([[0, 1], ...fadeOut] as any) });
  layers.line = c.text(o.line ?? 'More every week', display(k, 84 * k.u, { name: 'line', position: [cx, cy - 20 * k.u], fit: [sf.x1 - sf.x0, 120 * k.u],
    animators: [reveal({ by: 'word', start: k.s(0.4), each: k.s(0.08), duration: k.s(0.6), ease: 'expoOut', from: { y: 40 * k.u, opacity: 0, blur: 8 } })], opacity: key([[0, 1], ...fadeOut] as any) }));
  layers.handle = c.text(handle, label(k, 34 * k.u, { name: 'handle', position: [cx, cy + 70 * k.u], color: k.P.text, opacity: key([[k.s(0.7), 0], [k.s(1.1), 1, 'easeOutCubic'], ...fadeOut] as any) }));
  const bt = o.button ?? 'Follow';
  const bw = bt.length * 28 * k.u + 140 * k.u, by = cy + 200 * k.u;
  layers.button = c.shape({ name: 'button', position: [cx, by], tags: ['decorative'], shapes: [rect({ size: [bw, 110 * k.u], radius: 55 * k.u, fill: k.P.accent })],
    scale: key([[k.s(0.9), 0], [k.s(1.3), 1, { stiffness: 260, damping: 15 }], [k.s(2.2), 1, 'hold'], [k.s(2.4), 1.07, 'easeOutQuad'], [k.s(2.7), 1, 'easeInOutSine']]).loopOut('cycle'),
    effects: [fx.glow({ radius: 40, intensity: 0.8, threshold: 0.1 })], opacity: key([[0, 1], ...fadeOut] as any) });
  layers.buttonText = c.text(bt, body(k, 44 * k.u, { name: 'buttonText', parent: layers.button, position: [0, 0], color: k.P.onAccent, weight: 700, font: k.fonts.display }));
  layers.arrow = c.shape({ name: 'arrow', position: [cx, by + 140 * k.u], tags: ['decorative'],
    shapes: [path(`M${-22 * k.u} ${-12 * k.u} L0 ${10 * k.u} L${22 * k.u} ${-12 * k.u}`, { fill: null, stroke: k.P.muted, strokeWidth: 5 * k.u, lineCap: 'round', lineJoin: 'round' })],
    y: key([[0, by + 140 * k.u], [k.s(0.5), by + 156 * k.u, 'easeInOutSine'], [k.s(1.0), by + 140 * k.u, 'easeInOutSine']]).loopOut('cycle'),
    opacity: key([[k.s(1.3), 0], [k.s(1.6), 1], ...fadeOut] as any) });
  return { duration: c.t(k.s(tEnd + (k.exit ? 0.4 : 0))), layers };
}
