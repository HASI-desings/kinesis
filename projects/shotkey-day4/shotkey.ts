/**
 * ShotKey · Day 4 / Project 4 — a 72-second LinkedIn explainer, made entirely in KINESIS.
 *
 * Every visual beat is locked to the narration: build/voice.mjs writes the voice, Whisper (kinesis
 * transcribe) times every word, build/align.mjs maps those times onto the script, and
 * build/audio.mjs composes the music + 150 sound effects from the same timings (build/cues.json).
 * This file only reads those timings — change the script, rebuild, and the picture follows.
 */
import { comp, key, fx, rect, circle, ellipse, star, path, group, gradient, wordCues, mesh, type Layer, type CompBuilder } from 'kinesis';
import T from './build/cues.json';
import WORDS from './build/words-aligned.json';

// ───────────────────────────────────────────── brand (from ShotKey's own stylesheet)
const RED = '#d4291b', RED_HI = '#f04a32', RED_LO = '#a81a10', RED_DEEP = '#6e0d08';
const BLUE = '#2743cf', BLUE_INK = '#e9eeff', BLUE_DEEP = '#101f78';
const MINT = '#8ee0bd', MINT_INK = '#07392c';
const BRASS = '#edb43a', BRASS_HI = '#ffe08a', BRASS_LO = '#b9791a';
const CREAM = '#fff0e6', INK = '#1c0f0d', GREY = '#8d8985', GREY_LO = '#5c5955', GREY_HI = '#b9b5b0';
const DISPLAY = 'Anybody', SANS = 'Instrument Sans', MONO = 'JetBrains Mono';

const W = 1080, H = 1350, STAGE = 1110; // stage above, caption bar below (like the app's control bar)

// ───────────────────────────────────────────── timing helpers
const LINES = Object.fromEntries(T.lines.map((l: any) => [l.id, l])) as Record<string, { start: number; end: number; text: string }>;
const clean = (s: string) => s.toLowerCase().replace(/[^a-z0-9']/g, '');
/** absolute time (s) of the nth word in a line that starts with `prefix` */
function w(line: string, prefix: string, nth = 0, edge: 'start' | 'end' = 'start'): number {
  const hits = (WORDS as any[]).filter((x) => x.line === line && clean(x.text).startsWith(prefix.toLowerCase()));
  if (!hits[nth]) throw new Error(`no word "${prefix}"#${nth} in line "${line}"`);
  return hits[nth][edge];
}
const CUES = T.cues as { t: number; kind: string; big?: boolean; n?: number }[];
const cuesIn = (kind: string, a: number, b: number) => CUES.filter((q) => q.kind === kind && q.t >= a && q.t < b).map((q) => q.t);
const s = (sec: number) => `${Math.max(0, sec).toFixed(3)}s`;
/** 1 → 0 decaying pulse after each hit (seconds) */
const pulse = (t: number, hits: number[], decay = 0.12) => { let v = 0; for (const h of hits) if (t >= h) v = Math.max(v, Math.exp(-(t - h) / decay)); return v; };
const countSince = (t: number, hits: number[]) => hits.filter((h) => t >= h).length;
const jitter = (t: number, seed: number) => Math.sin(t * 91.7 + seed * 12.9) * 0.6 + Math.sin(t * 53.3 + seed * 3.1) * 0.4;

/** pop in at local t: 0 → overshoot → 1 */
const popIn = (t: number, peak = 1.12, dur = 0.22) => key([[s(t), 0], [s(t + dur * 0.65), peak, 'easeOutCubic'], [s(t + dur), 1, 'easeInOutSine']]);
const popOut = (t: number, from = 1, dur = 0.18) => key([[s(t), from], [s(t + dur), 0, 'easeInBack']]);
const fadeIO = (a: number, b: number, f = 0.15) => key([[s(a), 0], [s(a + f), 1, 'easeOutCubic'], [s(b - f), 1], [s(b), 0, 'easeInCubic']]);

// ───────────────────────────────────────────── shared drawings
/** a spent shotgun shell, centred: red hull with a highlight, brass base */
const shellShapes = (k = 1) => [
  rect({ size: [36 * k, 86 * k], radius: 5 * k, position: [0, -12 * k], fill: RED_LO }),
  rect({ size: [10 * k, 70 * k], radius: 4 * k, position: [-8 * k, -14 * k], fill: RED_HI }),
  rect({ size: [38 * k, 26 * k], radius: 4 * k, position: [0, 42 * k], fill: BRASS }),
  rect({ size: [38 * k, 5 * k], position: [0, 32 * k], fill: BRASS_LO }),
];
/** keyboard: body + 4 rows of keys */
function keyboardShapes(body: string, keyc: string, hi: string) {
  const items = [rect({ size: [900, 330], radius: 46, fill: body }), rect({ size: [880, 310], radius: 40, position: [0, -6], fill: hi, opacity: 0.18 })];
  const rows = [12, 12, 11, 7];
  rows.forEach((n, r) => {
    const kw = r === 3 ? 96 : 62, gap = 10, total = n * kw + (n - 1) * gap;
    for (let i = 0; i < n; i++) {
      const wdt = r === 3 && i === 3 ? 96 * 2.6 : kw;
      const x = -total / 2 + i * (kw + gap) + kw / 2 + (r === 3 && i > 3 ? 96 * 1.6 : 0) - (r === 3 ? 60 : 0);
      items.push(rect({ size: [wdt, 58], radius: 12, position: [x, -112 + r * 74], fill: keyc }));
      items.push(rect({ size: [wdt - 10, 44], radius: 9, position: [x, -116 + r * 74], fill: hi, opacity: 0.35 }));
    }
  });
  return items;
}
/** muzzle flash: brass star burst */
const muzzle = (r = 260) => [
  star({ points: 11, outerRadius: r, innerRadius: r * 0.32, fill: BRASS }),
  star({ points: 11, outerRadius: r * 0.7, innerRadius: r * 0.25, rotation: 16, fill: BRASS_HI }),
  circle(r * 0.22, { fill: '#fffbe8' }),
];

export default comp({ width: W, height: H, fps: 30, duration: s(T.end), background: '#0d0807' }, (c) => {
  // ═════════════════════════════════════════ sound: voice, music ducked under her (speech-aware), the SFX bed
  c.sound('assets/voice.wav', { name: 'voice', volume: 1.0 });
  c.sound('assets/music.wav', { name: 'music', volume: '-15dB', duckUnder: ['voice'], duckTo: 0.5, fadeOut: 1.2 });
  c.sound('assets/sfx.wav', { name: 'sfx', volume: '-4dB' });

  const BLAST = T.blast, DROP = LINES.turns.start - 0.08, BOOM = T.boom;
  const bigShots = CUES.filter((q) => q.kind === 'shot' && q.big).map((q) => q.t);

  // ═════════════════════════════════════════ grounds: each section owns a flat colour, panels slide like the app
  const ground = (color: string, a: number, b: number, from: 'left' | 'right' | 'top' | 'bottom' | 'cut', dur = 0.38) => {
    const off = { left: [-W, 0], right: [W, 0], top: [0, -H], bottom: [0, H], cut: [0, 0] }[from];
    return c.solid({ color, width: W, height: H, in: s(a), out: s(b), position: from === 'cut' ? [W / 2, H / 2] : key([[s(a), [W / 2 + off[0], H / 2 + off[1]]], [s(a + dur), [W / 2, H / 2], 'expoOut']]) });
  };
  const SEC = {
    boring: LINES.boring.start - 0.2, turns: DROP, shotgun: LINES.shotgun.start - 0.3, mech: LINES.mech.start - 0.32, mag: LINES.mag.start - 0.32,
    fast: LINES.fast.start - 0.3, tray: LINES.tray.start - 0.3, privacy: w('privacy', 'relax') - 0.05, cta: LINES.cta.start - 0.35,
  };
  ground(RED, BLAST, SEC.boring + 0.4, 'cut');
  ground('#6f6b67', SEC.boring, SEC.turns + 0.8, 'top', 0.9);
  ground(RED, SEC.shotgun, SEC.mech + 0.4, 'left');
  ground(BLUE, SEC.mech, SEC.mag + 0.4, 'right');
  ground(MINT, SEC.mag, SEC.fast + 0.4, 'bottom');
  ground(BLUE_DEEP, SEC.fast, SEC.tray + 0.4, 'left');
  c.shape({ in: s(SEC.tray), out: s(SEC.privacy + 0.9), position: key([[s(SEC.tray), [W / 2 + W, H / 2]], [s(SEC.tray + 0.38), [W / 2, H / 2], 'expoOut']]),
    shapes: [rect({ size: [W, H], fill: gradient.linear([[0, RED], [0.55, '#8a2a6e'], [1, BLUE]], [-W / 2, -H / 2], [W / 2, H / 2]) }),
      circle(420, { position: [300, -380], fill: MINT, opacity: 0.22 }), circle(300, { position: [-380, 420], fill: BRASS, opacity: 0.18 })] });
  ground(CREAM, SEC.privacy, SEC.cta + 0.4, 'top', 1.1);
  ground(RED, SEC.cta, T.end + 1, 'bottom');

  // ═════════════════════════════════════════ 1 · DAY 04 / PROJECT 04 — keycaps type themselves
  {
    const out = LINES.guess.start + 0.1;
    const row = (label: string, y: number, k: number, t0: number, step: number, top: string, side: string, ink: string) => {
      const chars = [...label];
      const adv = 150 * k, width = chars.length * adv;
      chars.forEach((ch, i) => {
        if (ch === ' ') return;
        const t = t0 + i * step, x = W / 2 - width / 2 + adv / 2 + i * adv;
        const cap = c.shape({ name: `cap-${label}-${i}`, tags: ['decorative'], in: s(t - 0.01), out: s(out + 0.3),
          position: (x2) => { const tt = x2.time; const press = tt < t + 0.02 ? 0 : Math.exp(-(tt - t - 0.02) / 0.05) * 14 * k; return [x, y + press + (tt > out ? (tt - out) ** 2 * 5000 : 0)]; },
          scale: popIn(t, 1.15, 0.2), rotation: (x2) => (x2.time > out ? (i - chars.length / 2) * 40 * (x2.time - out) : 0),
          shapes: [rect({ size: [136 * k, 136 * k], radius: 26 * k, position: [0, 10 * k], fill: side }), rect({ size: [120 * k, 112 * k], radius: 22 * k, position: [0, -4 * k], fill: top })] });
        c.text(ch, { parent: cap, position: [0, -6 * k], font: DISPLAY, weight: 900, stretch: 125, size: 84 * k, color: ink, in: s(t - 0.01), out: s(out + 0.3) });
      });
    };
    row('DAY 04', 470, 1, 0.2, 0.075, RED_HI, RED_LO, CREAM);
    row('PROJECT 04', 700, 0.62, w('day', 'project') - 0.1, 0.05, BRASS_HI, BRASS_LO, INK);
  }

  // ═════════════════════════════════════════ 2 · the keyboard winds up, then BLAST
  {
    const a = LINES.guess.start, b = BLAST;
    const kb = c.shape({ name: 'keyboard-windup', tags: ['decorative'], in: s(a), out: s(b + 1.2),
      position: (x) => { const t = x.time, amp = t < b ? 26 * ((t - a) / (b - a)) ** 2.2 : 0; const fly = t > b ? (t - b) ** 2 * 3000 : 0; return [W / 2 + jitter(t, 1) * amp, 640 + (t < a + 0.45 ? (1 - (t - a) / 0.45) ** 3 * 700 : 0) + jitter(t, 2) * amp + fly]; },
      rotation: (x) => (x.time > b ? (x.time - b) * 80 : jitter(x.time, 3) * 3 * ((x.time - a) / (b - a)) ** 2),
      scale: (x) => (x.time < b ? 0.9 + 0.14 * ((x.time - a) / (b - a)) ** 2 : 1),
      shapes: keyboardShapes('#2c2a2d', '#4a474c', '#ffffff'),
      effects: [fx.glow({ radius: (x: any) => 4 + 40 * Math.max(0, (x.time - a) / (b - a)) ** 3, intensity: 0.9, color: BRASS })] });
    void kb;
    c.text('into a…', { name: 'into-a', position: [W / 2, 300], font: SANS, weight: 600, size: 56, color: '#d8ccc4', in: s(w('guess', 'into')), out: s(b), opacity: key([[s(w('guess', 'into')), 0], [s(w('guess', 'into') + 0.15), 1]]) });
    // the blast
    c.shape({ name: 'muzzle', tags: ['decorative'], in: s(b), out: s(b + 0.5), position: [W / 2, 560], rotation: key([[s(b), -10], [s(b + 0.5), 14]]),
      scale: key([[s(b), 0.2], [s(b + 0.07), 1.5, 'easeOutExpo'], [s(b + 0.45), 0.9]]), opacity: key([[s(b + 0.12), 1], [s(b + 0.45), 0, 'easeInCubic']]), shapes: muzzle(320) });
    for (let k = 0; k < 9; k++) { // smoke puffs (like the app)
      const ang = (k / 9) * Math.PI * 2, d = 160 + (k % 3) * 60;
      c.shape({ name: `smoke${k}`, tags: ['decorative'], in: s(b + 0.04), out: s(b + 1.6), position: key([[s(b + 0.04), [W / 2, 560]], [s(b + 1.5), [W / 2 + Math.cos(ang) * d, 560 + Math.sin(ang) * d * 0.7 - 120], 'easeOutCubic']]),
        scale: key([[s(b + 0.04), 0.3], [s(b + 1.5), 1.6, 'easeOutCubic']]), opacity: key([[s(b + 0.04), 0.7], [s(b + 1.5), 0, 'easeInQuad']]),
        shapes: [circle(90 + (k % 4) * 18, { fill: '#f6d9cf' })], effects: [fx.blur({ radius: 6 })] });
    }
    c.text('SHOTGUN!', { name: 'shotgun-slam', position: [W / 2, 560], font: DISPLAY, weight: 900, stretch: 150, size: 116, color: CREAM, in: s(b + 0.07), out: s(LINES.meet.start + 0.2),
      scale: key([[s(b + 0.07), 1.3], [s(b + 0.2), 0.94, 'easeOutExpo'], [s(b + 0.3), 1, 'easeOutBack'], [s(LINES.meet.start), 1], [s(LINES.meet.start + 0.2), 0, 'easeInBack']]),
      rotation: key([[s(b), -14], [s(b + 0.2), -4, 'easeOutBack']]), effects: [fx.dropShadow({ color: RED_DEEP, distance: 14, angle: 90, softness: 0, opacity: 1 })] });
  }

  // ═════════════════════════════════════════ physics: every burst of spent shells lands on the caption bar
  const world = c.physics({ bounds: [-200, -3000, W + 400, STAGE + 3000], floor: STAGE, gravity: 2600 });
  let rngState = 11;
  const rnd = () => ((rngState = (rngState * 16807) % 2147483647) / 2147483647);
  const shells = (t: number, at: number[], n: number, spread = 1, life = 6, power = 1) => {
    for (let k = 0; k < n; k++) {
      const vx = (rnd() * 2 - 1) * 760 * spread, vy = -(650 + rnd() * 650) * power;
      const b = world.body({ shape: 'box', size: [36, 112], position: [at[0] + (rnd() - 0.5) * 60, at[1]], velocity: [vx, vy], rotation: rnd() * 360, angularVelocity: (rnd() * 2 - 1) * 900, restitution: 0.35, friction: 0.5, spawn: s(t) });
      c.shape({ name: `shell-${t.toFixed(2)}-${k}`, tags: ['decorative'], in: s(t), out: s(t + life), position: b.position, rotation: b.rotation,
        opacity: (x) => b.visible(x) * (x.time > t + life - 0.4 ? Math.max(0, (t + life - x.time) / 0.4) : 1), shapes: shellShapes(1) });
    }
  };
  shells(BLAST, [W / 2, 600], 14, 1.1, SEC.boring - BLAST + 0.2, 1.2);

  // ═════════════════════════════════════════ 3 · "Hi! Okay, okay, okay. Meet ShotKey."
  {
    const end = LINES.name.start;
    const bubble = (label: string, t: number, pos: [number, number], size: number, rot: number, tail: 'l' | 'r') => {
      const wdt = label.length * size * 0.6 + size * 1.2, hgt = size * 1.7;
      const b = c.shape({ name: `bubble-${label}-${t.toFixed(2)}`, tags: ['decorative'], in: s(t), out: s(end), position: pos, rotation: rot, scale: key([[s(t), 0], [s(t + 0.14), 1.15, 'easeOutCubic'], [s(t + 0.24), 1], [s(end - 0.25), 1], [s(end - 0.05), 0, 'easeInBack']]),
        shapes: [rect({ size: [wdt, hgt], radius: hgt / 2, fill: CREAM }), path(tail === 'l' ? `M${-wdt * 0.3} ${hgt * 0.35} L${-wdt * 0.42} ${hgt * 0.85} L${-wdt * 0.08} ${hgt * 0.4} Z` : `M${wdt * 0.3} ${hgt * 0.35} L${wdt * 0.42} ${hgt * 0.85} L${wdt * 0.08} ${hgt * 0.4} Z`, { fill: CREAM })] });
      c.text(label, { parent: b, position: [0, 2], font: DISPLAY, weight: 900, stretch: 112, size, color: RED, in: s(t), out: s(end) });
    };
    bubble('Hi!', w('meet', 'hi'), [250, 230], 92, -8, 'l');
    bubble('okay', w('meet', 'okay', 0), [700, 200], 56, 7, 'r');
    bubble('okay', w('meet', 'okay', 1), [800, 330], 64, -4, 'r');
    bubble('okay!', w('meet', 'okay', 2), [690, 470], 74, 5, 'r');
    // the icon springs in on "ShotKey", moves up for the name
    const ti = w('meet', 'shotkey') - 0.12, tn = w('name', 'shot', 0);
    c.svg('assets/icon.svg', { name: 'icon', width: 440, height: 440, in: s(ti), out: s(SEC.boring + 0.2),
      position: key([[s(ti), [W / 2, 700]], [s(tn - 0.15), [W / 2, 700]], [s(tn + 0.1), [W / 2, 330], 'expoOut']]),
      scale: key([[s(ti), 0], [s(ti + 0.22), 1.12, 'easeOutCubic'], [s(ti + 0.4), 1, 'easeInOutSine'], [s(tn - 0.15), 1], [s(tn + 0.1), 0.72, 'expoOut'], [s(SEC.boring - 0.1), 0.72], [s(SEC.boring + 0.15), 0, 'easeInBack']]),
      rotation: key([[s(ti), -30], [s(ti + 0.4), 0, 'easeOutBack']]) });
  }

  // ═════════════════════════════════════════ 4 · "Shot. Key. ShotKey!"
  {
    const t1 = w('name', 'shot', 0), t2 = w('name', 'key'), t3 = w('name', 'shotkey'), end = SEC.boring + 0.1;
    c.text('SHOT', { name: 'shot-word', position: [W / 2, 700], font: DISPLAY, weight: 900, stretch: 150, size: 190, color: CREAM, in: s(t1), out: s(t3),
      scale: key([[s(t1), 2.2], [s(t1 + 0.14), 1, 'easeOutExpo']]), rotation: key([[s(t1), -8], [s(t1 + 0.2), -3, 'easeOutBack']]) });
    const kc = c.shape({ name: 'key-cap', tags: ['decorative'], in: s(t2), out: s(t3), position: [W / 2, 900],
      scale: (x) => { const t = x.time - t2; if (t < 0) return 0; const sy = 1 - 0.32 * Math.exp(-t / 0.05) * Math.cos(t * 40); return [1 + (1 - sy) * 0.6, sy]; },
      shapes: [rect({ size: [420, 170], radius: 36, position: [0, 14], fill: BRASS_LO }), rect({ size: [392, 140], radius: 30, fill: BRASS_HI })] });
    c.text('KEY', { parent: kc, position: [0, 2], font: DISPLAY, weight: 900, stretch: 150, size: 120, color: INK, in: s(t2), out: s(t3) });
    c.text('ShotKey', { name: 'wordmark', position: [W / 2, 790], font: DISPLAY, weight: 900, stretch: 125, size: 150, color: CREAM, in: s(t3), out: s(end),
      scale: key([[s(t3), 0.4], [s(t3 + 0.16), 1.08, 'easeOutExpo'], [s(t3 + 0.34), 1, 'easeInOutSine'], [s(end - 0.3), 1], [s(end), 0, 'easeInBack']]),
      effects: [fx.dropShadow({ color: RED_DEEP, distance: 12, angle: 90, softness: 0, opacity: 1 })] });
    shells(t1, [W / 2, 640], 6, 0.9, SEC.boring - t1 + 0.2);
    shells(t3, [W / 2, 420], 10, 1.1, SEC.boring - t3 + 0.2, 0.85);
  }

  // ═════════════════════════════════════════ 5 · boring. tap tap tap. a sad little woodpecker. wah wah waaah
  {
    const a = SEC.boring, end = SEC.turns + 0.35, sad = T.sad, droop = (t: number) => Math.max(0, Math.min(1, (t - sad) / 1.5)) ** 2;
    const tb = w('boring', 'your');
    c.text('your keyboard is', { name: 'boring-1', position: (x) => [W / 2, 250 + droop(x.time) * 90], rotation: (x) => droop(x.time) * 7, font: SANS, weight: 600, size: 64, color: '#f1ede9', in: s(tb), out: s(end), opacity: fadeIO(tb, end, 0.2) });
    c.text('boring.', { name: 'boring-2', position: (x) => [W / 2, 370 + droop(x.time) * 160], rotation: (x) => -droop(x.time) * 12, font: SANS, weight: 700, size: 150, color: '#e6e2de', in: s(w('boring', 'boring')), out: s(end), opacity: fadeIO(w('boring', 'boring'), end, 0.25) });
    const kbY = 760;
    c.shape({ name: 'grey-keyboard', tags: ['decorative'], in: s(a + 0.3), out: s(end), position: (x) => [W / 2, kbY + droop(x.time) * 60 + (x.time < a + 0.9 ? (1 - (x.time - a - 0.3) / 0.6) ** 3 * 500 : 0)], scale: 0.86, rotation: (x) => droop(x.time) * -3,
      shapes: keyboardShapes(GREY_LO, GREY, GREY_HI), opacity: key([[s(end - 0.3), 1], [s(end), 0]]) });
    [0, 1, 2].forEach((k) => {
      const t = w('boring', 'tap', k);
      c.text('tap', { name: `tap${k}`, position: key([[s(t), [300 + k * 170, 590]], [s(t + 1.2), [300 + k * 170, 510], 'easeOutCubic']]), font: SANS, weight: 700, size: 64, color: '#24211f', in: s(t), out: s(t + 1.2), opacity: key([[s(t), 0], [s(t + 0.08), 1], [s(t + 1.2), 0]]) });
    });
    // the woodpecker, pecking a key on every knock
    const knocks = CUES.filter((q) => q.kind === 'knock').map((q) => q.t), tw = w('boring', 'woodpecker') - 0.45;
    c.shape({ name: 'woodpecker', tags: ['decorative'], in: s(tw), out: s(end), anchor: [0, 80],
      position: (x) => [860, 800 + (x.time < tw + 0.3 ? (1 - (x.time - tw) / 0.3) ** 2 * -500 : 0) + droop(x.time) * 90],
      rotation: (x) => -34 * pulse(x.time, knocks, 0.03) + droop(x.time) * 25,
      shapes: [
        ellipse({ size: [120, 150], position: [40, 20], fill: '#3f3b38' }),
        path('M 70 60 L 150 150 L 110 60 Z', { fill: '#2d2a28' }),
        circle(58, { position: [-10, -60], fill: '#4a4542' }),
        path('M -40 -112 Q -10 -150 30 -108 Z', { fill: RED }),
        path('M -60 -62 L -150 -42 L -60 -40 Z', { fill: BRASS }),
        circle(14, { position: [-22, -70], fill: CREAM }), circle(7, { position: [-26, -70], fill: INK }),
        rect({ size: [10, 44], position: [20, 96], fill: BRASS_LO }), rect({ size: [10, 44], position: [52, 96], fill: BRASS_LO }),
      ] });
    c.text('zzz', { name: 'zzz', position: key([[s(sad + 0.9), [900, 520]], [s(end), [960, 420]]]), font: SANS, weight: 700, size: 48, color: '#e6e2de', in: s(sad + 0.9), out: s(end), opacity: key([[s(sad + 0.9), 0], [s(sad + 1.1), 1]]) });
  }

  // ═════════════════════════════════════════ 6 · THE DROP — every key into a fun sound
  {
    const a = DROP, end = SEC.shotgun + 0.05, groundEnd = SEC.shotgun + 0.4;
    [RED, BLUE, MINT, CREAM].forEach((col, k) => {
      const t = a - 0.14 + k * 0.09;
      c.shape({ name: `burst${k}`, tags: ['decorative'], in: s(t), out: s(k === 3 ? groundEnd : t + 0.8), position: [W / 2, 560], scale: key([[s(t), 0], [s(t + 0.5), 1, 'expoOut']]), shapes: [circle(1050, { fill: col })] });
    });
    const tev = w('turns', 'every');
    c.svg('assets/icon.svg', { name: 'turns-icon', width: 380, height: 380, in: s(a), out: s(tev + 0.2), position: [W / 2, 560], scale: key([[s(a), 0], [s(a + 0.25), 1.1, 'easeOutCubic'], [s(a + 0.4), 1], [s(tev - 0.15), 1], [s(tev + 0.1), 0, 'easeInBack']]), rotation: key([[s(a), -40], [s(a + 0.4), 0, 'easeOutBack']]) });
    c.text('ShotKey turns', { name: 'turns-lead', position: [W / 2, 120], font: SANS, weight: 700, size: 50, color: INK, in: s(a + 0.05), out: s(end), opacity: fadeIO(a + 0.05, end) });
    const words: [string, string, number, string, number][] = [
      ['every', 'every', 250, RED, 150], ['single', 'single', 410, BLUE, 150], ['key', 'key', 590, INK, 175],
    ];
    words.forEach(([label, pre, y, col, size]) => {
      const t = w('turns', pre);
      c.text(label, { name: `turns-${label}`, position: [W / 2, y], font: DISPLAY, weight: 900, stretch: 150, size, color: col, in: s(t), out: s(end),
        scale: key([[s(t), 1.8], [s(t + 0.14), 1, 'easeOutExpo']]), opacity: key([[s(t), 0], [s(t + 0.06), 1], [s(end - 0.2), 1], [s(end), 0]]) });
    });
    const tf = w('turns', 'fun');
    c.text('→ a fun sound', { name: 'fun-sound', position: [W / 2, 760], font: DISPLAY, weight: 900, stretch: 112, size: 96, color: RED, in: s(tf), out: s(end),
      scale: (x) => { const t = x.time - tf; return t < 0 ? 0 : 1 + 0.28 * Math.exp(-t / 0.25) * Math.sin(t * 34); }, rotation: (x) => 4 * Math.exp(-(x.time - tf) / 0.3) * Math.sin((x.time - tf) * 30) });
    const pill = (label: string, t: number, x: number, col: string, ink: string) => {
      const p = c.shape({ name: `pill-${label}`, tags: ['decorative'], in: s(t), out: s(end), position: [x, 940], scale: popIn(t, 1.15), shapes: [rect({ size: [360, 110], radius: 55, fill: col })] });
      c.text(label, { parent: p, position: [0, 2], font: SANS, weight: 700, size: 52, color: ink, in: s(t), out: s(end) });
    };
    pill('Mac', w('turns', 'mac'), 330, BLUE, BLUE_INK);
    pill('Windows', w('turns', 'windows'), 750, MINT, MINT_INK);
  }

  // ═════════════════════════════════════════ 7 · SOUND 1: SHOTGUN (the app's red panel, rebuilt) + the dramatic email
  {
    const a = SEC.shotgun, end = SEC.mech + 0.05, emailT = LINES.emails.start - 0.15;
    const shots = cuesIn('shot', a, LINES.emails.start - 0.05), letterShots = cuesIn('shot', LINES.emails.start - 0.05, LINES.emails.end + 0.1);
    const allShots = [...shots, ...letterShots];
    const tt = w('shotgun', 'shotgun');
    c.text('01', { name: 'num1', position: [W / 2, 130], font: SANS, weight: 700, size: 40, color: CREAM, tracking: 12, in: s(a + 0.2), out: s(T.dun), opacity: fadeIO(a + 0.2, T.dun) });
    c.text('shotgun', { name: 'title-shotgun', position: [W / 2, 250], font: DISPLAY, weight: 900, stretch: 150, size: 140, color: CREAM, in: s(tt), out: s(T.dun), scale: key([[s(tt), 1.4], [s(tt + 0.16), 1, 'easeOutExpo']]), opacity: key([[s(tt), 0], [s(tt + 0.05), 1], [s(T.dun - 0.1), 1], [s(T.dun), 0]]) });
    c.text('A 12 gauge blast on every key you press.', { name: 'sub-shotgun', position: [W / 2, 375], font: SANS, weight: 500, size: 42, color: CREAM, in: s(w('shotgun', 'twelve')), out: s(emailT + 0.2), opacity: fadeIO(w('shotgun', 'twelve'), emailT + 0.2) });
    // the shell-key: a keycap with a brass shell inset, firing
    const kx = 360, ky = 760;
    c.shape({ name: 'shell-key', tags: ['decorative'], in: s(a + 0.3), out: s(emailT + 0.3), position: (x) => [kx, ky + 22 * pulse(x.time, shots, 0.06)],
      scale: (x) => (x.time < a + 0.6 ? Math.min(1, (x.time - a - 0.3) / 0.3) : 1), opacity: key([[s(emailT), 1], [s(emailT + 0.3), 0]]),
      shapes: [rect({ size: [380, 380], radius: 80, position: [0, 24], fill: RED_LO }), rect({ size: [330, 330], radius: 66, position: [0, -6], fill: RED_HI }),
        circle(126, { position: [0, -6], fill: RED_DEEP }), circle(118, { position: [0, -10], fill: BRASS }), circle(94, { position: [0, -10], fill: null, stroke: BRASS_LO, strokeWidth: 8 }),
        circle(42, { position: [0, -10], fill: BRASS_LO }), circle(34, { position: [0, -10], fill: BRASS_HI }), circle(13, { position: [3, -7], fill: '#6e420a' })] });
    shots.forEach((t, k) => {
      c.shape({ name: `flash1-${k}`, tags: ['decorative'], in: s(t), out: s(t + 0.3), position: [kx, ky - 250], rotation: k * 23, scale: key([[s(t), 0.3], [s(t + 0.05), 0.9, 'easeOutExpo'], [s(t + 0.3), 0.4]]), opacity: key([[s(t + 0.08), 1], [s(t + 0.3), 0]]), shapes: muzzle(200) });
      shells(t, [kx + 40, ky - 200], 3, 0.7, end - t, 0.9);
    });
    // live counter, like the app's "shots fired"
    c.text((x) => String(23 + countSince(x.time, allShots)), { name: 'counter', position: [800, 690], font: DISPLAY, weight: 900, stretch: 125, size: 150, color: CREAM, in: s(a + 0.4), out: s(emailT + 0.3), opacity: fadeIO(a + 0.4, emailT + 0.3),
      scale: (x) => 1 + 0.18 * pulse(x.time, shots, 0.08) });
    c.text('shots fired', { name: 'counter-label', position: [800, 800], font: SANS, weight: 600, size: 44, color: CREAM, in: s(a + 0.4), out: s(emailT + 0.3), opacity: fadeIO(a + 0.4, emailT + 0.3) });

    // the email: every letter is a gunshot
    const DUN = T.dun, dunHits = [DUN, DUN + 0.3, DUN + 0.6];
    const card = c.shape({ name: 'email-card', tags: ['decorative'], in: s(emailT), out: s(end),
      position: (x) => { const t = x.time, j = 18 * pulse(t, letterShots, 0.05); const y = t < emailT + 0.35 ? 600 + (1 - (t - emailT) / 0.35) ** 3 * 900 : 600; return [W / 2 + jitter(t * 3, 4) * j, y + jitter(t * 3, 5) * j]; },
      rotation: (x) => -2 + 2 * jitter(x.time * 2, 6) * pulse(x.time, letterShots, 0.06),
      shapes: [rect({ size: [900, 470], radius: 30, position: [0, 14], fill: RED_DEEP }), rect({ size: [900, 470], radius: 30, fill: CREAM }),
        rect({ size: [900, 86], radius: 30, position: [0, -192], fill: '#f3dfd2' }), rect({ size: [900, 40], position: [0, -169], fill: '#f3dfd2' }),
        circle(12, { position: [-400, -192], fill: RED }), circle(12, { position: [-366, -192], fill: BRASS }), circle(12, { position: [-332, -192], fill: MINT }),
        rect({ size: [820, 3], position: [0, -40], fill: '#e5cfc2' })] });
    c.text('To: boss@work.com', { parent: card, position: [-180, -110], font: SANS, weight: 600, size: 34, color: '#7b5c52', in: s(emailT), out: s(end) });
    c.text('Subject: quick update', { parent: card, position: [-155, -68], font: SANS, weight: 600, size: 34, color: '#7b5c52', in: s(emailT), out: s(end) });
    const body = 'Dear boss, ok.';
    c.text(body, { parent: card, position: [0, 80], font: DISPLAY, weight: 900, stretch: 100, size: 80, color: INK, in: s(emailT), out: s(end),
      animators: [{ by: 'char', range: { start: (x: any) => Math.min(body.length, countSince(x.time, letterShotsByChar(letterShots, body))) / body.length, end: 1, shape: 'square' }, props: { opacity: 0 } }] });
    // dun dun DUUUN
    ['DUN', 'DUN', 'DUUUN!'].forEach((label, k) => {
      const t = dunHits[k];
      c.text(label, { name: `dun${k}`, position: [W / 2, [190, 320, 925][k]], font: DISPLAY, weight: 900, stretch: 150, size: [100, 120, 140][k], color: k === 2 ? CREAM : INK, in: s(t), out: s(end),
        scale: key([[s(t), 2], [s(t + 0.12), 1, 'easeOutExpo']]), opacity: key([[s(t), 0], [s(t + 0.04), 1], [s(end - 0.3), 1], [s(end), 0]]) });
    });
    const bars = (y: number, from: number) => c.solid({ name: `letterbox${y}`, color: '#000000', width: W, height: 90, in: s(DUN), out: s(end), position: key([[s(DUN), [W / 2, from]], [s(DUN + 0.25), [W / 2, y], 'easeOutCubic']]) });
    bars(45, -50); bars(STAGE - 45, STAGE + 50);
  }

  // ═════════════════════════════════════════ 8 · SOUND 2: MECHANICAL — the blue switch, then a movie hacker
  {
    const a = SEC.mech, end = SEC.mag + 0.28, tt = w('mech', 'mechanical'), hack = w('mech', 'hacker') - 0.05;
    const clicks = cuesIn('mech', a, hack), down = w('mech', 'down'), up = w('mech', 'up');
    const press = (t: number) => {
      if (t >= down && t < up) return 1;
      if (t >= up) return Math.exp(-(t - up) / 0.04);
      let v = 0; for (const h of clicks) if (t >= h) v = Math.max(v, t < h + 0.085 ? 1 : Math.exp(-(t - h - 0.085) / 0.03)); return v;
    };
    c.text('02', { name: 'num2', position: [W / 2, 130], font: SANS, weight: 700, size: 40, color: BLUE_INK, tracking: 12, in: s(a + 0.2), out: s(hack), opacity: fadeIO(a + 0.2, hack) });
    c.text('Mechanical', { name: 'title-mech', position: [W / 2, 250], font: DISPLAY, weight: 900, stretch: 50, size: 190, color: BLUE_INK, in: s(tt), out: s(end), scale: key([[s(tt), 1.6], [s(tt + 0.16), 1, 'easeOutExpo']]) });
    c.text('A clicky blue switch. Down, and back up.', { name: 'sub-mech', position: [W / 2, 380], font: SANS, weight: 500, size: 42, color: BLUE_INK, in: s(w('mech', 'clicky') - 0.2), out: s(hack), opacity: fadeIO(w('mech', 'clicky') - 0.2, hack) });
    const sx = W / 2, sy = 720;
    // housing + spring + click leaf (cut-away, like the app's art)
    c.shape({ name: 'mech-housing', tags: ['decorative'], in: s(a + 0.3), out: s(end), position: [sx, sy + 170], scale: key([[s(a + 0.3), 0.6], [s(a + 0.6), 1, 'easeOutBack']]),
      shapes: [rect({ size: [440, 260], radius: 22, fill: BLUE_DEEP }), rect({ size: [380, 200], radius: 14, position: [0, 6], fill: '#3d5ae6' }), rect({ size: [500, 30], radius: 8, position: [0, -118], fill: BLUE_DEEP })] });
    c.shape({ name: 'mech-spring', tags: ['decorative'], in: s(a + 0.3), out: s(end), position: [sx - 30, sy + 250], anchor: [0, 80], scale: (x) => [1, 1 - 0.45 * press(x.time)],
      shapes: [path('M -40 80 L 40 64 L -40 48 L 40 32 L -40 16 L 40 0 L -40 -16 L 40 -32 L -40 -48 L 40 -64 L -40 -80', { fill: null, stroke: BRASS, strokeWidth: 12, lineCap: 'round', lineJoin: 'round' })] });
    c.shape({ name: 'mech-leaf', tags: ['decorative'], in: s(a + 0.3), out: s(end), position: [sx + 110, sy + 180], rotation: (x) => 14 * press(x.time),
      shapes: [path('M 0 -70 Q 40 0 0 70', { fill: null, stroke: BRASS_HI, strokeWidth: 10, lineCap: 'round' })] });
    c.shape({ name: 'mech-cap', tags: ['decorative'], in: s(a + 0.3), out: s(end), position: (x) => [sx, sy - 60 + 70 * press(x.time)], scale: key([[s(a + 0.3), 0.6], [s(a + 0.6), 1, 'easeOutBack']]),
      shapes: [rect({ size: [76, 150], radius: 8, position: [0, 110], fill: '#7fd0ff' }), path('M -230 -60 Q -220 -90 -180 -92 L 180 -92 Q 220 -90 230 -60 L 250 70 Q 252 90 230 92 L -230 92 Q -252 90 -250 70 Z', { fill: '#f4f7ff' }),
        path('M -210 -70 L -150 -70 L -170 60 L -228 60 Z', { fill: '#ffffff', opacity: 0.7 })] });
    c.text('CLICK', { name: 'click-word', position: [sx + 300, sy - 180], font: DISPLAY, weight: 900, stretch: 112, size: 70, color: BRASS_HI, rotation: 10, in: s(clicks[1] ?? tt), out: s(hack), scale: (x) => 0.7 + 0.5 * pulse(x.time, clicks, 0.1), opacity: (x) => Math.min(1, pulse(x.time, clicks, 0.35) * 1.4) });
    c.text((x) => (x.time >= up ? '↑ up' : x.time >= down ? '↓ down' : ''), { name: 'downup', position: [sx - 300, sy - 170], font: DISPLAY, weight: 900, stretch: 112, size: 70, color: BLUE_INK, in: s(down), out: s(hack) });
    // movie hacker: green terminal floods the frame
    const hx = c.shape({ name: 'hacker-bg', tags: ['decorative'], in: s(hack), out: s(end), position: [W / 2, STAGE / 2], scale: key([[s(hack), [1, 0]], [s(hack + 0.12), [1, 1], 'easeOutExpo']]), shapes: [rect({ size: [W, STAGE], fill: '#031408' })] });
    void hx;
    const code = Array.from({ length: 30 }, (_, i) => Array.from({ length: 30 }, (_, j) => '0123456789abcdef{}<>/=;'[(i * 37 + j * 13 + i * j) % 23]).join('')).join('\n');
    c.text(code, { name: 'hacker-code', position: (x) => [W / 2, 560 - (x.time - hack) * 900], font: MONO, weight: 500, size: 34, color: '#3dff7a', lineHeight: 1.15, in: s(hack + 0.05), out: s(end), tags: ['decorative'], opacity: 0.55,
      effects: [fx.glow({ radius: 10, intensity: 0.8, color: '#3dff7a' })] });
    const ag = c.shape({ name: 'access', tags: ['decorative'], in: s(hack + 0.35), out: s(end), position: [W / 2, 560], scale: popIn(hack + 0.35, 1.1, 0.2), shapes: [rect({ size: [760, 170], radius: 10, fill: '#031408', stroke: '#3dff7a', strokeWidth: 6 })],
      effects: [fx.glitch({ amount: 0.5 })] });
    c.text('ACCESS GRANTED', { parent: ag, position: [0, 2], font: MONO, weight: 800, size: 64, color: '#3dff7a', in: s(hack + 0.35), out: s(end) });
  }

  // ═════════════════════════════════════════ 9 · SOUND 3: MAGNETIC — field lines, then a spa day
  {
    const a = SEC.mag, end = SEC.fast + 0.05, tt = w('mag', 'magnetic'), spa = w('mag', 'spa') - 0.1;
    const hits = cuesIn('mag', a, end);
    const press = (t: number) => { let v = 0; for (const h of hits) if (t >= h) v = Math.max(v, Math.exp(-(t - h) / 0.16) * Math.min(1, (t - h) / 0.05)); return v; };
    c.text('03', { name: 'num3', position: [W / 2, 130], font: SANS, weight: 700, size: 40, color: MINT_INK, tracking: 12, in: s(a + 0.2), out: s(end), opacity: fadeIO(a + 0.2, end) });
    c.text('Magnetic', { name: 'title-mag', position: [W / 2, 250], font: DISPLAY, weight: 900, stretch: 50, size: 190, color: MINT_INK, in: s(tt), out: s(end), scale: key([[s(tt), 1.6], [s(tt + 0.2), 1, 'easeOutExpo']]) });
    c.text('Deep, soft, no click.', { name: 'sub-mag', position: [W / 2, 380], font: SANS, weight: 600, size: 46, color: MINT_INK, in: s(w('mag', 'deep')), out: s(spa), opacity: fadeIO(w('mag', 'deep'), spa) });
    const sx = W / 2, sy = 760;
    for (let r = 0; r < 4; r++) { // field rings, breathing out on each press
      c.shape({ name: `ring${r}`, tags: ['decorative'], in: s(a + 0.4), out: s(end), position: [sx, sy + 120],
        scale: (x) => 1 + r * 0.32 + 0.35 * press(x.time) * (1 + r * 0.4), opacity: (x) => (0.5 - r * 0.1) * (0.4 + press(x.time)),
        shapes: [ellipse({ size: [300, 150], fill: null, stroke: '#2f9d74', strokeWidth: 8 })] });
    }
    c.shape({ name: 'mag-housing', tags: ['decorative'], in: s(a + 0.3), out: s(end), position: [sx, sy + 170], shapes: [rect({ size: [440, 240], radius: 22, fill: MINT_INK }), rect({ size: [380, 180], radius: 14, position: [0, 6], fill: '#c8f1de' }), circle(36, { position: [0, 8], fill: RED }), rect({ size: [72, 24], position: [0, 34], fill: CREAM })] });
    const cap = c.shape({ name: 'mag-cap', tags: ['decorative'], in: s(a + 0.3), out: s(end), position: (x) => [sx, sy - 70 + 46 * press(x.time)], scale: key([[s(a + 0.3), 0.6], [s(a + 0.7), 1, 'easeOutBack']]),
      shapes: [rect({ size: [76, 150], radius: 8, position: [0, 110], fill: '#1f8a64' }), path('M -230 -60 Q -220 -90 -180 -92 L 180 -92 Q 220 -90 230 -60 L 250 70 Q 252 90 230 92 L -230 92 Q -252 90 -250 70 Z', { fill: MINT_INK })] });
    // spa day: cucumber eyes, a towel, sparkles
    c.shape({ name: 'towel', tags: ['decorative'], parent: cap, in: s(spa), out: s(end), position: key([[s(spa), [0, -400]], [s(spa + 0.3), [0, -92], 'easeOutBounce']]),
      shapes: [rect({ size: [420, 70], radius: 35, fill: CREAM }), rect({ size: [420, 14], position: [0, -8], fill: '#ffd9c4' })] });
    [-90, 90].forEach((ex, k) => c.shape({ name: `cucumber${k}`, tags: ['decorative'], parent: cap, in: s(spa + 0.15 + k * 0.1), out: s(end), position: [ex, 10], scale: popIn(spa + 0.15 + k * 0.1, 1.2),
      shapes: [circle(58, { fill: '#2f7d3a' }), circle(50, { fill: '#c7ef9f' }), ...[0, 1, 2, 3, 4, 5].map((j) => ellipse({ size: [8, 16], position: [Math.cos(j) * 22, Math.sin(j) * 22], rotation: j * 60, fill: '#8bbf5e' }))] }));
    c.shape({ name: 'smile', tags: ['decorative'], parent: cap, in: s(spa + 0.4), out: s(end), position: [0, 60], shapes: [path('M -40 0 Q 0 30 40 0', { fill: null, stroke: MINT, strokeWidth: 8, lineCap: 'round' })] });
    [[230, 430], [860, 520], [190, 850], [900, 830]].forEach(([x, y], k) => c.shape({ name: `sparkle${k}`, tags: ['decorative'], in: s(spa + 0.3 + k * 0.08), out: s(end), position: [x, y],
      scale: (xx) => { const t = xx.time - spa - 0.3 - k * 0.08; return t < 0 ? 0 : 0.6 + 0.4 * Math.abs(Math.sin(t * 5 + k)); }, rotation: (xx) => xx.time * 40,
      shapes: [star({ points: 4, outerRadius: 44, innerRadius: 10, fill: BRASS_HI })] }));
    c.text('ahh~', { name: 'ahh-spa', position: [900, 600], rotation: 8, font: DISPLAY, weight: 800, stretch: 112, size: 64, color: MINT_INK, in: s(spa + 0.5), out: s(end), scale: popIn(spa + 0.5) });
  }

  // ═════════════════════════════════════════ 10 · fast typing: 200 WPM, the mixer, every take different
  {
    const a = SEC.fast, end = SEC.tray + 0.05, f0 = w('fast', 'type'), mix = w('fast', 'mixer'), dist = w('fast', 'distorts'), takes = LINES.takes.start - 0.1;
    const wpm = (t: number) => t < f0 ? 0 : Math.min(200, 200 * (1 - Math.exp(-(t - f0) / 0.45))) + (t > f0 + 1 ? 6 * jitter(t * 2, 9) : 0);
    const gx = W / 2, gy = 470, R = 300;
    const gaugeOut = key([[s(takes - 0.2), 1], [s(takes + 0.1), 0, 'easeInBack']]);
    c.shape({ name: 'gauge', tags: ['decorative'], in: s(a + 0.2), out: s(takes + 0.1), position: [gx, gy], scale: gaugeOut,
      shapes: [path(`M ${-R} 0 A ${R} ${R} 0 0 1 ${R} 0`, { fill: null, stroke: '#2b3f9e', strokeWidth: 44, lineCap: 'round' }),
        path(`M ${-R} 0 A ${R} ${R} 0 0 1 ${R} 0`, { fill: null, stroke: gradient.linear([[0, MINT], [0.6, BRASS], [1, RED]], [-R, 0], [R, 0]), strokeWidth: 44, lineCap: 'round', trim: { end: (x: any) => wpm(x.time) / 200 } }),
        ...Array.from({ length: 11 }, (_, k) => { const an = Math.PI + (k / 10) * Math.PI; return path(`M ${Math.cos(an) * (R - 50)} ${Math.sin(an) * (R - 50)} L ${Math.cos(an) * (R - 80)} ${Math.sin(an) * (R - 80)}`, { fill: null, stroke: BLUE_INK, strokeWidth: 6, lineCap: 'round' }); })] });
    c.shape({ name: 'needle', tags: ['decorative'], in: s(a + 0.2), out: s(takes + 0.1), position: [gx, gy], scale: gaugeOut, rotation: (x) => -90 + (wpm(x.time) / 200) * 180,
      shapes: [path(`M -14 0 L 0 ${-(R - 40)} L 14 0 Z`, { fill: CREAM }), circle(30, { fill: CREAM }), circle(12, { fill: BLUE_DEEP })] });
    c.text((x) => String(Math.round(wpm(x.time))), { name: 'wpm', position: [gx, gy + 110], font: DISPLAY, weight: 900, stretch: 125, size: 120, color: CREAM, in: s(a + 0.2), out: s(takes + 0.1), scale: gaugeOut });
    c.text('words per minute', { name: 'wpm-label', position: [gx, gy + 205], font: SANS, weight: 600, size: 38, color: BLUE_INK, in: s(a + 0.2), out: s(takes + 0.1), opacity: key([[s(takes - 0.2), 1], [s(takes), 0]]) });
    // layered waveforms merge into one clean wave
    const wave = (seed: number, amp: number) => { let d = ''; for (let i = 0; i <= 80; i++) { const x = -420 + i * 10.5; const y = Math.sin(i * 0.5 + seed) * amp * Math.sin((i / 80) * Math.PI) + Math.sin(i * 1.3 + seed * 2) * amp * 0.3; d += `${i ? 'L' : 'M'} ${x.toFixed(1)} ${y.toFixed(1)} `; } return d; };
    [RED, BLUE_INK, MINT, BRASS, RED_HI].forEach((col, k) => c.shape({ name: `wave${k}`, tags: ['decorative'], in: s(mix), out: s(takes + 0.1),
      position: key([[s(mix + k * 0.08), [W / 2, 860 + (k - 2) * 44]], [s(dist), [W / 2, 860], 'easeInOutCubic']]), opacity: key([[s(mix + k * 0.08), 0], [s(mix + k * 0.08 + 0.1), 0.9], [s(takes - 0.2), 0.9], [s(takes), 0]]),
      shapes: [path(wave(k * 1.7, 38), { fill: null, stroke: col, strokeWidth: 6, lineCap: 'round', lineJoin: 'round', trim: { end: key([[s(mix + k * 0.08), 0], [s(mix + k * 0.08 + 0.4), 1, 'easeOutCubic']]) } })] }));
    const badge = c.shape({ name: 'badge-dist', tags: ['decorative'], in: s(dist), out: s(takes + 0.1), position: [W / 2, 1010], scale: key([[s(dist), 0], [s(dist + 0.15), 1.15, 'easeOutCubic'], [s(dist + 0.25), 1], [s(takes - 0.2), 1], [s(takes), 0, 'easeInBack']]), shapes: [rect({ size: [480, 96], radius: 48, fill: MINT })] });
    c.text('0% distortion', { parent: badge, position: [0, 2], font: SANS, weight: 700, size: 48, color: MINT_INK, in: s(dist), out: s(takes + 0.1) });
    // five takes
    const tk = cuesIn('shot', takes, LINES.takes.end + 1.5);
    c.text('every key, its own take', { name: 'takes-title', position: [W / 2, 250], font: DISPLAY, weight: 900, stretch: 100, size: 66, color: CREAM, in: s(takes), out: s(end), opacity: fadeIO(takes, end) });
    tk.forEach((t, k) => {
      const x = 150 + k * 195;
      c.shape({ name: `take-shell${k}`, tags: ['decorative'], in: s(takes + k * 0.06), out: s(end), position: (xx) => [x, 560 - 90 * pulse(xx.time, [t], 0.1)], rotation: (xx) => -25 * pulse(xx.time, [t], 0.12),
        scale: popIn(takes + k * 0.06, 1.15), shapes: shellShapes(1.7) });
      c.shape({ name: `take-flash${k}`, tags: ['decorative'], in: s(t), out: s(t + 0.3), position: [x, 420], scale: key([[s(t), 0.2], [s(t + 0.05), 0.55, 'easeOutExpo'], [s(t + 0.3), 0.3]]), opacity: key([[s(t + 0.08), 1], [s(t + 0.3), 0]]), shapes: muzzle(160) });
      c.shape({ name: `take-wave${k}`, tags: ['decorative'], in: s(t), out: s(end), position: [x, 780], scale: [0.36, 1.2],
        shapes: [path(wave(k * 2.9 + 1, 30 + k * 7), { fill: null, stroke: [RED_HI, MINT, BRASS, BLUE_INK, RED][k], strokeWidth: 12, lineCap: 'round', trim: { end: key([[s(t), 0], [s(t + 0.35), 1, 'easeOutCubic']]) } })] });
      c.text(`take ${k + 1}`, { name: `take-label${k}`, position: [x, 880], font: SANS, weight: 700, size: 40, color: BLUE_INK, in: s(t), out: s(end), scale: popIn(t) });
    });
  }

  // ═════════════════════════════════════════ 11 · the tray: close the window, it keeps going
  {
    const a = SEC.tray, end = SEC.privacy + 0.1, tc = w('tray', 'close'), tmenu = w('tray', 'menu') - 0.1;
    const tsw = w('tray', 'switch'), tmu = w('tray', 'mute'), tq = w('tray', 'quit');
    const trayX = 900, barY = 34;
    c.shape({ name: 'menubar', tags: ['decorative'], in: s(a + 0.2), out: s(end), position: [W / 2, barY], shapes: [rect({ size: [W, 68], fill: 'rgba(255,248,242,0.82)' })] });
    c.text('ShotKey   File   Edit   View', { name: 'menubar-items', tags: ['decorative'], position: [250, barY + 1], font: SANS, weight: 600, size: 28, color: INK, in: s(a + 0.2), out: s(end) });
    c.text('9:41', { name: 'clock', tags: ['decorative'], position: [1010, barY + 1], font: SANS, weight: 600, size: 28, color: INK, in: s(a + 0.2), out: s(end) });
    c.svg('assets/tray.svg', { name: 'tray-icon', width: 40, height: 40, position: [trayX, barY], in: s(a + 0.2), out: s(end), scale: (x) => 1 + 0.35 * pulse(x.time, [tc + 0.5], 0.15) });
    // the real app window (screenshot from the repo), closing into the tray
    c.image('assets/screenshot.png', { name: 'app-window', width: 960, height: 627, in: s(a + 0.1), out: s(tc + 0.7),
      position: key([[s(a + 0.1), [W / 2, 1500]], [s(a + 0.55), [W / 2, 560], 'expoOut'], [s(tc), [W / 2, 560]], [s(tc + 0.5), [trayX, barY], 'easeInCubic']]),
      scale: key([[s(tc), 1], [s(tc + 0.5), 0.03, 'easeInCubic']]), effects: [fx.dropShadow({ color: 'rgba(0,0,0,0.45)', distance: 24, softness: 40, angle: 90 })] });
    c.text('close the window…', { name: 'close-hint', position: [W / 2, 960], font: SANS, weight: 600, size: 44, color: CREAM, in: s(tc - 0.2), out: s(tmenu), opacity: fadeIO(tc - 0.2, tmenu) });
    // tray menu
    const mx = 760, my = 330, items = ['Shotgun', 'Mechanical', 'Magnetic', '—', 'Mute', 'Quit ShotKey'];
    const iy = (k: number) => my - 190 + 40 + k * 64;
    c.shape({ name: 'tray-menu', tags: ['decorative'], in: s(tmenu), out: s(tq + 0.3), position: [mx, my + 40], opacity: key([[s(tmenu), 0], [s(tmenu + 0.12), 1], [s(tq + 0.12), 1], [s(tq + 0.3), 0]]),
      scale: key([[s(tmenu), [0.9, 0.5]], [s(tmenu + 0.2), [1, 1], 'easeOutCubic'], [s(tq + 0.12), [1, 1]], [s(tq + 0.3), [0.9, 0.5], 'easeInCubic']]),
      shapes: [rect({ size: [460, 450], radius: 22, position: [0, 8], fill: 'rgba(0,0,0,0.25)' }), rect({ size: [440, 440], radius: 22, fill: '#fffaf6' }), rect({ size: [400, 3], position: [0, iy(3) + 30 - my - 40], fill: '#e6d9d0' })] });
    items.forEach((label, k) => {
      if (label === '—') return;
      c.text((x) => (label === 'Mute' && x.time >= tmu ? 'Muted' : label), { name: `menu-${k}`, position: [mx + 20, iy(k) + 30], align: 'left', box: 300, font: SANS, weight: 600, size: 40, color: INK, in: s(tmenu + 0.1), out: s(tq), opacity: key([[s(tmenu + 0.1), 0], [s(tmenu + 0.25), 1]]) });
    });
    c.text('✓', { name: 'check', position: (x) => [mx - 170, iy(x.time >= tsw ? 1 : 0) + 30], font: SANS, weight: 800, size: 42, color: RED, in: s(tmenu + 0.1), out: s(tq) });
    c.shape({ name: 'menu-hover', tags: ['decorative'], in: s(tsw - 0.3), out: s(tq + 0.15), position: (x) => [mx, iy(x.time >= tq - 0.15 ? 5 : x.time >= tmu - 0.15 ? 4 : 1) + 30], opacity: 0.16, shapes: [rect({ size: [420, 58], radius: 10, fill: BLUE })] });
    // cursor
    const cur = (t: number): [number, number] => t < tsw - 0.3 ? [540, 800] : t < tmu - 0.25 ? [mx + 40, iy(1) + 40] : t < tq - 0.25 ? [mx + 20, iy(4) + 40] : [mx + 30, iy(5) + 40];
    c.shape({ name: 'cursor', tags: ['decorative'], in: s(tmenu), out: s(end), position: key([[s(tmenu), cur(tmenu)], [s(tsw - 0.05), cur(tsw), 'easeInOutCubic'], [s(tmu - 0.05), cur(tmu), 'easeInOutCubic'], [s(tq - 0.05), cur(tq), 'easeInOutCubic']]),
      scale: (x) => 1 - 0.25 * pulse(x.time, [tsw, tmu, tq], 0.08),
      shapes: [path('M 0 0 L 0 58 L 15 44 L 26 70 L 37 65 L 26 40 L 46 40 Z', { fill: INK, stroke: CREAM, strokeWidth: 4, lineJoin: 'round' })] });
    c.text('switch it · mute it · quit it', { name: 'tray-hint', position: [W / 2, 960], font: DISPLAY, weight: 900, stretch: 112, size: 62, color: CREAM, in: s(tsw), out: s(end), opacity: fadeIO(tsw, end) });
  }

  // ═════════════════════════════════════════ 12 · privacy: relax
  {
    const a = SEC.privacy, end = LINES.ears.start + 0.05, tn = w('privacy', 'notices'), ts = w('privacy', 'saves'), ti = w('privacy', 'internet');
    c.text('relax.', { name: 'relax', position: [W / 2, 210], font: DISPLAY, weight: 900, stretch: 125, size: 140, color: RED, in: s(a + 0.2), out: s(end), opacity: fadeIO(a + 0.2, end, 0.3), scale: key([[s(a + 0.2), 0.85], [s(a + 1.2), 1, 'easeOutCubic']]) });
    const row = (t: number, y: number, label: string, value: string, col: string) => {
      const r = c.shape({ name: `row-${label}`, tags: ['decorative'], in: s(t), out: s(end), position: key([[s(t), [W / 2 - 60, y]], [s(t + 0.3), [W / 2, y], 'easeOutCubic']]), opacity: fadeIO(t, end, 0.2), shapes: [rect({ size: [920, 150], radius: 30, fill: '#fbe2d3' })] });
      c.text(label, { parent: r, position: [-220, -28], font: SANS, weight: 600, size: 34, color: '#8a5b4e', in: s(t), out: s(end) });
      c.text(value, { parent: r, position: [-130, 26], font: DISPLAY, weight: 900, stretch: 112, size: 58, color: col, in: s(t), out: s(end) });
    };
    row(tn, 400, 'ShotKey hears', 'a key moved.', INK);
    row(ts, 590, 'ShotKey saves', 'nothing. ever.', RED);
    const g = c.shape({ name: 'globe', tags: ['decorative'], in: s(ti - 0.15), out: s(end), position: [W / 2, 850], scale: popIn(ti - 0.15),
      shapes: [circle(110, { fill: null, stroke: BLUE, strokeWidth: 12 }), ellipse({ size: [100, 220], fill: null, stroke: BLUE, strokeWidth: 10 }), path('M -110 0 L 110 0', { fill: null, stroke: BLUE, strokeWidth: 10 }),
        path('M -95 -55 Q 0 -30 95 -55 M -95 55 Q 0 30 95 55', { fill: null, stroke: BLUE, strokeWidth: 8 })] });
    void g;
    c.shape({ name: 'slash', tags: ['decorative'], in: s(ti + 0.15), out: s(end), position: [W / 2, 850], shapes: [path('M -130 -130 L 130 130', { fill: null, stroke: RED, strokeWidth: 22, lineCap: 'round', trim: { end: key([[s(ti + 0.15), 0], [s(ti + 0.35), 1, 'easeOutCubic']]) } })] });
  }

  // ═════════════════════════════════════════ 13 · secrets safe / coworkers' ears
  {
    const a = LINES.ears.start, end = SEC.cta + 0.05, te = w('ears', 'ears') - 0.05, tm = w('ears', 'much');
    const lock = c.shape({ name: 'lock', tags: ['decorative'], in: s(a), out: s(te), position: [W / 2, 520], scale: popIn(a),
      shapes: [path('M -80 -10 L -80 -90 A 80 80 0 0 1 80 -90 L 80 -10', { fill: null, stroke: BRASS_LO, strokeWidth: 30 }), rect({ size: [260, 220], radius: 36, position: [0, 80], fill: BRASS }), circle(22, { position: [0, 60], fill: BRASS_LO }), rect({ size: [16, 60], position: [0, 100], fill: BRASS_LO })] });
    void lock;
    c.text('secrets: safe ✓', { name: 'safe', position: [W / 2, 820], font: DISPLAY, weight: 900, stretch: 112, size: 78, color: INK, in: s(w('ears', 'safe') - 0.1), out: s(te), scale: popIn(w('ears', 'safe') - 0.1) });
    // two cartoon ears
    [-1, 1].forEach((side) => c.shape({ name: `ear${side}`, tags: ['decorative'], in: s(te), out: s(end), position: [W / 2 + side * 230, 560], anchor: [0, 120],
      scale: (x) => { const t = x.time - te; if (t < 0) return 0; const b = t > tm - te ? 0.35 * Math.exp(-(t - (tm - te)) / 0.22) * Math.sin((t - (tm - te)) * 30) : 0; return [side * (Math.min(1, t / 0.15) + b), Math.min(1, t / 0.15) - b]; },
      rotation: (x) => side * (8 + 6 * Math.sin(x.time * 9)),
      shapes: [ellipse({ size: [230, 330], fill: '#f2a98a' }), path('M 40 -110 Q -60 -60 -20 40 Q 10 90 -30 120', { fill: null, stroke: '#c9705a', strokeWidth: 26, lineCap: 'round' }), ellipse({ size: [120, 200], position: [10, -10], fill: '#e08a70', opacity: 0.5 })] }));
    [0, 1, 2, 3, 4].forEach((k) => c.shape({ name: `ouch${k}`, tags: ['decorative'], in: s(tm), out: s(end), position: [W / 2 + Math.cos(k * 1.26) * 380, 520 + Math.sin(k * 1.26) * 260], scale: popIn(tm + k * 0.03, 1.2), rotation: (x) => x.time * 90 * (k % 2 ? 1 : -1),
      shapes: [star({ points: 5, outerRadius: 34, innerRadius: 14, fill: BRASS })] }));
    c.text('not so much.', { name: 'not-so-much', position: [W / 2, 930], font: DISPLAY, weight: 900, stretch: 125, size: 96, color: INK, in: s(tm), out: s(end), scale: popIn(tm, 1.2), rotation: -4 });
  }

  // ═════════════════════════════════════════ 14 · CTA — a real 3D ShotKey keycap, then BOOM
  {
    const a = SEC.cta, tb = BOOM, boomHits = [tb, tb + 0.2, tb + 0.38];
    const spin = (x: any) => { const t = x.time - a; return [-55 + 50 * (1 - Math.exp(-t / 0.7)) + 6 * Math.sin(t * 1.3), 18 + 4 * Math.sin(t * 0.9)]; };
    c.scene3d({ name: 'keycap-3d', in: s(a + 0.05), out: s(T.end + 1), width: 820, height: 620, position: (x: any) => [W / 2, 420 + 14 * pulse(x.time, boomHits, 0.08)],
      scale: key([[s(a + 0.05), 0.2], [s(a + 0.55), 1, 'easeOutBack']]),
      environment: 'studio', envIntensity: 1.45, exposure: 1.05, envRotation: (x: any) => x.time * 20, shadows: true,
      camera: { fov: 30, distance: 1.0, orbit: spin },
      objects: [
        { geometry: mesh.box([400, 400, 180], { radius: 62 }), material: { preset: 'carPaint', color: RED }, position: [0, 0, 0] },
        { geometry: mesh.cylinder(136, 40, { segments: 96 }), material: { preset: 'gold', color: '#f0c050' }, position: [0, 0, -93], rotation: [90, 0, 0] },
        { geometry: mesh.cylinder(48, 30, { segments: 64 }), material: { preset: 'brushedMetal', color: '#c8892a' }, position: [0, 0, -105], rotation: [90, 0, 0] },
        { geometry: mesh.torus(106, 7), material: { preset: 'copper' }, position: [0, 0, -115] },
      ] } as any);
    c.text('ShotKey', { name: 'cta-wordmark', position: [W / 2, 790], font: DISPLAY, weight: 900, stretch: 125, size: 150, color: CREAM, in: s(w('cta', 'shotkey') - 0.05), out: s(T.end + 1), scale: key([[s(w('cta', 'shotkey') - 0.05), 0.5], [s(w('cta', 'shotkey') + 0.15), 1, 'easeOutExpo']]),
      effects: [fx.dropShadow({ color: RED_DEEP, distance: 12, angle: 90, softness: 0, opacity: 1 })] });
    c.text('free for Mac & Windows', { name: 'cta-free', position: [W / 2, 905], font: SANS, weight: 700, size: 50, color: CREAM, in: s(w('cta', 'free') - 0.05), out: s(T.end + 1), opacity: key([[s(w('cta', 'free') - 0.05), 0], [s(w('cta', 'free') + 0.2), 1]]) });
    const url = c.shape({ name: 'cta-url', tags: ['decorative'], in: s(w('cta', 'windows')), out: s(T.end + 1), position: [W / 2, 1010], scale: popIn(w('cta', 'windows')), shapes: [rect({ size: [560, 88], radius: 44, fill: BRASS })] });
    c.text('shotkey.vercel.app', { parent: url, position: [0, 2], font: SANS, weight: 700, size: 44, color: INK, in: s(w('cta', 'windows')), out: s(T.end + 1) });
    c.text('BOOM!', { name: 'boom', position: [W / 2, 430], font: DISPLAY, weight: 900, stretch: 150, size: 170, color: CREAM, stroke: RED_DEEP, strokeWidth: 14, in: s(tb), out: s(tb + 1.5), rotation: -8,
      scale: key([[s(tb), 2.5], [s(tb + 0.14), 1, 'easeOutExpo'], [s(tb + 1.1), 1], [s(tb + 1.5), 0, 'easeInBack']]), effects: [fx.dropShadow({ color: RED_DEEP, distance: 16, angle: 90, softness: 0, opacity: 1 })] });
    boomHits.forEach((t, k) => c.shape({ name: `boom-flash${k}`, tags: ['decorative'], in: s(t), out: s(t + 0.4), position: [W / 2 + (k - 1) * 240, 330], rotation: k * 30, scale: key([[s(t), 0.3], [s(t + 0.06), 1.2, 'easeOutExpo'], [s(t + 0.4), 0.6]]), opacity: key([[s(t + 0.1), 1], [s(t + 0.4), 0]]), shapes: muzzle(260) }));
    shells(tb, [W / 2, 470], 18, 1.3, 1.5, 0.9);
    shells(tb + 0.38, [W / 2, 470], 14, 1.5, 1.15, 1.0);
  }

  // ═════════════════════════════════════════ camera: shake, punches, flashes — driven by the same cues as the sound
  c.adjustment({ name: 'camera', effects: [
    fx.cameraShake({ amount: 0, hits: [...bigShots, ...cuesIn('shot', LINES.shotgun.start, LINES.emails.start), T.dun, T.dun + 0.3, T.dun + 0.6], hitAmount: 26, decay: 0.2, rotation: 1.2 }),
    fx.zoomPunch({ hits: [BLAST, w('name', 'shot', 0), w('name', 'shotkey'), DROP, T.dun, T.dun + 0.3, T.dun + 0.6, BOOM, BOOM + 0.38], amount: 0.07, decay: 0.2 }),
    fx.flash({ hits: [BLAST, w('name', 'shotkey'), DROP, BOOM, BOOM + 0.38], color: '#fff6e8', decay: 0.1, intensity: 0.85 }),
    fx.rgbSplit({ amount: 0, hits: [w('ears', 'ears') - 0.05, w('mech', 'hacker') - 0.05], hitAmount: 14, decay: 0.25 }),
  ] });

  // ═════════════════════════════════════════ persistent chrome: caption bar, DAY 04 tag, captions
  const deepAt = (t: number) => t < BLAST ? '#000000' : t < SEC.boring + 0.4 ? RED_DEEP : t < SEC.turns + 0.3 ? '#3d3a38' : t < SEC.shotgun + 0.3 ? INK : t < SEC.mech + 0.3 ? RED_DEEP : t < SEC.mag + 0.3 ? BLUE_DEEP : t < SEC.fast + 0.3 ? MINT_INK : t < SEC.tray + 0.3 ? '#070f45' : t < SEC.privacy + 0.5 ? '#1d1233' : t < SEC.cta + 0.3 ? RED_DEEP : RED_DEEP;
  c.shape({ name: 'caption-bar', tags: ['decorative'], position: [W / 2, STAGE + (H - STAGE) / 2], shapes: [rect({ size: [W, H - STAGE], fill: (x: any) => deepAt(x.time) })] });
  const inkAt = (t: number) => (t >= SEC.turns + 0.3 && t < SEC.shotgun + 0.3) || (t >= SEC.mag + 0.3 && t < SEC.fast + 0.3) || (t >= SEC.privacy + 0.5 && t < SEC.cta + 0.3) ? INK : CREAM;
  c.text('DAY 04 · PROJECT 04', { name: 'day-tag', position: [200, 64], font: SANS, weight: 700, size: 32, tracking: 3, color: (x: any) => inkAt(x.time), in: s(LINES.meet.start), out: s(SEC.tray), opacity: key([[s(LINES.meet.start), 0], [s(LINES.meet.start + 0.4), 0.85]]) });
  const cues = wordCues((WORDS as any[]).map((x) => ({ text: x.text, start: x.start, end: x.end })), { maxWords: 3, maxGap: 0.4 });
  const signT = LINES.cta.end + 0.35;
  c.text('DAY 04 · PROJECT 04 · shipped', { name: 'sign-off', position: [W / 2, STAGE + (H - STAGE) / 2 + 2], font: DISPLAY, weight: 900, stretch: 112, size: 50, color: BRASS_HI, in: s(signT), out: s(T.end + 1), opacity: key([[s(signT), 0], [s(signT + 0.3), 1]]), scale: popIn(signT, 1.08, 0.3) });
  c.captions(cues, { position: [W / 2, STAGE + (H - STAGE) / 2 + 4], size: 60, font: SANS, weight: 700, color: CREAM, highlight: BRASS_HI, stroke: null, animation: 'pop' });

  // ═════════════════════════════════════════ finish: grain + a soft vignette to unify everything
  c.adjustment({ name: 'finish', effects: [fx.vignette({ amount: 0.28 }), fx.filmGrain({ amount: 0.045 })] });
});

/** times at which each character of `text` appears: one shot per non-space char, spaces ride along */
function letterShotsByChar(shots: number[], text: string): number[] {
  const out: number[] = []; let k = 0;
  for (const ch of text) { out.push(ch === ' ' ? out[out.length - 1] ?? shots[0] : shots[Math.min(k, shots.length - 1)]); if (ch !== ' ') k++; }
  return out;
}
