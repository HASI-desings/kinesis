/**
 * `kinesis lint` — catches what an agent can't see:
 *
 *  Static:     Math.random / Date / timers / fetch in the scene (non-determinism)
 *  Timeline:   keyframes beyond the comp, layers that start after the end, dead time with no motion,
 *              text that isn't on screen long enough to read, everything starting on the same frame,
 *              linear easing on one-shot moves
 *  Rendered:   text outside the frame / title-safe area, layers off-screen the whole time,
 *              overlapping text, unreadable contrast (WCAG), text too small for mobile,
 *              missing fonts / assets (fail at load with file:line)
 *
 * Every issue: { severity, code, message, site: "file:line", fix, time? }
 */
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { analyzeAudio } from './audio.ts';
import { injectTracks } from './session.ts';
import { makeAudioQuery } from '../src/core/audio.ts';
import { loadSceneNode } from './bundle.ts';
import { Session, allComps, type SessionOptions } from './session.ts';
import { isTrack, type Track } from '../src/core/property.ts';
import { contrastRatio, parseColor } from '../src/core/color.ts';
import { asJsonError } from '../src/core/errors.ts';
import type { Comp, Layer } from '../src/core/comp.ts';

export interface Issue {
  severity: 'error' | 'warning' | 'hint';
  code: string;
  message: string;
  site?: string;
  fix?: string;
  time?: number;
  layer?: string;
}

export interface LintOptions extends SessionOptions {
  /** max seconds without visible change before warning (default 2) */
  dead?: number | string;
  /** skip browser-based checks */
  fast?: boolean;
}

const BANNED: [RegExp, string, string][] = [
  [/\bMath\.random\s*\(/, 'Math.random() makes renders non-deterministic', "use c.rng(seed) or rng(seed) from 'kinesis'"],
  [/\bDate\.now\s*\(|\bnew Date\s*\(/, 'Date-based values change between renders', 'derive values from frame/time only'],
  [/\bperformance\.now\s*\(/, 'performance.now() is wall-clock time', 'use the expression time/frame'],
  [/\brequestAnimationFrame\s*\(|\bset(Timeout|Interval)\s*\(/, 'timers/rAF are ignored by the renderer', 'animate with key() or an expression of time'],
  [/\bfetch\s*\(/, 'network calls in scenes break reproducibility', 'download assets to disk and reference them by path'],
];

function staticChecks(file: string): Issue[] {
  const out: Issue[] = [];
  const src = readFileSync(file, 'utf8').split('\n');
  src.forEach((line, i) => {
    const code = line.replace(/\/\/.*$/, '');
    for (const [re, msg, fix] of BANNED) if (re.test(code)) out.push({ severity: 'error', code: 'NONDETERMINISTIC', message: msg, site: `${file}:${i + 1}`, fix });
    if (/['"]linear['"]/.test(code) && !/loopOut|loopIn|posterize|rotation/.test(code)) out.push({ severity: 'hint', code: 'LINEAR_EASE', message: "'linear' easing reads as mechanical for one-shot moves", site: `${file}:${i + 1}`, fix: "use 'expoOut' / 'easyEase' / a spring; keep linear for loops and constant spins" });
  });
  return out;
}

/** Every Track inside a layer's props (deep), with its property path. */
function tracksOf(obj: any, path = '', out: [string, Track][] = [], seen = new Set<any>()): [string, Track][] {
  if (!obj || typeof obj !== 'object' || seen.has(obj)) return out;
  seen.add(obj);
  if (isTrack(obj)) { out.push([path, obj]); return out; }
  if ((obj as any).__comp) return out;
  for (const k of Object.keys(obj)) {
    if (k === 'parent' || k === 'matte' || k === 'comp') continue;
    tracksOf(obj[k], path ? `${path}.${k}` : k, out, seen);
  }
  return out;
}

function timelineChecks(comp: Comp, deadSec: number): Issue[] {
  const out: Issue[] = [];
  const fps = comp.fps;
  const starts = new Map<number, string[]>();
  for (const c of allComps(comp)) {
    const isMain = c === comp;
    for (const l of c.layers) {
      if (isMain && l.offset >= c.duration) out.push({ severity: 'warning', code: 'LAYER_AFTER_END', layer: l.name, message: `Layer "${l.name}" starts at ${(l.offset / fps).toFixed(2)}s, after the comp ends (${(c.duration / fps).toFixed(2)}s)`, site: l.site, fix: 'extend duration or move the layer earlier' });
      for (const [path, t] of tracksOf(l.props)) {
        let range: [number, number];
        try {
          range = t.range(c.ctxFor(l, 0, path));
        } catch (e: any) {
          out.push({ severity: 'error', code: e.code ?? 'E_KEYFRAME', layer: l.name, message: `${l.name}.${path}: ${e.message}`, site: t.site ?? l.site, fix: e.hint });
          continue;
        }
        const absEnd = range[1] + l.offset, absStart = range[0] + l.offset;
        if (absEnd > c.duration + 0.5 && !t.timeMods.some((m) => m.kind === 'loopOut')) out.push({ severity: 'warning', code: 'KEY_BEYOND_END', layer: l.name, message: `${l.name}.${path} has a keyframe at ${(absEnd / c.fps).toFixed(2)}s but ${isMain ? 'the comp' : `precomp "${c.name}"`} ends at ${(c.duration / c.fps).toFixed(2)}s — the move never finishes`, site: t.site ?? l.site, fix: 'shorten the animation or extend duration' });
        if (isMain && t.keys.length > 1 && !t.timeMods.length) {
          const k = Math.round(absStart);
          starts.set(k, [...(starts.get(k) ?? []), `${l.name}.${path}`]);
        }
      }
    }
  }
  for (const [f, props] of starts) {
    const layers = new Set(props.map((p) => p.split('.')[0]));
    if (layers.size >= 5) out.push({ severity: 'hint', code: 'EVERYTHING_AT_ONCE', time: f / fps, message: `${layers.size} layers start animating on the same frame (${(f / fps).toFixed(2)}s): ${[...layers].slice(0, 6).join(', ')}…`, fix: 'stagger entrances (c.stagger / reveal({ each })) so the eye has a path' });
  }
  // dead time + reading time: evaluate every frame in Node
  const hashes: string[] = [];
  const textVis = new Map<string, { frames: number; words: number; site?: string; name: string; caption?: boolean }>();
  for (let f = 0; f < comp.duration; f++) {
    let tree;
    try {
      tree = comp.evaluate(f);
    } catch (e) {
      const j = asJsonError(e);
      out.push({ severity: 'error', code: j.code, message: `Evaluation failed at ${(f / fps).toFixed(2)}s: ${j.message}`, site: j.site, fix: j.hint, time: f / fps });
      return out;
    }
    hashes.push(JSON.stringify(tree.layers.map((l) => [l.id, l.visible, l.transform, l.effects, l.masks, strip(l.content)]), (k, v) => (typeof v === 'number' ? Math.round(v * 100) / 100 : v)) + JSON.stringify(tree.camera));
    for (const l of tree.layers) {
      if (l.type !== 'text' || !l.visible || l.transform.opacity < 0.6) continue;
      const anim = l.content.animators?.length > 0;
      const e = textVis.get(String(l.id)) ?? { frames: 0, words: String(l.content.text ?? '').split(/\s+/).filter(Boolean).length, site: l.site, name: l.name, caption: (l.tags ?? []).includes('caption') };
      // only count frames where the text isn't still being revealed (approximation)
      if (!anim || l.transform.opacity >= 0.6) e.frames++;
      textVis.set(String(l.id), e);
    }
  }
  let run = 1, worst = 0, worstEnd = 0;
  for (let f = 1; f < hashes.length; f++) {
    run = hashes[f] === hashes[f - 1] ? run + 1 : 1;
    if (run > worst) { worst = run; worstEnd = f; }
  }
  const endHold = (() => { let k = hashes.length - 1; while (k > 0 && hashes[k] === hashes[k - 1]) k--; return hashes.length - k; })();
  if (worst / fps > deadSec && !(worstEnd === hashes.length - 1 && endHold / fps <= Math.max(deadSec, 3))) {
    out.push({ severity: 'warning', code: 'DEAD_TIME', time: (worstEnd - worst + 1) / fps, message: `Nothing moves for ${(worst / fps).toFixed(1)}s (${((worstEnd - worst + 1) / fps).toFixed(2)}s → ${((worstEnd + 1) / fps).toFixed(2)}s)`, fix: 'add a slow drift (wiggle / scale 1→1.03), a background loop, or cut the hold shorter' });
  }
  for (const t of textVis.values()) {
    const need = 0.6 + t.words / 3.2; // ~200 wpm + settle time
    if (t.words >= 2 && t.frames / fps < need && !t.caption) out.push({ severity: 'warning', code: 'READ_TIME', layer: t.name, message: `"${t.name}" (${t.words} words) is readable for ${(t.frames / fps).toFixed(1)}s; viewers need ≈${need.toFixed(1)}s`, site: t.site, fix: 'hold the text longer or cut words' });
  }
  return out;
}

function strip(c: any) {
  if (!c || typeof c !== 'object') return c;
  const { frame, fps, time, tree, ...rest } = c;
  if (tree) return { ...rest, tree: tree.layers.map((l: any) => [l.id, l.transform, strip(l.content)]) };
  // text/shape content with animators still changes with frame: keep their animation inputs
  return c.animators?.length || c.shapes || c.particles != null || c.rate != null ? { ...rest, frame, time } : rest;
}

type Rect = [number, number, number, number];
const inter = (a: Rect, b: Rect) => Math.max(0, Math.min(a[0] + a[2], b[0] + b[2]) - Math.max(a[0], b[0])) * Math.max(0, Math.min(a[1] + a[3], b[1] + b[3]) - Math.max(a[1], b[1]));

async function renderedChecks(s: Session): Promise<Issue[]> {
  const out: Issue[] = [];
  const c = s.comp;
  // sites from the Node build are source-mapped to the scene file; ids match the browser build
  const W = c.width, H = c.height, fps = c.fps;
  const n = Math.min(48, Math.max(8, Math.round(c.duration / fps / 0.25)));
  const frames = Array.from({ length: n }, (_, i) => Math.min(c.duration - 1, Math.round((i * (c.duration - 1)) / (n - 1))));
  const seen = new Map<number, { name: string; site?: string; everOn: boolean; visibleSamples: number; type: string; tags: string[]; moved: boolean; last: any }>();
  const flagged = new Set<string>();
  const best = new Map<number, { frame: number; rec: any }>();
  const safe: Rect = [W * 0.05, H * 0.05, W * 0.9, H * 0.9];
  // pass 1: sample every layer. A text sample is "settled" when it is fully in (opacity ≥ 0.95) and has
  // not moved or resized since the previous sample — entrances, exits and fly-ins are never judged.
  const samples = new Map<number, { f: number; rec: any; settled: boolean }[]>();
  const perFrame: { f: number; texts: any[] }[] = [];
  const byText = new Map<string, Set<number>>();
  for (const f of frames) {
    const info = await s.eval<any>('inspect', f);
    const texts: any[] = [];
    for (const r of info.layers) {
      if (!r.visible || r.isMatte || r.type === 'null') continue;
      r.site = s.siteOf(r.id) ?? r.site;
      const e = seen.get(r.id) ?? { name: r.name, site: r.site, everOn: false, visibleSamples: 0, type: r.type, tags: r.tags, moved: false, last: null as any };
      if (r.bounds && e.last && r.bounds.some((v: number, i: number) => Math.abs(v - e.last[i]) > 1)) e.moved = true;
      if (r.bounds) e.last = r.bounds;
      if (r.bounds && r.opacity > 0.02) {
        e.visibleSamples++;
        if (inter(r.bounds, [0, 0, W, H]) > 0) e.everOn = true;
      }
      seen.set(r.id, e);
      if (r.type === 'text' && r.text) byText.set(r.text, (byText.get(r.text) ?? new Set()).add(r.id));
      if (r.type !== 'text' || !r.bounds || r.opacity < 0.05 || r.tags.includes('decorative')) continue;
      const list = samples.get(r.id) ?? [];
      const prev = list[list.length - 1];
      const tol = Math.max(2, 0.004 * Math.max(W, H));
      const still = !!prev && prev.rec.bounds.every((v: number, i: number) => Math.abs(v - r.bounds[i]) <= tol);
      const settled = r.opacity >= 0.95 && (still || frames.length < 3);
      if (settled && prev && !prev.settled && prev.rec.opacity >= 0.95 && still) prev.settled = true;
      list.push({ f, rec: r, settled });
      samples.set(r.id, list);
      texts.push(r);
    }
    perFrame.push({ f, texts });
  }
  const isSettled = (id: number, f: number) => !!samples.get(id)?.find((x) => x.f === f)?.settled;
  // pass 2: per-layer checks on settled samples only
  for (const [id, list] of samples) {
    const st = list.filter((x) => x.settled);
    const r0 = list[0].rec;
    const key = (k: string) => `${k}:${id}`;
    // a layer that never settles (e.g. a constant scroll) is judged on the samples where it is fully visible
    const judged = st.length ? st : list.filter((x) => x.rec.opacity >= 0.95);
    for (const { f, rec: r } of judged) {
      const b = r.bounds as Rect, t = (f / fps).toFixed(2);
      const outside = b[0] < -1 || b[1] < -1 || b[0] + b[2] > W + 1 || b[1] + b[3] > H + 1;
      if (outside && !flagged.has(key('OUT'))) {
        flagged.add(key('OUT'));
        out.push({ severity: 'error', code: 'TEXT_OUT_OF_FRAME', layer: r.name, time: f / fps, message: `Text "${short(r.text)}" sits outside the frame at ${t}s (bounds ${b.map(Math.round).join(',')} in ${W}×${H})`, site: r.site, fix: 'reduce size, wrap with box:, use fit: [w,h], or move it inward' });
      } else if (!outside && inter(b, safe) < b[2] * b[3] - 1 && !flagged.has(key('SAFE'))) {
        flagged.add(key('SAFE'));
        out.push({ severity: 'warning', code: 'TITLE_SAFE', layer: r.name, time: f / fps, message: `Text "${short(r.text)}" rests across the title-safe area (5% margin) at ${t}s`, site: r.site, fix: `keep text within x ${Math.round(safe[0])}–${Math.round(safe[0] + safe[2])}, y ${Math.round(safe[1])}–${Math.round(safe[1] + safe[3])}` });
      }
    }
    const minPx = W <= H ? 0.035 * W : 0.025 * H; // phone formats vs landscape screens
    const fs = Math.max(0, ...(judged.length ? judged : list).map((x) => x.rec.fontSize ?? 0));
    if (fs && fs < minPx && list.some((x) => x.rec.opacity > 0.5)) {
      out.push({ severity: 'warning', code: 'TEXT_TOO_SMALL', layer: r0.name, message: `"${short(r0.text)}" renders at ${Math.round(fs)}px — under ${Math.round(minPx)}px it's hard to read${W <= H ? ' on phones' : ''}`, site: r0.site, fix: `use size ≥ ${Math.ceil(minPx)} (or ${Math.ceil(minPx / (Math.min(W, H) / 1080))} × c.unit)` });
    }
    // contrast is measured in the middle of the longest settled run (what the viewer actually reads)
    const pool = judged.length ? judged : list;
    const mid = pool[Math.floor(pool.length / 2)];
    best.set(id, { frame: mid.f, rec: mid.rec });
  }
  for (const { f, texts } of perFrame) {
    for (let i = 0; i < texts.length; i++) for (let j = i + 1; j < texts.length; j++) {
      const a = texts[i], b = texts[j];
      if (!isSettled(a.id, f) || !isSettled(b.id, f)) continue;
      // boxes include line-gap slop: shrink by 12% of height before testing
      const shrink = (r: Rect): Rect => [r[0], r[1] + r[3] * 0.12, r[2], r[3] * 0.76];
      const ov = inter(shrink(a.bounds), shrink(b.bounds));
      const k = `OVL:${a.id}:${b.id}`;
      if (ov > 0.12 * Math.min(a.bounds[2] * a.bounds[3], b.bounds[2] * b.bounds[3]) && !flagged.has(k)) {
        flagged.add(k);
        out.push({ severity: 'warning', code: 'TEXT_OVERLAP', layer: a.name, time: f / fps, message: `Text "${short(a.text)}" overlaps "${short(b.text)}" at ${(f / fps).toFixed(2)}s`, site: a.site, fix: 'separate them in space or time (fade one out before the other arrives)' });
      }
    }
  }
  for (const [id, e] of seen) {
    if (e.visibleSamples > 0 && !e.everOn && !e.moved && !e.tags.includes('offscreen-ok')) out.push({ severity: 'warning', code: 'OFFSCREEN', layer: e.name, message: `Layer "${e.name}" (${e.type}) is never inside the frame`, site: e.site, fix: 'check its position/parent, or remove it' });
  }
  // contrast: render the frame without the text layer and measure the background under it
  const decorTwins = (t: string) => [...(byText.get(t) ?? [])];
  for (const [id, { frame, rec }] of best) {
    if (!rec.color || rec.opacity < 0.5) continue;
    const scale = 0.25;
    // hide the layer and any echo/ghost copies of the same text (outline stacks, shadows built from text)
    const twins = [...best.values()].filter((x) => x.rec.text === rec.text).map((x) => x.rec.id);
    const px = await s.eval<{ w: number; h: number; data: string }>('pixels', frame, { hide: [...new Set([id, ...twins, ...decorTwins(rec.text)])], scale });
    const buf = Buffer.from(px.data, 'base64');
    const b = rec.bounds as Rect;
    const lums: number[] = [], cols: [number, number, number][] = [];
    const x0 = Math.max(0, Math.floor(b[0] * scale)), y0 = Math.max(0, Math.floor(b[1] * scale));
    const x1 = Math.min(px.w - 1, Math.ceil((b[0] + b[2]) * scale)), y1 = Math.min(px.h - 1, Math.ceil((b[1] + b[3]) * scale));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const i = (y * px.w + x) * 4;
      cols.push([buf[i] / 255, buf[i + 1] / 255, buf[i + 2] / 255]);
    }
    if (!cols.length) continue;
    const fg = parseColor(rec.color);
    // a thick outline separates the fill from any background: judge the fill against the outline instead
    const ratios = rec.outline ? [contrastRatio([fg[0], fg[1], fg[2], 1], parseColor(rec.outline))] : cols.map((cc) => contrastRatio([fg[0], fg[1], fg[2], 1], [cc[0], cc[1], cc[2], 1])).sort((a, z) => a - z);
    const worst = ratios[Math.floor(ratios.length * 0.1)]; // 10th percentile: the busiest part of the background
    const large = (rec.fontSize ?? 0) >= 0.045 * Math.min(W, H);
    const need = large ? 3 : 4.5;
    if (worst < need) out.push({ severity: worst < need * 0.66 ? 'error' : 'warning', code: 'LOW_CONTRAST', layer: rec.name, time: frame / fps, message: `"${short(rec.text)}" has contrast ${worst.toFixed(2)}:1 against its background at ${(frame / fps).toFixed(2)}s (WCAG ${large ? 'large' : 'normal'} text needs ${need}:1)`, site: rec.site, fix: 'lighten/darken the text, add a scrim (solid with opacity) or a soft dropShadow behind it' });
  }
  return out;
}

const short = (t?: string) => (t ?? '').replace(/\n/g, ' ').slice(0, 32);

export async function lint(file: string, o: LintOptions = {}) {
  const issues: Issue[] = [];
  let comp: Comp | undefined;
  let abs = file;
  try {
    const r = await loadSceneNode(file);
    comp = o.format ? r.comp.variant({ format: o.format as any }) : r.comp;
    abs = r.file;
    // expressions may read c.audio(...): analyse the soundtrack so Node-side evaluation sees real data
    if (comp.audioSrc) {
      const q = makeAudioQuery(await analyzeAudio(resolve(dirname(abs), comp.audioSrc), comp.fps));
      for (const x of allComps(comp)) x.audioQuery = q;
    }
    injectTracks(comp, dirname(abs));
  } catch (e) {
    const j = asJsonError(e);
    issues.push({ severity: 'error', code: j.code, message: j.message, site: j.site, fix: j.hint });
  }
  if (comp) {
    issues.push(...staticChecks(abs));
    const dead = typeof o.dead === 'string' ? parseFloat(o.dead) : o.dead ?? 2;
    issues.push(...timelineChecks(comp, dead));
    if (!o.fast && !issues.some((i) => i.severity === 'error' && i.code !== 'NONDETERMINISTIC')) {
      let s: Session | undefined;
      try {
        s = await Session.open(abs, { ...o, scale: 0.25 });
        issues.push(...(await renderedChecks(s)));
        if (s.consoleErrors.length) issues.push({ severity: 'warning', code: 'BROWSER_ERROR', message: s.consoleErrors.slice(0, 3).join(' | ') });
      } catch (e) {
        const j = asJsonError(e);
        issues.push({ severity: 'error', code: j.code, message: j.message, site: j.site, fix: j.hint ?? (j.code === 'E_FONT' ? 'check the font family name' : undefined) });
      } finally {
        await s?.close();
      }
    }
  }
  const order = { error: 0, warning: 1, hint: 2 };
  issues.sort((a, b) => order[a.severity] - order[b.severity]);
  return {
    file: abs, ok: !issues.some((i) => i.severity === 'error'),
    errors: issues.filter((i) => i.severity === 'error').length,
    warnings: issues.filter((i) => i.severity === 'warning').length,
    hints: issues.filter((i) => i.severity === 'hint').length,
    issues,
  };
}

export type { Layer };
