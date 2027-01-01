/**
 * KINESIS presets — tasteful, style-aware building blocks.
 *
 *   import { logoDraw, lowerThirdBar, barChart } from 'kinesis/presets';
 *   export default comp({ format: '16:9', duration: '6s', background: style('tech').palette.bg }, (c) => {
 *     logoDraw(c, { style: 'tech', name: 'NORTHWIND', tagline: 'Cloud infrastructure' });
 *   });
 *
 * Every preset:
 *   • takes (c, options) and adds layers at the current time (wrap in c.at('2s', ...) to delay it)
 *   • returns { duration, layers } — duration in frames, so presets chain with c.seq([...])
 *   • accepts style / inverted / colors / speed / hold / exit (see BaseOptions)
 *   • scales to the comp (16:9, 9:16, 1:1, 4:5) via c.unit and title-safe fitting
 */
import * as logo from './logo.ts';
import * as lowerThirds from './lowerThirds.ts';
import * as titles from './titles.ts';
import * as kinetic from './kinetic.ts';
import * as transitions from './transitions.ts';
import * as dataviz from './dataviz.ts';
import * as social from './social.ts';
import * as backgrounds from './backgrounds.ts';
import { comp } from '../src/core/comp.ts';

export * from './logo.ts';
export * from './lowerThirds.ts';
export * from './titles.ts';
export * from './kinetic.ts';
export * from './transitions.ts';
export * from './dataviz.ts';
export * from './social.ts';
export * from './backgrounds.ts';
export { kit, prog, fmtNum, MARKS } from './_kit.ts';
export type { BaseOptions, PresetResult, Kit } from './_kit.ts';

export type Category = 'logo' | 'lowerThird' | 'title' | 'kinetic' | 'transition' | 'dataviz' | 'social' | 'background';

export interface PresetInfo {
  name: string;
  category: Category;
  description: string;
  /** typical length in seconds with default options */
  seconds: number;
  /** formats it was designed and tested for */
  formats: string[];
  /** key options (beyond BaseOptions) */
  options: Record<string, string>;
  /** default style used in the example */
  style: string;
  /** minimal call, e.g. "logoDraw(c, { name: 'ACME' })" */
  call: string;
}

const P = (x: PresetInfo) => x;

export const PRESETS: PresetInfo[] = [
  // ── logo reveals ──────────────────────────────────────────────────────────
  P({ name: 'logoDraw', category: 'logo', seconds: 5, formats: ['16:9', '1:1', '9:16'], style: 'tech',
    description: 'Mark strokes itself on with trim paths, fill floods in with a glow, wordmark rises letter by letter.',
    options: { mark: "built-in ('prism'|'orbit'|'kinesis'|'spark'|'hex') or SVG path d in a 200×200 centred box", name: 'wordmark', tagline: 'small caps line', size: 'mark size px @1080' },
    call: "logoDraw(c, { style: 'tech', mark: 'prism', name: 'NORTHWIND', tagline: 'Cloud infrastructure' })" }),
  P({ name: 'logoSpring', category: 'logo', seconds: 4.5, formats: ['16:9', '1:1'], style: 'playful',
    description: 'Mark springs in with squash and overshoot, a light sweep crosses it, then it slides aside for the wordmark.',
    options: { mark: 'see logoDraw', name: 'wordmark', tagline: 'line under the wordmark' },
    call: "logoSpring(c, { style: 'playful', mark: 'spark', name: 'Sunday', tagline: 'Good things, slowly' })" }),
  P({ name: 'logoGlitch', category: 'logo', seconds: 4, formats: ['16:9', '1:1', '9:16'], style: 'neon',
    description: 'Flickering neon mark with RGB split and block glitches; the wordmark decodes, then everything locks clean.',
    options: { mark: 'see logoDraw', name: 'wordmark', tagline: 'line under the wordmark' },
    call: "logoGlitch(c, { style: 'neon', mark: 'hex', name: 'AFTERGLOW', tagline: 'Live — 02.14' })" }),
  P({ name: 'logoParticles', category: 'logo', seconds: 4.5, formats: ['16:9', '1:1', '9:16'], style: 'corporate',
    description: 'A dotted ring implodes, a flash bursts into sparks, the mark pops out on a spring and the wordmark resolves from the centre.',
    options: { mark: 'see logoDraw', name: 'wordmark', tagline: 'line under the wordmark' },
    call: "logoParticles(c, { style: 'corporate', mark: 'orbit', name: 'LEDGER', tagline: 'Finance, clarified' })" }),
  P({ name: 'logoIris', category: 'logo', seconds: 5.5, formats: ['16:9', '1:1', '9:16'], style: 'luxury',
    description: 'Cinematic: a feathered iris opens on a gold mark with fading god-rays; the wordmark condenses from wide tracking.',
    options: { mark: 'see logoDraw', name: 'wordmark', tagline: 'line under the wordmark' },
    call: "logoIris(c, { style: 'luxury', mark: 'spark', name: 'MAISON', tagline: 'Paris · Since 1924' })" }),
  // ── lower thirds ─────────────────────────────────────────────────────────
  P({ name: 'lowerThirdBar', category: 'lowerThird', seconds: 4.5, formats: ['16:9', '9:16', '1:1'], style: 'corporate',
    description: 'Accent bar grows, name and title slide out from behind it. The broadcast standard, done cleanly.',
    options: { name: 'person name', title: 'role / affiliation', side: "'left' | 'right'", width: 'panel width override (px)' },
    call: "lowerThirdBar(c, { style: 'corporate', name: 'Amara Okafor', title: 'Head of Product, Northwind' })" }),
  P({ name: 'lowerThirdLine', category: 'lowerThird', seconds: 4.5, formats: ['16:9', '9:16', '1:1'], style: 'editorial',
    description: 'A hairline draws across; the name rises above it and the title drops below. Editorial and quiet.',
    options: { name: 'person name', title: 'role', side: "'left' | 'right'" },
    call: "lowerThirdLine(c, { style: 'editorial', name: 'Julien Moreau', title: 'Architect — Atelier Nord' })" }),
  P({ name: 'lowerThirdGlass', category: 'lowerThird', seconds: 4.5, formats: ['16:9', '9:16', '1:1'], style: 'minimal',
    description: 'Pill-shaped glass card with an initials avatar that springs in; soft drop shadow. Modern product-video look.',
    options: { name: 'person name (initials derived)', title: 'role', side: "'left' | 'right'" },
    call: "lowerThirdGlass(c, { style: 'minimal', inverted: true, name: 'Sofia Lindqvist', title: 'Founder · Nordlys Studio' })" }),
  P({ name: 'lowerThirdTag', category: 'lowerThird', seconds: 4.2, formats: ['16:9', '9:16', '1:1'], style: 'streetwear',
    description: 'Two stacked blocks wipe in — accent with the name, light with the title. Loud, newsy, streetwear-ready.',
    options: { name: 'person name (style case)', title: 'role', side: "'left' | 'right'" },
    call: "lowerThirdTag(c, { style: 'streetwear', name: 'Kai Nakamura', title: 'Creative Director, DROP/23' })" }),
  // ── title cards ──────────────────────────────────────────────────────────
  P({ name: 'titleCinematic', category: 'title', seconds: 5.5, formats: ['16:9', '1:1', '9:16'], style: 'luxury',
    description: 'Wide tracking condenses into a crisp title through soft focus; gold hairlines extend; slow push-in.',
    options: { title: 'main title', subtitle: 'small caps line', size: 'font size @1080' },
    call: "titleCinematic(c, { style: 'luxury', title: 'The Long Light', subtitle: 'A film by Ines Varga' })" }),
  P({ name: 'titleEditorial', category: 'title', seconds: 5.5, formats: ['16:9', '1:1', '4:5', '9:16'], style: 'editorial',
    description: 'Magazine chapter card: kicker, serif headline rising line by line from masks, hairlines, italic deck.',
    options: { title: "headline ('\\n' for line breaks)", kicker: 'label above', subtitle: 'italic deck below' },
    call: "titleEditorial(c, { style: 'editorial', kicker: 'Chapter 02', title: 'The architecture\\nof quiet places', subtitle: 'Notes from a year of slow building' })" }),
  P({ name: 'titleSplit', category: 'title', seconds: 4, formats: ['16:9', '1:1'], style: 'tech',
    description: 'Two lines emerge from opposite sides of a gradient bar that slices across the frame.',
    options: { title: "two lines separated by '\\n'", subtitle: 'mono label' },
    call: "titleSplit(c, { style: 'tech', title: 'Build faster\\nShip calmer', subtitle: 'Northwind Platform 4.0' })" }),
  P({ name: 'titleStack', category: 'title', seconds: 3.5, formats: ['16:9', '9:16', '1:1', '4:5'], style: 'streetwear',
    description: 'Heavy condensed words slam in one per beat with overshoot, motion blur and a jolt; last word in accent.',
    options: { title: "one word/phrase per line ('\\n')", highlight: 'index of the accent line' },
    call: "titleStack(c, { style: 'streetwear', title: 'No rules\\nNo days\\nOff' })" }),
  P({ name: 'titleOutline', category: 'title', seconds: 3.6, formats: ['16:9', '1:1'], style: 'brutalist',
    description: 'Giant outlined type echoed three times; the centre copy floods with the accent through a hard wipe.',
    options: { title: 'one line', subtitle: 'mono label' },
    call: "titleOutline(c, { style: 'brutalist', title: 'Form follows', subtitle: 'Exhibition — Hall 3' })" }),
  // ── kinetic type ─────────────────────────────────────────────────────────
  P({ name: 'kineticWords', category: 'kinetic', seconds: 4, formats: ['9:16', '16:9', '1:1', '4:5'], style: 'streetwear',
    description: 'One huge word at a time, cut on the beat; *emphasised* words spring in larger, in the accent colour, with glow.',
    options: { text: 'sentence; *word* = emphasis', size: 'font size @1080' },
    call: "kineticWords(c, { style: 'streetwear', text: 'Made for the ones who *never* sit still' })" }),
  P({ name: 'kineticQuote', category: 'kinetic', seconds: 7, formats: ['16:9', '1:1', '4:5', '9:16'], style: 'editorial',
    description: 'Pull-quote: words drift up into place, *emphasised* words turn accent, a big quote mark and attribution follow.',
    options: { text: 'quote; *word* = emphasis', author: 'attribution', role: 'second attribution line' },
    call: "kineticQuote(c, { style: 'editorial', text: 'Simplicity is not the absence of clutter. It is the *presence* of *intention*.', author: 'Ines Varga', role: 'Designer' })" }),
  P({ name: 'kineticBounce', category: 'kinetic', seconds: 4.5, formats: ['16:9', '1:1', '9:16'], style: 'playful',
    description: 'Letters drop in on springs with a tilt, keep a gentle travelling bob, then tumble out randomly.',
    options: { text: 'short line; *word* = emphasis' },
    call: "kineticBounce(c, { style: 'playful', text: 'Hello *sunshine*!' })" }),
  P({ name: 'kineticWave', category: 'kinetic', seconds: 6, formats: ['16:9', '1:1', '9:16'], style: 'neon',
    description: 'A seamless sine wave and colour band travel through glowing letters. Loops — great for music & live.',
    options: { text: 'short line', loops: 'number of wave cycles (default 3)' },
    call: "kineticWave(c, { style: 'neon', text: 'Feel the frequency' })" }),
  P({ name: 'kineticDecode', category: 'kinetic', seconds: 4, formats: ['16:9', '1:1', '9:16'], style: 'tech',
    description: 'Terminal lines resolve from random glyphs one after another; a block cursor blinks; subtle CRT fringe and grain.',
    options: { text: "lines separated by '\\n'; *word* lines glow in accent" },
    call: "kineticDecode(c, { style: 'tech', text: '> initialising kinesis\\n> rendering 1080p60\\n> *ready*' })" }),
  // ── transitions (card() makes placeholder comps) ─────────────────────────
  P({ name: 'wipe', category: 'transition', seconds: 3.1, formats: ['16:9', '9:16', '1:1', '4:5'], style: 'tech',
    description: 'Angled accent panel sweeps across with a second-colour leading edge, covering A and uncovering B.',
    options: { from: 'Comp (outgoing)', to: 'Comp (incoming)', at: 'transition start (default from.duration − duration)', duration: 'seconds', angle: 'degrees (default 12)', color: 'panel colour' },
    call: "wipe(c, { style: 'tech', from: card(c, { style: 'tech', title: 'Before', duration: '2s' }), to: card(c, { style: 'tech', inverted: true, title: 'After', kicker: '02', duration: '2s' }) })" }),
  P({ name: 'push', category: 'transition', seconds: 3.25, formats: ['16:9', '9:16', '1:1', '4:5'], style: 'minimal',
    description: 'A slides out while B slides in from the opposite side, eased expo in-out with true motion blur.',
    options: { from: 'Comp (outgoing)', to: 'Comp (incoming)', at: 'transition start (default from.duration − duration)', duration: 'seconds', direction: "'left'|'right'|'up'|'down'" },
    call: "push(c, { style: 'minimal', from: card(c, { style: 'minimal', title: 'Before', duration: '2s' }), to: card(c, { style: 'minimal', inverted: true, title: 'After', kicker: '02', duration: '2s' }) })" }),
  P({ name: 'morph', category: 'transition', seconds: 3.0, formats: ['16:9', '9:16', '1:1', '4:5'], style: 'luxury',
    description: 'Iris reveal: B opens from a dot, holds as a circle, then expands past the frame while an accent ring leads.',
    options: { from: 'Comp (outgoing)', to: 'Comp (incoming)', at: 'transition start (default from.duration − duration)', duration: 'seconds', center: '[x, y] origin of the iris' },
    call: "morph(c, { style: 'luxury', from: card(c, { style: 'luxury', title: 'Before', duration: '2s' }), to: card(c, { style: 'luxury', inverted: true, title: 'After', kicker: '02', duration: '2s' }) })" }),
  P({ name: 'glitch', category: 'transition', seconds: 3.5, formats: ['16:9', '9:16', '1:1', '4:5'], style: 'neon',
    description: 'Hard digital cut: block glitches, RGB split and a horizontal smear spike around the cut point.',
    options: { from: 'Comp (outgoing)', to: 'Comp (incoming)', at: 'transition start (default from.duration − duration)', duration: 'seconds' },
    call: "glitch(c, { style: 'neon', from: card(c, { style: 'neon', title: 'Before', duration: '2s' }), to: card(c, { style: 'neon', inverted: true, title: 'After', kicker: '02', duration: '2s' }) })" }),
  P({ name: 'liquid', category: 'transition', seconds: 2.7, formats: ['16:9', '9:16', '1:1', '4:5'], style: 'playful',
    description: 'A wobbling accent blob rises and floods the frame, then B is revealed inside a second blob.',
    options: { from: 'Comp (outgoing)', to: 'Comp (incoming)', at: 'transition start (default from.duration − duration)', duration: 'seconds', color: 'liquid colour' },
    call: "liquid(c, { style: 'playful', from: card(c, { style: 'playful', title: 'Before', duration: '2s' }), to: card(c, { style: 'playful', inverted: true, title: 'After', kicker: '02', duration: '2s' }) })" }),
  P({ name: 'zoomBlur', category: 'transition', seconds: 3.3, formats: ['16:9', '9:16', '1:1', '4:5'], style: 'streetwear',
    description: 'A rushes into the camera with radial blur and a flash; B lands from the distance and settles.',
    options: { from: 'Comp (outgoing)', to: 'Comp (incoming)', at: 'transition start (default from.duration − duration)', duration: 'seconds' },
    call: "zoomBlur(c, { style: 'streetwear', from: card(c, { style: 'streetwear', title: 'Before', duration: '2s' }), to: card(c, { style: 'streetwear', inverted: true, title: 'After', kicker: '02', duration: '2s' }) })" }),
  // ── data visualisation ───────────────────────────────────────────────────
  P({ name: 'barChart', category: 'dataviz', seconds: 6, formats: ['16:9', '1:1', '4:5', '9:16'], style: 'corporate',
    description: 'Bars rise from the baseline in sequence with rounded tops; values count up above each bar; nice-number axis.',
    options: { data: '[{ label, value }]', title: 'chart title', subtitle: 'units + source', highlight: 'index of the one bar to accent (others go neutral)', prefix: "'$'", suffix: "'%'", decimals: 'number', max: 'axis max' },
    call: "barChart(c, { style: 'corporate', title: 'Revenue by quarter', subtitle: 'USD millions, FY2026 — sample data', prefix: '$', data: [{ label: 'Q1', value: 42 }, { label: 'Q2', value: 58 }, { label: 'Q3', value: 51 }, { label: 'Q4', value: 86 }], highlight: 3 })" }),
  P({ name: 'lineChart', category: 'dataviz', seconds: 6.5, formats: ['16:9', '1:1'], style: 'tech',
    description: 'Lines draw left→right with a travelling head dot; end labels carry name + counting value; soft area under series 1.',
    options: { series: '[{ name, values: number[] }] (≤4)', labels: 'x labels', title: 'chart title', subtitle: 'units + source', suffix: 'value suffix' },
    call: "lineChart(c, { style: 'tech', title: 'Monthly active teams', subtitle: 'Thousands, 2026 — sample data', suffix: 'k' })" }),
  P({ name: 'donutChart', category: 'dataviz', seconds: 6, formats: ['16:9', '1:1', '9:16', '4:5'], style: 'playful',
    description: 'Segments sweep in one after another with surface gaps; total counts up in the centre; legend with live percentages.',
    options: { data: '[{ label, value }] (≤5)', title: 'chart title', subtitle: 'source', centerLabel: 'label under the total' },
    call: "donutChart(c, { style: 'playful', title: 'Sessions by device', subtitle: 'Share of sessions — sample data', centerLabel: 'sessions (k)', data: [{ label: 'Mobile', value: 580 }, { label: 'Desktop', value: 372 }, { label: 'Tablet', value: 156 }, { label: 'Other', value: 96 }] })" }),
  P({ name: 'counter', category: 'dataviz', seconds: 5, formats: ['16:9', '9:16', '1:1', '4:5'], style: 'minimal',
    description: 'Hero number counts up with tabular figures and a settling scale; label beneath and a delta chip that pops on arrival.',
    options: { value: 'target number', label: 'what it counts', delta: "chip text, e.g. '▲ 24% vs last year' (false to hide)", prefix: "'$'", suffix: "'+'", decimals: 'number', duration: 'count seconds' },
    call: "counter(c, { style: 'minimal', value: 1284500, label: 'creators on the platform', delta: '▲ 24% vs last year' })" }),
  // ── social ───────────────────────────────────────────────────────────────
  P({ name: 'socialHook', category: 'social', seconds: 4.5, formats: ['9:16', '4:5', '1:1'], style: 'streetwear',
    description: 'Scroll-stopping hook: stacked words punch in on a beat inside the UI-safe zone, a sticker pill springs on, story progress bar runs.',
    options: { text: 'hook; *word* = accent', pill: "sticker text ('' to hide)", duration: 'seconds (progress bar length)' },
    call: "socialHook(c, { style: 'streetwear', text: 'Stop *scrolling*. This changes everything.', pill: 'NEW DROP' })" }),
  P({ name: 'socialProduct', category: 'social', seconds: 5, formats: ['9:16', '4:5', '1:1'], style: 'playful',
    description: 'Product card: hero (image or stylised placeholder) springs onto a gradient disc, price sticker slaps on, name + CTA button.',
    options: { image: 'product image path (transparent PNG best)', name: 'product name', price: 'sticker text', tagline: 'line under the name', cta: 'button text' },
    call: "socialProduct(c, { style: 'playful', name: 'Cloud Runner 2', price: '$129', tagline: 'Feels like nothing. Goes forever.', cta: 'Shop now →' })" }),
  P({ name: 'socialCaptions', category: 'social', seconds: 6, formats: ['9:16', '4:5', '1:1', '16:9'], style: 'streetwear',
    description: 'Auto captions: 2–4 word chunks with the spoken word highlighted; stroked, shadowed, UI-safe. Time it with wps.',
    options: { text: 'transcript; *word* = accent2', wps: 'words per second (default 2.8)', chunk: 'words per caption (3)', y: 'caption centre y px' },
    call: "socialCaptions(c, { style: 'streetwear', text: 'So I tried shipping a feature every day for a *month* and here is what *happened*' })" }),
  P({ name: 'socialCTA', category: 'social', seconds: 4.5, formats: ['9:16', '4:5', '1:1', '16:9'], style: 'neon',
    description: 'End card: glowing mark draws on, line + handle, a pulsing follow button and a bouncing arrow.',
    options: { line: 'headline', handle: '@handle', button: 'button text', mark: 'see logoDraw' },
    call: "socialCTA(c, { style: 'neon', line: 'More every week', handle: '@afterglow.live', button: 'Follow' })" }),
  // ── backgrounds ──────────────────────────────────────────────────────────
  P({ name: 'bgGradient', category: 'background', seconds: 8, formats: ['16:9', '9:16', '1:1', '4:5'], style: 'tech',
    description: 'Mesh-gradient feel: large soft palette orbs drift slowly; vignette + film grain. Put it first, then your content.',
    options: { duration: 'seconds (default 8)', intensity: '0..1.5 orb strength' },
    call: "bgGradient(c, { style: 'tech', duration: 8 })" }),
  P({ name: 'bgGrid', category: 'background', seconds: 8, formats: ['16:9', '1:1'], style: 'neon',
    description: 'Retro-future perspective floor grid scrolling towards camera under a glowing horizon.',
    options: { duration: 'seconds', horizon: 'horizon height 0..1 (0.52)', intensity: 'glow strength' },
    call: "bgGrid(c, { style: 'neon', duration: 8 })" }),
  P({ name: 'bgBokeh', category: 'background', seconds: 8, formats: ['16:9', '9:16', '1:1', '4:5'], style: 'luxury',
    description: 'Soft out-of-focus lights drift upward over a warm wash; vignette and grain. Calm and premium.',
    options: { duration: 'seconds', count: 'lights per second (18)' },
    call: "bgBokeh(c, { style: 'luxury', duration: 8 })" }),
];

const FNS: Record<string, (c: any, o?: any) => any> = { ...logo, ...lowerThirds, ...titles, ...kinetic, ...transitions, ...dataviz, ...social, ...backgrounds };

/** Look up a preset function by name. */
export function getPreset(name: string) {
  const fn = FNS[name];
  if (!fn) {
    const names = PRESETS.map((p) => p.name);
    throw Object.assign(new Error(`Unknown preset "${name}"`), { code: 'E_PRESET', hint: `available: ${names.join(', ')}` });
  }
  return fn;
}

/** Run the preset's example call in a throwaway comp to measure its real length (seconds). */
export function measure(p: PresetInfo, format = p.formats[0]): number {
  let frames = 0;
  comp({ format: format as any, fps: 30, duration: '60s' }, (c) => {
    // eslint-disable-next-line no-new-func
    const run = new Function('c', 'fns', `with (fns) { return ${p.call}; }`);
    frames = run(c, FNS)?.duration ?? 0;
  });
  return Math.round((frames / 30) * 100) / 100 || p.seconds;
}

/** A complete, runnable scene file demonstrating a preset. */
export function presetExample(p: PresetInfo, format = p.formats[0]) {
  const secs = measure(p, format);
  return `import { comp } from 'kinesis';
import { ${Object.keys(FNS).filter((n) => new RegExp(`\\b${n}\\(`).test(p.call)).join(', ')} } from 'kinesis/presets';
import { style } from 'kinesis/styles';

export default comp({ format: '${format}', fps: 30, duration: '${secs}s', background: style('${p.style}').palette.bg }, (c) => {
  ${p.call};
});
`;
}

/** Summary used by `kinesis presets`, the MCP server and docs. */
export function listPresets() {
  return PRESETS.map((p) => ({ ...p, seconds: measure(p), example: presetExample(p) }));
}
