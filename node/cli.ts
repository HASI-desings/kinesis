/**
 * kinesis CLI. Every command prints a short human summary, or with --json a single JSON object.
 * Errors are always machine-readable: { error: { code, message, site: "file:line", hint } }.
 */
import { asJsonError } from '../src/core/errors.ts';

const HELP = `kinesis — agent-native motion graphics

Usage: kinesis <command> <scene.ts> [options]

Look:
  still   <scene> --frame 90|'1.5s'|marker --out f.png      render one frame
  contact <scene> [--every 10f|0.5s] [--count 24] --out sheet.png   contact sheet with timestamps
  strip   <scene> [--layer name] --from 0 --to 30 --out strip.png   dense filmstrip (cropped to a layer)
  graph   <scene> --layer logo --prop position --out g.png  value + speed curves of a property
  inspect <scene> --frame 90 [--json]                       computed bounds/opacity/transforms per layer

Check:
  lint    <scene> [--json] [--dead 2s]                      layout, contrast, timing, determinism checks

Make:
  render  <scene> --out final.mp4 [--quality draft|high|social] [--loudness -14] [--workers 4] [--format 9:16]
          .mp4 (H.264) · .mov (ProRes 4444 + alpha) · .webm (VP9 + alpha) · .gif · dir/ or %05d.png (PNG sequence)
  preview <scene> [--port 5173]                             live player with scrubber + hot reload
  new     <name> [--preset title-card] [--style luxury]     scaffold a scene file
  transcribe <audio|video> [--out subs.srt|.vtt|.json] [--words 3] [--language en]   auto captions (Whisper)

Library:
  presets [--json]          list presets          styles [--json]   list palettes + font pairings
  mcp                       run the MCP server (stdio) for Claude Desktop / other agents

Common options: --format 16:9|9:16|1:1|4:5  --scale 0.5  --json  --workers N  --transparent  --no-motion-blur
`;

export function parseArgs(argv: string[]) {
  const pos: string[] = [];
  const flags: Record<string, any> = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const [k, v] = a.slice(2).split('=');
      const key = k.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
      if (v !== undefined) flags[key] = v;
      else if (i + 1 < argv.length && !argv[i + 1].startsWith('--')) flags[key] = argv[++i];
      else flags[key] = true;
    } else pos.push(a);
  }
  return { pos, flags };
}

const num = (v: any) => (v == null || v === true ? undefined : /^-?\d+(\.\d+)?$/.test(String(v)) ? Number(v) : v);

function sessionOpts(f: Record<string, any>) {
  return {
    format: f.format, scale: f.scale != null ? Number(f.scale) : undefined, workers: f.workers ? Number(f.workers) : undefined,
    transparent: f.transparent ? true : undefined, noMotionBlur: f.noMotionBlur ? true : undefined,
    width: f.width ? Number(f.width) : undefined, height: f.height ? Number(f.height) : undefined,
  };
}

export async function main(argv = process.argv.slice(2)) {
  const { pos, flags } = parseArgs(argv);
  const [cmd, scene] = pos;
  const json = !!flags.json;
  const print = (human: string, data: any) => {
    if (json) process.stdout.write(JSON.stringify(data, null, 1) + '\n');
    else process.stdout.write(human + '\n');
  };
  const need = () => {
    if (!scene) throw Object.assign(new Error(`"${cmd}" needs a scene file`), { code: 'E_USAGE', hint: `kinesis ${cmd} path/to/scene.ts` });
    return scene;
  };
  try {
    switch (cmd) {
      case undefined: case 'help': case '--help': process.stdout.write(HELP); return;
      case 'still': {
        const { renderStill } = await import('./render.ts');
        const out = flags.out ?? 'out/still.png';
        const r = await renderStill(need(), num(flags.frame) ?? 0, out, sessionOpts(flags));
        print(`✓ ${r.out}  (frame ${r.frame}, ${r.time}s, ${r.width}×${r.height})${warn(r.consoleErrors)}`, r);
        return;
      }
      case 'contact': {
        const { contactSheet } = await import('./contact.ts');
        const r = await contactSheet(need(), { ...sessionOpts(flags), out: flags.out ?? 'out/contact.png', every: num(flags.every), count: flags.count ? Number(flags.count) : undefined, cols: flags.cols ? Number(flags.cols) : undefined, thumb: flags.thumb ? Number(flags.thumb) : undefined, from: num(flags.from), to: num(flags.to) });
        print(`✓ ${r.out}  (${r.frames.length} frames) — open this image and critique the motion${warn(r.consoleErrors)}`, r);
        return;
      }
      case 'strip': {
        const { filmstrip } = await import('./contact.ts');
        const r = await filmstrip(need(), { ...sessionOpts(flags), out: flags.out ?? 'out/strip.png', layer: flags.layer, from: num(flags.from), to: num(flags.to), every: num(flags.every), thumb: flags.thumb ? Number(flags.thumb) : undefined });
        print(`✓ ${r.out}  (${r.frames.length} frames)${warn(r.consoleErrors)}`, r);
        return;
      }
      case 'graph': {
        const { graph } = await import('./graph.ts');
        const r = await graph(need(), { layer: flags.layer, prop: flags.prop ?? 'position', out: flags.out ?? 'out/graph.png', from: num(flags.from), to: num(flags.to), format: flags.format });
        print(`✓ ${r.out}  (${r.channels} channel(s), peak speed ${r.peakSpeed} units/s at ${r.peakAt}s)`, r);
        return;
      }
      case 'inspect': {
        const { inspect } = await import('./inspect.ts');
        const r = await inspect(need(), num(flags.frame) ?? 0, sessionOpts(flags));
        if (json) print('', r);
        else print(r.layers.map((l: any) => `${l.visible ? '●' : '○'} ${l.name.padEnd(18)} ${l.type.padEnd(9)} bounds=${l.bounds ? l.bounds.map(Math.round).join(',') : '-'} opacity=${l.opacity}${l.text ? ` text="${l.text.slice(0, 30)}" ${l.fontSize}px` : ''}`).join('\n'), r);
        return;
      }
      case 'lint': {
        const { lint } = await import('./lint.ts');
        const r = await lint(need(), { ...sessionOpts(flags), dead: num(flags.dead), fast: !!flags.fast });
        if (json) print('', r);
        else print(formatLint(r), r);
        if (r.errors > 0) process.exitCode = 1;
        return;
      }
      case 'render': {
        const { renderVideo } = await import('./render.ts');
        const out = flags.out ?? 'out/render.mp4';
        let last = 0;
        const r = await renderVideo(need(), {
          ...sessionOpts(flags), out, quality: flags.quality ?? 'high', fps: flags.fps ? Number(flags.fps) : undefined, from: num(flags.from), to: num(flags.to), codec: flags.codec,
          crf: flags.crf ? Number(flags.crf) : undefined, loudness: flags.loudness != null ? Number(flags.loudness) : undefined,
          onProgress: json ? undefined : (d, t) => { const p = Math.floor((d / t) * 20); if (p !== last || d === t) { last = p; process.stderr.write(`\r  rendering ${'█'.repeat(p)}${'░'.repeat(20 - p)} ${d}/${t}`); } },
        });
        if (!json) process.stderr.write('\n');
        print(`✓ ${r.out}  ${r.width}×${r.height} ${r.fps}fps ${r.frames} frames, ${r.codec}${r.audio ? ' + audio' : ''} in ${r.seconds}s (${r.fpsRendered} fps)${warn(r.consoleErrors)}`, r);
        return;
      }
      case 'preview': {
        const { preview } = await import('./preview.ts');
        const p = await preview(need(), { port: flags.port ? Number(flags.port) : 4173, format: flags.format, scale: num(flags.scale), open: !flags.noOpen });
        console.log(`▶ preview  ${p.url}\n  hot reload on · space play · ←/→ step · Ctrl+C to stop`);
        await new Promise(() => {});
        return;
      }
      case 'new': {
        const { scaffold } = await import('./scaffold.ts');
        const r = scaffold(scene ?? 'my-scene', { preset: flags.preset, style: flags.style, format: flags.format, dir: flags.dir, force: !!flags.force });
        print(`✓ created ${r.file}\n  next: kinesis lint ${r.file} && kinesis contact ${r.file} --out out/contact.png`, r);
        return;
      }
      case 'presets': {
        const { listPresets } = await import('../presets/index.ts');
        const p = listPresets();
        print(p.map((x) => `${x.name.padEnd(22)} ${x.category.padEnd(11)} ${x.description}`).join('\n'), p);
        return;
      }
      case 'styles': {
        const { listStyles } = await import('../styles/index.ts');
        const p = listStyles();
        print(p.map((x) => `${x.name.padEnd(14)} ${x.mood.padEnd(40)} ${x.fonts.display} / ${x.fonts.text}`).join('\n'), p);
        return;
      }
      case 'transcribe': {
        const { transcribe } = await import('./transcribe.ts');
        const r = await transcribe(need(), { out: flags.out, model: flags.model, language: flags.language, words: flags.words ? Number(flags.words) : undefined, engine: flags.engine });
        print(`✓ ${r.out}  (${r.cues} captions via ${r.engine})\n  use: c.captions(parseSubtitles(subs), { words: 3 })  — import subs from './${r.out.split('/').pop()}'`, r);
        return;
      }
      case 'mcp': {
        const { runMcp } = await import('./mcp.ts');
        await runMcp();
        return;
      }
      case 'showcase': {
        const { showcase } = await import('./showcase.ts');
        await showcase(flags);
        return;
      }
      default:
        throw Object.assign(new Error(`Unknown command "${cmd}"`), { code: 'E_USAGE', hint: 'Run `kinesis help`' });
    }
  } catch (e) {
    const err = asJsonError(e);
    if (json) process.stdout.write(JSON.stringify({ error: err }, null, 1) + '\n');
    else {
      process.stderr.write(`\n✗ ${err.code}: ${err.message}\n${err.site ? `  at ${err.site}\n` : ''}${err.hint ? `  fix: ${err.hint}\n` : ''}`);
      if (process.env.KINESIS_DEBUG) console.error(e);
    }
    process.exitCode = 1;
  }
}

function warn(errs?: string[]) {
  return errs && errs.length ? `\n  ⚠ browser console: ${errs.join(' | ').slice(0, 300)}` : '';
}

function formatLint(r: any) {
  const lines = [`${r.errors ? '✗' : '✓'} ${r.file}: ${r.errors} error(s), ${r.warnings} warning(s), ${r.hints} hint(s)`];
  for (const i of r.issues) lines.push(`  ${i.severity === 'error' ? '✗' : i.severity === 'warning' ? '⚠' : '·'} [${i.code}] ${i.message}${i.site ? `\n      at ${i.site}` : ''}${i.fix ? `\n      fix: ${i.fix}` : ''}`);
  return lines.join('\n');
}
