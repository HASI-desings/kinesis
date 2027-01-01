// Music + sound-effect stems for the ShotKey video, synthesised from scratch (plus ShotKey's own switch sounds).
//
//   node build/audio.mjs   →  assets/music.wav, assets/sfx.wav, build/cues.json
//
// Everything is timed off build/lines.json + build/words-aligned.json, so the scene (which reads
// build/cues.json) and the audio always agree to the sample.
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

const SR = 48000;
const here = (p) => new URL(p, import.meta.url);
const lines = JSON.parse(readFileSync(here('./lines.json')));
const words = JSON.parse(readFileSync(here('./words-aligned.json')));
const END = lines.at(-1).end + 2.6;
const N = Math.ceil(END * SR);

// ───────────────────────────────────────────── timing helpers
const L = Object.fromEntries(lines.map((l) => [l.id, l]));
/** start time of the nth word in `line` that starts with `prefix` */
function w(line, prefix, nth = 0, edge = 'start') {
  const hits = words.filter((x) => x.line === line && x.text.toLowerCase().replace(/[^a-z0-9']/g, '').startsWith(prefix.toLowerCase()));
  if (!hits[nth]) throw new Error(`no word "${prefix}"#${nth} in ${line}`);
  return hits[nth][edge];
}

// ───────────────────────────────────────────── dsp kit
let seed = 7;
const rnd = () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 4294967296);
const noise = () => rnd() * 2 - 1;
const TAU = Math.PI * 2;
const mtof = (m) => 440 * 2 ** ((m - 69) / 12);
class Stereo { constructor() { this.l = new Float32Array(N); this.r = new Float32Array(N); } }
function add(bus, t, mono, gain = 1, pan = 0) {
  const s0 = Math.round(t * SR), gl = gain * Math.cos((pan + 1) * Math.PI / 4) * Math.SQRT2, gr = gain * Math.sin((pan + 1) * Math.PI / 4) * Math.SQRT2;
  for (let i = 0; i < mono.length; i++) { const j = s0 + i; if (j < 0 || j >= N) continue; bus.l[j] += mono[i] * gl; bus.r[j] += mono[i] * gr; }
}
function addStereo(bus, t, st, gain = 1) {
  const s0 = Math.round(t * SR);
  for (let i = 0; i < st.l.length; i++) { const j = s0 + i; if (j < 0 || j >= N) continue; bus.l[j] += st.l[i] * gain; bus.r[j] += st.r[i] * gain; }
}
/** render `dur` seconds of fn(t, i) */
const gen = (dur, fn) => { const n = Math.round(dur * SR), o = new Float32Array(n); for (let i = 0; i < n; i++) o[i] = fn(i / SR, i); return o; };
/** one-pole lowpass with a per-sample cutoff function */
function lp(x, cut) { const o = new Float32Array(x.length); let y = 0; for (let i = 0; i < x.length; i++) { const c = typeof cut === 'function' ? cut(i / SR) : cut; const a = 1 - Math.exp(-TAU * c / SR); y += a * (x[i] - y); o[i] = y; } return o; }
function hp(x, cut) { const l = lp(x, cut); return x.map((v, i) => v - l[i]); }
/** state-variable bandpass */
function bp(x, cut, q = 4) { const o = new Float32Array(x.length); let lo = 0, band = 0; for (let i = 0; i < x.length; i++) { const c = typeof cut === 'function' ? cut(i / SR) : cut; const f = 2 * Math.sin(Math.PI * Math.min(c, SR / 6) / SR); lo += f * band; const hi = x[i] - lo - band / q; band += f * hi; o[i] = band; } return o; }
const env = (t, a, d) => (t < a ? t / a : Math.exp(-(t - a) / d));
const saw = (ph) => 2 * (ph - Math.floor(ph + 0.5));
const sq = (ph) => (ph % 1 < 0.5 ? 1 : -1);
const tri = (ph) => 1 - 4 * Math.abs((ph % 1) - 0.5);
function osc(dur, freqFn, shape = Math.sin, ampFn = () => 1) { let ph = 0; return gen(dur, (t) => { ph += freqFn(t) / SR; return (shape === Math.sin ? Math.sin(TAU * ph) : shape(ph)) * ampFn(t); }); }

// ───────────────────────────────────────────── ShotKey's own sounds
const SND = '/home/user/hasi-desings/shotkey/src-tauri/sounds/';
const app = {};
for (const f of readdirSync(SND)) {
  const raw = execFileSync('ffmpeg', ['-v', 'error', '-i', SND + f, '-f', 'f32le', '-ac', '1', '-ar', String(SR), '-']);
  app[f.replace('.wav', '')] = new Float32Array(raw.buffer, raw.byteOffset, raw.length / 4).slice();
}
const take = (kind, n) => { const ks = Object.keys(app).filter((k) => k.startsWith(kind)).sort(); return app[ks[n % ks.length]]; };

// ───────────────────────────────────────────── funny sound designs
const S = {
  boom: () => { const s = osc(1.4, (t) => 30 + 90 * Math.exp(-t * 9), Math.sin, (t) => env(t, 0.004, 0.45)); const n = lp(gen(1.4, (t) => noise() * env(t, 0.001, 0.08)), 900); return s.map((v, i) => Math.tanh((v * 1.2 + n[i] * 0.8) * 1.6)); },
  boing: () => osc(0.85, (t) => 150 + 260 * t + 55 * Math.sin(TAU * 13 * t) * Math.exp(-t * 2.5), Math.sin, (t) => env(t, 0.004, 0.32)).map((v) => Math.tanh(v * 1.3)),
  pop: (p = 0) => osc(0.09, (t) => (420 + p * 90) * (1 + t * 14), Math.sin, (t) => env(t, 0.002, 0.025)),
  bloop: (p = 0) => osc(0.18, (t) => mtof(72 + p) * (1 + 0.9 * Math.min(1, t / 0.05)), tri, (t) => env(t, 0.003, 0.06)),
  click: () => bp(gen(0.05, (t) => noise() * env(t, 0.0005, 0.006)), 3200, 2),
  ding: () => { const f = 1568; return gen(1.8, (t) => (Math.sin(TAU * f * t) + 0.5 * Math.sin(TAU * f * 2.76 * t) * Math.exp(-t * 6) + 0.25 * Math.sin(TAU * f * 5.4 * t) * Math.exp(-t * 12)) * env(t, 0.002, 0.55) * 0.5); },
  chime: () => { const o = new Float32Array(Math.round(2.4 * SR)); [84, 88, 91, 96].forEach((m, k) => { const f = mtof(m); const b = gen(1.8, (t) => (Math.sin(TAU * f * t) + 0.3 * Math.sin(TAU * f * 3 * t) * Math.exp(-t * 5)) * env(t, 0.003, 0.7) * 0.35); o.set(b.map((v, i) => v + (o[i + Math.round(k * 0.11 * SR)] ?? 0)), Math.round(k * 0.11 * SR)); }); return o; },
  whoosh: (dur = 0.6) => bp(gen(dur, (t) => noise() * Math.sin(Math.PI * Math.min(1, t / dur)) ** 2), (t) => 400 + 3200 * (t / dur), 1.6).map((v) => v * 1.6),
  riser: (dur = 2.2) => { const n = bp(gen(dur, () => noise()), (t) => 300 + 5000 * (t / dur) ** 2, 2); const s = osc(dur, (t) => 180 * 2 ** (3 * t / dur), saw, (t) => (t / dur) ** 2 * 0.12); return n.map((v, i) => v * (i / n.length) ** 1.6 * 0.9 + s[i]); },
  slide: () => osc(0.8, (t) => 1900 * Math.exp(-t * 1.9) + 300 + 18 * Math.sin(TAU * 7 * t), Math.sin, (t) => env(t, 0.02, 0.5) * 0.5),
  buzz: () => lp(osc(0.45, () => 98, sq, (t) => (t < 0.4 ? 1 : 0) * 0.35), 1400),
  zap: () => { const s = osc(0.28, (t) => 2400 * Math.exp(-t * 16) + 80, sq, (t) => env(t, 0.001, 0.09) * 0.4); return s.map((v) => v + noise() * 0.05); },
  scratch: () => { const d = 0.55; const n = gen(d, () => noise()); return bp(n, (t) => 700 + 2600 * Math.abs(Math.sin(TAU * 3.2 * t)), 5).map((v, i) => v * 2.2 * env(i / SR, 0.01, 0.3)); },
  knock: () => bp(gen(0.08, (t) => noise() * env(t, 0.0005, 0.01)), 1150, 9).map((v) => v * 3.2),
  tap: () => lp(gen(0.12, (t) => noise() * env(t, 0.001, 0.015)), 700).map((v) => v * 2.5),
  // wah-wah-wah-waaah: four muted-brass notes, the last one wobbles
  trombone: () => {
    const notes = [[58, 0, 0.27], [57, 0.3, 0.27], [56, 0.6, 0.27], [55, 0.9, 0.8]], o = new Float32Array(Math.round(1.9 * SR));
    for (const [m, st, d] of notes) {
      const last = m === 55, f0 = mtof(m);
      const x = osc(d, (t) => f0 * (1 + (last ? 0.03 * Math.sin(TAU * 5.5 * t) * Math.min(1, t * 3) : 0)), saw, (t) => Math.min(1, t / 0.04) * (t > d - 0.08 ? (d - t) / 0.08 : 1) * 0.5);
      const y = lp(x, (t) => 350 + 1500 * Math.sin(Math.PI * Math.min(1, t / (last ? 0.6 : 0.22))) ** 2);
      y.forEach((v, i) => { const j = Math.round(st * SR) + i; if (j < o.length) o[j] += v; });
    }
    return o;
  },
  // dun dun DUUUN
  dramatic: () => {
    const o = new Float32Array(Math.round(2.4 * SR));
    for (const [st, d, ms] of [[0, 0.22, [43, 50, 55]], [0.3, 0.22, [43, 50, 55]], [0.6, 1.6, [42, 49, 54]]]) {
      for (const m of ms) {
        const x = lp(osc(d, (t) => mtof(m) * (1 + 0.004 * Math.sin(TAU * 5 * t)), saw, (t) => Math.min(1, t / 0.015) * Math.exp(-t / (d > 1 ? 0.8 : 0.2)) * 0.32), 1200);
        x.forEach((v, i) => { const j = Math.round(st * SR) + i; if (j < o.length) o[j] += v; });
      }
    }
    return o.map((v) => Math.tanh(v * 1.4));
  },
  ahh: () => { const o = new Float32Array(Math.round(2 * SR)); for (const m of [72, 76, 79]) { const x = lp(osc(1.9, (t) => mtof(m) * (1 + 0.006 * Math.sin(TAU * 4.5 * t + m)), saw, (t) => Math.min(1, t / 0.4) * Math.exp(-Math.max(0, t - 0.8) / 0.5) * 0.12), 1800); x.forEach((v, i) => (o[i] += v)); } return o; },
};

const sfx = new Stereo();
const cues = []; // what the picture reacts to
function hit(t, name, gain = 1, pan = 0, extra = {}) {
  const src = typeof name === 'string' ? (S[name] ? S[name]() : app[name]) : name;
  add(sfx, t, src, gain, pan);
  cues.push({ t: +t.toFixed(3), kind: typeof name === 'string' ? name : extra.kind ?? 'custom', ...extra });
}
const shot = (t, n = 0, gain = 0.9, pan = 0, big = false) => { add(sfx, t, take('shotgun-down', n), gain, pan); if (big) add(sfx, t, S.boom(), 0.55); cues.push({ t: +t.toFixed(3), kind: 'shot', big }); };
const mech = (t, n = 0, gain = 0.8, pan = 0) => { add(sfx, t, take('mechanical-down', n), gain, pan); add(sfx, t + 0.085, take('mechanical-up', n), gain * 0.7, pan); cues.push({ t: +t.toFixed(3), kind: 'mech' }); };
const magn = (t, n = 0, gain = 1, pan = 0) => { add(sfx, t, take('magnetic-down', n), gain, pan); add(sfx, t + 0.11, take('magnetic-up', n), gain * 0.7, pan); cues.push({ t: +t.toFixed(3), kind: 'mag' }); };

// ───────────────────────────────────────────── the sound-effect score
// 1 · DAY 04 / PROJECT 04 types itself
const type1 = ['D', 'A', 'Y', ' ', '0', '4'], type2 = ['P', 'R', 'O', 'J', 'E', 'C', 'T', ' ', '0', '4'];
type1.forEach((ch, k) => ch !== ' ' && mech(0.2 + k * 0.075, k, 0.55, -0.3 + k * 0.1));
type2.forEach((ch, k) => ch !== ' ' && mech(w('day', 'project') - 0.1 + k * 0.05, k + 2, 0.45, -0.4 + k * 0.08));
// 2 · riser → BLAST on "shotgun"
hit(L.guess.start, S.riser(w('guess', 'shotgun') - L.guess.start + 0.12), 0.5, 0, { kind: 'riser' });
const BLAST = w('guess', 'shotgun') + 0.14;
shot(BLAST, 0, 1.0, 0, true);
// 3 · Hi! okay okay okay, Meet ShotKey
hit(w('meet', 'hi'), 'bloop', 0.5, 0, { kind: 'pop' });
[0, 1, 2].forEach((k) => hit(w('meet', 'okay', k), S.pop(k * 2), 0.55, -0.5 + k * 0.5, { kind: 'pop', n: k }));
hit(w('meet', 'meet') - 0.25, 'whoosh', 0.55);
hit(w('meet', 'shotkey'), 'ding', 0.45);
// 4 · Shot. Key. ShotKey!
shot(w('name', 'shot', 0), 1, 0.9, -0.35);
mech(w('name', 'key'), 0, 1.0, 0.35);
shot(w('name', 'shotkey'), 2, 0.9, 0, true);
hit(w('name', 'shotkey') + 0.12, 'ding', 0.35);
// 5 · boring. tap tap tap. woodpecker. wah wah wah waaah
hit(w('boring', 'boring'), 'buzz', 0.18);
[0, 1, 2].forEach((k) => hit(w('boring', 'tap', k), 'tap', 0.9, -0.3 + k * 0.3, { kind: 'tap', n: k }));
for (let k = 0; k < 7; k++) hit(w('boring', 'woodpecker') + 0.05 + k * 0.055, 'knock', 0.6 - k * 0.05, 0.4, { kind: 'knock', n: k });
const SAD = L.boring.end + 0.12;
hit(SAD, 'trombone', 0.55, 0, { kind: 'trombone' });
// 6 · every key into a fun sound — riser into the drop, pops on Mac / Windows
hit(L.turns.start - 0.55, 'whoosh', 0.6);
hit(w('turns', 'fun'), 'boing', 0.45);
hit(w('turns', 'mac'), S.bloop(0), 0.55, -0.4, { kind: 'pop' });
hit(w('turns', 'windows'), S.bloop(5), 0.55, 0.4, { kind: 'pop' });
// 7 · SHOTGUN section
shot(w('shotgun', 'shotgun'), 3, 0.9, 0, true);
shot(w('shotgun', 'blast'), 1, 0.7, -0.3);
[0, 1, 2].forEach((k) => shot(w('shotgun', 'every') + 0.25 + k * 0.16, k + 2, 0.5, -0.5 + k * 0.5));
// "Dear boss," — every letter is a 12 gauge
const EMAIL = 'Dear boss, ok.';
const e0 = L.emails.start, e1 = L.emails.end;
[...EMAIL].forEach((ch, k) => ch !== ' ' && shot(e0 + 0.05 + k * ((e1 - e0 - 0.2) / EMAIL.length), k, 0.32, -0.6 + 1.2 * (k / EMAIL.length)));
const DUN = L.emails.end + 0.12;
hit(DUN, 'dramatic', 0.6, 0, { kind: 'dramatic' });
// 8 · MECHANICAL
hit(L.mech.start - 0.3, 'whoosh', 0.5);
mech(w('mech', 'mechanical'), 0, 0.9);
for (let k = 0; k < 5; k++) mech(w('mech', 'clicky') + k * 0.11, k, 0.5, -0.4 + k * 0.2);
add(sfx, w('mech', 'down'), take('mechanical-down', 3), 1.0); cues.push({ t: w('mech', 'down'), kind: 'mechDown' });
add(sfx, w('mech', 'up'), take('mechanical-up', 1), 1.0); cues.push({ t: w('mech', 'up'), kind: 'mechUp' });
hit(w('mech', 'hacker'), 'zap', 0.45);
for (let k = 0; k < 10; k++) mech(w('mech', 'hacker') + 0.05 + k * 0.07, k + 1, 0.35, rnd() - 0.5);
// 9 · MAGNETIC
hit(L.mag.start - 0.3, 'whoosh', 0.45);
magn(w('mag', 'magnetic'), 0, 1.2);
magn(w('mag', 'deep'), 1, 1.1, -0.3); magn(w('mag', 'soft'), 2, 1.1, 0.3); magn(w('mag', 'click'), 3, 1.1);
hit(w('mag', 'spa'), 'chime', 0.5);
// 10 · fast typist + its own take
const F0 = w('fast', 'type'), F1 = L.fast.end;
for (let t = F0, k = 0; t < F1; t += 0.065 + 0.03 * rnd(), k++) mech(t, k, 0.28 + 0.08 * rnd(), rnd() * 1.4 - 0.7);
for (let k = 0; k < 5; k++) shot(w('takes', 'own') + k * 0.42, k, 0.42, -0.8 + k * 0.4);
// 11 · tray menu
hit(L.tray.start, 'whoosh', 0.35);
hit(w('tray', 'switch'), 'click', 0.9, 0, { kind: 'ui', n: 0 });
hit(w('tray', 'mute'), 'click', 0.9, 0, { kind: 'ui', n: 1 });
hit(w('tray', 'quit'), 'click', 0.9, 0, { kind: 'ui', n: 2 });
hit(w('tray', 'quit') + 0.18, S.pop(-2), 0.5, 0, { kind: 'pop' });
// 12 · privacy
hit(w('privacy', 'relax'), 'slide', 0.5);
hit(w('privacy', 'relax') + 0.1, 'ahh', 0.55, 0, { kind: 'ahh' });
hit(w('privacy', 'internet') + 0.2, 'buzz', 0.35);
// 13 · coworkers' ears
hit(w('ears', 'ears'), 'scratch', 0.55);
hit(w('ears', 'much'), 'boing', 0.55);
// 14 · CTA — boom
hit(w('cta', 'shotkey'), 'ding', 0.4);
const BOOM = w('cta', 'boom') + 0.05;
shot(BOOM, 0, 1.0, -0.4, true); shot(BOOM + 0.2, 2, 0.9, 0.4); shot(BOOM + 0.38, 4, 1.0, 0, true);

// ───────────────────────────────────────────── music: 120 BPM funk-pop in F
const BPM = 120, B = 60 / BPM;
const music = new Stereo();
const duck = new Float32Array(N).fill(1); // kick sidechain for bass/chords
const kick = () => osc(0.45, (t) => 44 + 120 * Math.exp(-t * 30), Math.sin, (t) => env(t, 0.002, 0.16)).map((v, i) => Math.tanh(v * 1.8) + (i < 60 ? noise() * 0.3 : 0));
const clap = () => { const n = gen(0.3, (t) => noise() * (env(t, 0.001, 0.012) * 0.6 + env(Math.max(0, t - 0.012), 0.001, 0.012) * 0.6 + env(Math.max(0, t - 0.024), 0.001, 0.09))); return bp(n, 1400, 1.4).map((v) => v * 2.4); };
const hat = (open = false) => hp(gen(open ? 0.22 : 0.05, (t) => noise() * env(t, 0.0005, open ? 0.08 : 0.014)), 7500).map((v) => v * 0.9);
const K = kick(), C = clap(), H = hat(), HO = hat(true);
const chords = [[65, 69, 72, 76], [60, 64, 67, 71], [62, 65, 69, 72], [58, 62, 65, 69]]; // Fmaj7 Cmaj7 Dm7 Bbmaj7
const roots = [41, 36, 38, 34];
function stab(ms, d, bright = 1) {
  const o = new Float32Array(Math.round((d + 0.4) * SR)), p = new Float32Array(o.length);
  ms.forEach((m, k) => [-0.09, 0.09].forEach((det, s) => { const x = osc(d + 0.4, () => mtof(m + det), saw, (t) => env(t, 0.004, 0.22) * 0.09); x.forEach((v, i) => (s ? (p[i] += v) : (o[i] += v))); }));
  const cut = (t) => 600 + 3600 * bright * Math.exp(-t * 9);
  return { l: lp(o, cut), r: lp(p, cut) };
}
function bassNote(m, d) { return lp(osc(d, () => mtof(m), (ph) => 0.6 * saw(ph) + 0.4 * sq(ph), (t) => Math.min(1, t / 0.005) * (t > d - 0.02 ? Math.max(0, (d - t) / 0.02) : 1) * 0.32), (t) => 280 + 900 * Math.exp(-t * 14)); }
function toy(m, d) { return osc(d, (t) => mtof(m) * (1 + 0.012 * Math.sin(TAU * 6 * t)), tri, (t) => env(t, 0.002, 0.25) * 0.22); }
const lead = (m, d) => lp(osc(d, (t) => mtof(m) * (1 + 0.01 * Math.sin(TAU * 5.5 * t) * Math.min(1, t * 4)), sq, (t) => Math.min(1, t / 0.01) * Math.exp(-t / 0.5) * 0.07), 2400);

// sections (seconds): where the groove plays, stops, goes sad, drops
const beatAt = (t) => Math.round(t / B) * B;
const SEC = {
  introEnd: beatAt(BLAST) - 0.02,        // music cuts for the first blast
  grooveA: beatAt(L.meet.start),         // comes back after the blast
  sadStart: beatAt(w('boring', 'boring')),
  drop: beatAt(L.turns.start),
  muteA: w('tray', 'mute'), muteB: w('tray', 'quit') - 0.05, // "mute it" actually mutes the music
  end: beatAt(BOOM + 0.38),
};
const bars = Math.ceil(END / (4 * B));
const bassPat = [0, 0, 12, 0, 0, 10, 12, 7]; // 8ths, semitones over root
for (let bar = 0; bar < bars; bar++) {
  const t0 = bar * 4 * B, ch = chords[bar % 4], root = roots[bar % 4];
  for (let s = 0; s < 16; s++) {
    const t = t0 + s * B / 4;
    if (t >= SEC.end) break;
    const intro = t < SEC.introEnd, silentA = t >= SEC.introEnd && t < SEC.grooveA, sad = t >= SEC.sadStart && t < SEC.drop, muted = t >= SEC.muteA && t < SEC.muteB;
    if (silentA || muted) continue;
    const full = t >= SEC.drop;
    if (sad) { // the boring section: a lonely, slightly out-of-tune toy piano
      if (s % 4 === 0) add(music, t, toy([65, 64, 62, 60][(s / 4) | 0] - 12 + (bar % 2) * -2, 0.6), 0.9, -0.2);
      continue;
    }
    // drums
    if (!intro && s % 4 === 0) { add(music, t, K, 0.9); for (let i = 0; i < 0.3 * SR; i++) { const j = Math.round(t * SR) + i; if (j < N) duck[j] = Math.min(duck[j], 0.35 + 0.65 * (i / (0.3 * SR))); } }
    if (!intro && (s === 4 || s === 12)) add(music, t, C, 0.45, 0.1);
    if (s % 2 === 0) add(music, t, s % 4 === 2 && full ? HO : H, intro ? 0.12 : 0.22, s % 4 === 2 ? 0.35 : -0.35);
    if (full && s % 2 === 1) add(music, t, H, 0.08, 0.5);
    // bass (8ths)
    if (!intro && s % 2 === 0) add(music, t, bassNote(root + bassPat[s / 2], B / 2 - 0.01), 0.8);
    // chord stabs: syncopated — on 2-and, 3, 4-and
    if ([2, 6, 8, 14].includes(s)) addStereo(music, t, stab(ch, 0.18, intro ? 0.35 : 1), intro ? 0.5 : 0.85);
    // lead hook, only after the drop, every other bar, under the voice
    if (full && bar % 2 === 0 && [0, 3, 6, 10].includes(s)) add(music, t, lead([77, 79, 81, 84][[0, 3, 6, 10].indexOf(s)] - (bar % 4 === 2 ? 2 : 0), 0.3), 0.8, 0.25);
  }
}
// final chord ring-out after the boom
addStereo(music, SEC.end, stab([53, 65, 69, 72, 77], 1.8, 1.2), 1.1);
add(music, SEC.end, K, 1);
// sidechain the whole music bus lightly (pumps with the kick — that modern bounce)
for (let i = 0; i < N; i++) { const g = 0.55 + 0.45 * duck[i]; music.l[i] *= g; music.r[i] *= g; }

// simple stereo delay for width on the music bus
for (let i = Math.round(0.375 * SR); i < N; i++) { music.l[i] += music.r[i - Math.round(0.375 * SR)] * 0.18; }
for (let i = Math.round(0.25 * SR); i < N; i++) { music.r[i] += music.l[i - Math.round(0.25 * SR)] * 0.15; }

// ───────────────────────────────────────────── write
function wav(path, bus, peak = 0.89) {
  let m = 1e-9; for (let i = 0; i < N; i++) m = Math.max(m, Math.abs(bus.l[i]), Math.abs(bus.r[i]));
  const g = peak / m, buf = Buffer.alloc(44 + N * 4), v = new DataView(buf.buffer);
  buf.write('RIFF', 0); v.setUint32(4, 36 + N * 4, true); buf.write('WAVEfmt ', 8); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 2, true);
  v.setUint32(24, SR, true); v.setUint32(28, SR * 4, true); v.setUint16(32, 4, true); v.setUint16(34, 16, true); buf.write('data', 36); v.setUint32(40, N * 4, true);
  for (let i = 0; i < N; i++) { v.setInt16(44 + i * 4, Math.tanh(bus.l[i] * g) * 32767, true); v.setInt16(46 + i * 4, Math.tanh(bus.r[i] * g) * 32767, true); }
  writeFileSync(here(path), buf);
  return g;
}
const gm = wav('../assets/music.wav', music, 0.8), gs = wav('../assets/sfx.wav', sfx, 0.92);
cues.sort((a, b) => a.t - b.t);
writeFileSync(here('./cues.json'), JSON.stringify({ end: END, bpm: BPM, sections: SEC, blast: BLAST, sad: SAD, dun: DUN, boom: BOOM, lines, cues }, null, 0));
console.log(`music/sfx ${END.toFixed(1)}s · ${cues.length} cues · gains ${gm.toFixed(2)} ${gs.toFixed(2)}`);
