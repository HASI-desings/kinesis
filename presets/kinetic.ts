/**
 * Kinetic typography. Mark emphasis in `text` with *asterisks*: emphasised words get the accent
 * colour (and, where the style allows, italics or extra scale).
 */
import { key } from '../src/core/property.ts';
import { rect } from '../src/core/shapes.ts';
import { fx } from '../src/core/effects.ts';
import { reveal, exit as exitAnim, decode, type TextAnimator } from '../src/core/text.ts';
import { kit, display, body, label, type BaseOptions, type PresetResult } from './_kit.ts';

export interface KineticOptions extends BaseOptions {
  /** the copy; wrap words in *asterisks* to emphasise them */
  text?: string;
  /** font size at 1080 (auto-fits) */
  size?: number;
}

/** Parse "*word*" emphasis → plain text + indices of emphasised words. */
export function parseEmphasis(t: string) {
  const words = t.split(/\s+/).filter(Boolean);
  const em: number[] = [];
  const plain = words.map((w, i) => {
    if (/^\*.*\*[.,!?;:]*$/.test(w) || /^\*.*\*$/.test(w)) { em.push(i); return w.replace(/\*/g, ''); }
    return w;
  });
  return { plain: plain.join(' '), words: plain, em };
}

/** One animator per emphasised word (word-index range selector). */
function emphasis(words: string[], em: number[], props: TextAnimator['props']): TextAnimator[] {
  const n = words.length;
  return em.map((i) => ({ by: 'word' as const, range: { start: i / n, end: (i + 1) / n, shape: 'square' as const }, props }));
}

/** Word-by-word: one word at a time, centred and huge; emphasised words in accent. Lyric-video energy. */
export function kineticWords(c: any, o: KineticOptions = {}): PresetResult {
  const k = kit(c, { style: 'streetwear', ...o });
  const { words, em } = parseEmphasis(o.text ?? 'Made for the ones who *never* sit still');
  const size = (o.size ?? (k.portrait ? 320 : 280)) * k.u;
  let t = 0.1;
  const layers: Record<string, any> = {};
  words.forEach((w, i) => {
    const dur = Math.max(0.32, 0.18 + w.length * 0.045) * (em.includes(i) ? 1.5 : 1);
    const isLast = i === words.length - 1;
    const tOut = isLast ? t + dur + 0.8 : t + dur;
    const isEm = em.includes(i);
    layers[`w${i}`] = c.text(k.cap(w), display(k, isEm ? size * 1.15 : size, {
      name: `word${i + 1}`, fit: [k.safeW, size * 1.5], color: isEm ? k.P.accent : k.P.text,
      scale: key([[k.s(t), isEm ? 0.6 : 1.25], [k.s(t + 0.22), 1, isEm ? { stiffness: 420, damping: 18 } : 'expoOut'], [k.s(tOut), isEm ? 1.04 : 0.98, 'linear']]),
      opacity: key([[k.s(t), 0], [k.s(t + 0.04), 1, 'hold'], [k.s(tOut), 1, 'hold'], [k.s(tOut + 0.01), (isLast && !k.exit) ? 1 : 0, 'hold']]),
      effects: isEm ? [fx.glow({ radius: 30, intensity: 0.6, threshold: 0.4 })] : [],
    }));
    t += dur;
  });
  const total = t + 0.8 + 0.05;
  return { duration: c.t(k.s(total)), layers };
}

/** A quote: words drift up into place, emphasised words glow in accent italic, attribution follows. */
export function kineticQuote(c: any, o: KineticOptions & { author?: string; role?: string } = {}): PresetResult {
  const k = kit(c, { style: 'editorial', ...o });
  const { plain, words, em } = parseEmphasis(o.text ?? 'Simplicity is not the absence of clutter. It is the *presence* of *intention*.');
  const size = (o.size ?? (k.portrait ? 92 : 96)) * k.u;
  const boxW = Math.min(k.safeW, (k.portrait ? 900 : 1400) * k.u);
  const lines = Math.ceil((plain.length * size * 0.5) / boxW);
  const blockH = lines * size * 1.2;
  const each = Math.min(0.09, 1.6 / words.length);
  const tIn = 0.3 + each * words.length + 0.8;
  const hold = k.readTime(plain, 2.5);
  const tEnd = tIn + hold;
  const fade = k.exit ? [[k.s(tEnd), 1, 'hold'], [k.s(tEnd + 0.7), 0, k.exitEase]] : [];
  const marks = c.text('“', display(k, size * 3.2, {
    name: 'quoteMark', position: [k.cx, k.cy - blockH / 2 - size * 0.9], color: k.P.accent, tags: ['decorative'],
    opacity: key([[0, 0], [k.s(0.6), 0.9, 'easeOutCubic'], ...fade] as any),
    y: key([[0, k.cy - blockH / 2 - size * 0.6], [k.s(0.9), k.cy - blockH / 2 - size * 0.9, k.enter]]),
  }));
  const q = c.text(plain, display(k, size, {
    name: 'quote', position: [k.cx, k.cy], box: boxW, align: 'center', lineHeight: 1.18, fit: [boxW, k.safeH * 0.62], weight: 500,
    animators: [
      reveal({ by: 'word', start: k.s(0.3), each: k.s(each), duration: k.s(0.9), ease: k.enter, from: { opacity: 0, y: 24 * k.u, blur: 8 } }),
      ...emphasis(words, em, { color: k.P.accent }),
    ],
    opacity: key([[0, 1], ...fade] as any),
  }));
  const layers: Record<string, any> = { quoteMark: marks, quote: q };
  if (o.author ?? true) {
    const ay = k.cy + blockH / 2 + 90 * k.u;
    layers.rule = c.shape({ name: 'rule', position: [k.cx, ay - 40 * k.u], tags: ['decorative'], shapes: [rect({ size: [60 * k.u, 2 * k.u], fill: k.P.accent })],
      scale: key([[k.s(tIn - 0.6), [0, 1]], [k.s(tIn), [1, 1], 'easeOutCubic']]), opacity: key([[0, 1], ...fade] as any) });
    layers.author = c.text(o.author ?? 'Ines Varga', label(k, 24 * k.u, {
      name: 'author', position: [k.cx, ay], color: k.P.text,
      opacity: key([[k.s(tIn - 0.5), 0], [k.s(tIn), 1, 'easeOutCubic'], ...fade] as any),
    }));
    if (o.role) layers.role = c.text(o.role, body(k, 24 * k.u, { name: 'role', position: [k.cx, ay + 38 * k.u], opacity: key([[k.s(tIn - 0.4), 0], [k.s(tIn + 0.1), 1], ...fade] as any) }));
  }
  return { duration: c.t(k.s(tEnd + (k.exit ? 0.7 : 0))), layers };
}

/** Letters drop in on springs with a tilt, then keep a gentle bob. Friendly, bouncy, kids-and-brands. */
export function kineticBounce(c: any, o: KineticOptions = {}): PresetResult {
  const k = kit(c, { style: 'playful', ...o });
  const { plain, words, em } = parseEmphasis(o.text ?? 'Hello *sunshine*!');
  const size = (o.size ?? 200) * k.u;
  const n = plain.replace(/\s/g, '').length;
  const each = Math.min(0.06, 0.9 / n);
  const tIn = each * n + 0.9;
  const hold = k.readTime(plain, 2.0);
  const tEnd = tIn + hold;
  const t = c.text(plain, display(k, size, {
    name: 'text', position: [k.cx, k.cy], fit: [k.safeW, k.safeH * 0.6], box: k.safeW, align: 'center',
    animators: [
      reveal({ by: 'char', start: k.s(0.1), each: k.s(each), duration: k.s(0.9), ease: { stiffness: 300, damping: 13 }, from: { y: -size * 1.4, rotation: -18, scale: 0.7 } }),
      // a soft travelling bob (range selector offset loops through the word)
      { by: 'char', range: { start: 0, end: 0.35, shape: 'smooth', offset: key([[k.s(tIn - 0.3), -0.4], [k.s(tIn + 1.3), 1.05, 'linear']]).loopOut('cycle') }, props: { y: -size * 0.09, scale: 1.04 } },
      ...emphasis(words, em, { color: k.P.accent }),
      ...(k.exit ? [exitAnim({ by: 'char', start: k.s(tEnd), each: k.s(each * 0.6), duration: k.s(0.45), order: 'random', ease: 'easeInBack', to: { y: size * 1.6, rotation: 25, opacity: 0 } })] : []),
    ],
  }));
  return { duration: c.t(k.s(tEnd + (k.exit ? 0.45 + each * n * 0.6 : 0))), layers: { text: t } };
}

/** Continuous sine wave through the letters, with a colour band travelling alongside. Loops seamlessly. */
export function kineticWave(c: any, o: KineticOptions & { loops?: number } = {}): PresetResult {
  const k = kit(c, { style: 'neon', ...o });
  const text = k.cap(parseEmphasis(o.text ?? 'Feel the frequency').plain);
  const size = (o.size ?? 150) * k.u;
  const period = 1.8;
  const loops = o.loops ?? 3;
  const total = 0.8 + period * loops;
  const wave = (shift: number, props: any): TextAnimator => ({ by: 'char', range: { start: 0, end: 0.45, shape: 'smooth', offset: key([[0, -0.45 + shift], [k.s(period), 1 + shift, 'linear']]).loopOut('cycle') }, props });
  const t = c.text(text, display(k, size, {
    name: 'text', position: [k.cx, k.cy], fit: [k.safeW, size * 1.5],
    animators: [
      reveal({ by: 'char', start: 0, each: k.s(0.03), duration: k.s(0.6), order: 'center', ease: 'expoOut', from: { opacity: 0, scale: 0.4, blur: 10 } }),
      wave(0, { y: -size * 0.32, scale: 1.12, color: k.P.accent }),
      wave(0.18, { color: k.P.accent2 }),
    ],
    effects: [fx.glow({ radius: 24, intensity: 0.7, threshold: 0.45 })],
    opacity: key([[0, 1], ...(k.exit ? [[k.s(total - 0.4), 1, 'hold'], [k.s(total), 0, 'easeInCubic']] : [])] as any),
  }));
  return { duration: c.t(k.s(total)), layers: { text: t } };
}

/** Terminal-style decode: lines resolve from random glyphs, a block cursor blinks, scanlines hum. */
export function kineticDecode(c: any, o: KineticOptions = {}): PresetResult {
  const k = kit(c, { style: 'tech', ...o });
  const lines = (o.text ?? '> initialising kinesis\n> rendering 1080p60\n> *ready*').split('\n');
  const size = (o.size ?? 64) * k.u;
  const lh = size * 1.6;
  const x0 = k.portrait ? k.W * 0.08 : k.W * 0.16;
  const top = k.cy - ((lines.length - 1) * lh) / 2;
  // schedule first, so exits can be placed relative to the end of the whole block
  const starts: number[] = [];
  let t = 0.2;
  for (const ln of lines) { starts.push(t); t += 0.25 + parseEmphasis(ln).plain.length * 0.035 + 0.15; }
  const hold = 1.2 + lines.length * 0.3;
  const tExit = t + hold;
  const layers: Record<string, any> = {};
  lines.forEach((ln, i) => {
    const { plain, em } = parseEmphasis(ln);
    const off = tExit + (lines.length - 1 - i) * 0.07;
    layers[`line${i + 1}`] = c.text(plain, {
      name: `line${i + 1}`, font: k.fonts.mono, weight: 500, size, color: em.length ? k.P.accent : k.P.text,
      anchor: 'left', position: [x0, top + i * lh], fit: [k.W - x0 * 2, size * 1.4],
      animators: [decode({ start: k.s(starts[i]), each: k.s(0.03), duration: k.s(0.28) })],
      effects: em.length ? [fx.glow({ radius: 20, intensity: 0.8, threshold: 0.3 })] : [],
      opacity: key([[0, 1], ...(k.exit ? [[k.s(off), 1, 'hold'], [k.s(off + 0.01), 0, 'hold']] : [])] as any),
    });
  });
  const last = lines.length - 1;
  const lastLen = parseEmphasis(lines[last]).plain.length;
  layers.cursor = c.shape({
    name: 'cursor', tags: ['decorative'], position: [x0 + lastLen * size * 0.6 + size * 0.35, top + last * lh],
    shapes: [rect({ size: [size * 0.55, size * 1.05], fill: k.P.accent })],
    opacity: ((ctx: any) => (ctx.time < (t - 0.1) / (o.speed ?? 1) || (k.exit && ctx.time >= (tExit + 0.05) / (o.speed ?? 1)) ? 0 : Math.floor(ctx.time * 2.2) % 2 ? 0.15 : 1)) as any,
  });
  layers.fx = c.adjustment({ name: 'crt', effects: [fx.chromaticAberration({ amount: 2.5, radial: true }), fx.filmGrain({ amount: 0.06, size: 1.4 })] });
  return { duration: c.t(k.s(tExit + (k.exit ? 0.3 : 0))), layers };
}

