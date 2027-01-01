/**
 * MCP server: KINESIS as tools for Claude Desktop, Claude Code and any MCP client.
 *
 *   claude mcp add kinesis -- node /path/to/kinesis/bin/kinesis.mjs mcp     (run from your project folder)
 *   Claude Desktop: { "command": "node", "args": [".../bin/kinesis.mjs", "mcp"], "env": { "KINESIS_ROOT": "/your/project" } }
 *
 * Seven tools cover the whole agent loop — write → look → check → ship:
 *   create_scene   write a scene file (your code, or a preset/style scaffold) and lint it
 *   render_still   one frame, returned as an image the model can see
 *   contact_sheet  the motion over time as one image (timestamps, frame numbers, markers)
 *   lint           layout / contrast / timing / determinism findings with fixes
 *   inspect        computed bounds, opacity, transforms and text of every layer at a frame
 *   render_video   MP4 / ProRes 4444 / WebM alpha / GIF / PNG sequence (+ mixed audio)
 *   list_presets   the catalogue: presets, styles, effects, transitions, 3D materials
 *
 * Every path is resolved inside the server's working directory; anything outside is refused.
 * Errors come back as { error: { code, message, site, hint } } with isError set, so the model can
 * fix its scene and retry.
 */
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { resolve, relative, dirname, isAbsolute, join } from 'node:path';
import { asJsonError } from '../src/core/errors.ts';

const ROOT = resolve(process.env.KINESIS_ROOT ?? process.cwd());
const VERSION = '0.2.0';

/** Resolve a user path inside ROOT; refuse escapes (../, absolute paths elsewhere, symlinks are not followed here). */
export function safePath(p: string, root = ROOT): string {
  const abs = isAbsolute(p) ? resolve(p) : resolve(root, p);
  const rel = relative(root, abs);
  if (rel.startsWith('..') || isAbsolute(rel)) throw Object.assign(new Error(`Path "${p}" is outside the project folder`), { code: 'E_PATH', hint: `Use a path inside ${root}` });
  return abs;
}

type Content = { type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string };
const text = (o: unknown): Content => ({ type: 'text', text: typeof o === 'string' ? o : JSON.stringify(o, null, 1) });
const image = (file: string): Content => ({ type: 'image', data: readFileSync(file).toString('base64'), mimeType: 'image/png' });

async function guard(fn: () => Promise<Content[]>) {
  try {
    return { content: await fn() };
  } catch (e) {
    return { content: [text({ error: asJsonError(e) })], isError: true };
  }
}

const frameArg = z.union([z.number(), z.string()]).describe("frame number, '1.5s', or a marker name");
const sessionArgs = {
  format: z.enum(['16:9', '9:16', '1:1', '4:5']).optional().describe('re-flow the scene for another aspect ratio'),
  scale: z.number().min(0.05).max(4).optional().describe('render scale (0.5 = half resolution)'),
};

export function buildServer() {
  const server = new McpServer({ name: 'kinesis', version: VERSION }, {
    instructions: [
      'KINESIS renders motion graphics from TypeScript scene files (After Effects concepts as code).',
      'Loop: create_scene → contact_sheet (see the motion) → lint (fix every error) → render_still for detail → render_video.',
      'Scenes: `import { comp, key, fx, mesh } from "kinesis"; export default comp({ width, height, fps, duration }, (c) => { ... })`.',
      'Call list_presets first to discover presets, styles, effects, transitions and 3D materials.',
    ].join('\n'),
  });

  server.registerTool('create_scene', {
    title: 'Create scene',
    description: 'Write a KINESIS scene file. Pass `code` (a full TypeScript scene) or scaffold from a `preset`/`style`. Returns the path and a lint report.',
    inputSchema: {
      name: z.string().describe('file name without extension, e.g. "launch-teaser"'),
      code: z.string().optional().describe('complete scene source (default export comp(...))'),
      preset: z.string().optional().describe('scaffold from a preset (see list_presets)'),
      style: z.string().optional().describe('palette/typography style, e.g. luxury, editorial, tech'),
      format: z.enum(['16:9', '9:16', '1:1', '4:5']).optional(),
      dir: z.string().optional().describe('folder for the scene (default "scenes")'),
      overwrite: z.boolean().optional(),
    },
  }, (a) => guard(async () => {
    const dir = safePath(a.dir ?? 'scenes');
    let file: string;
    if (a.code) {
      if (!/export\s+default/.test(a.code)) throw Object.assign(new Error('Scene code must `export default comp(...)`'), { code: 'E_SCENE', hint: "export default comp({ width: 1920, height: 1080, fps: 30, duration: '5s' }, (c) => { ... })" });
      file = safePath(join(dir, `${a.name.replace(/\.ts$/, '').replace(/[^a-zA-Z0-9_-]+/g, '-')}.ts`));
      if (existsSync(file) && !a.overwrite) throw Object.assign(new Error(`${relative(ROOT, file)} already exists`), { code: 'E_EXISTS', hint: 'pass overwrite: true' });
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, a.code);
    } else {
      const { scaffold } = await import('./scaffold.ts');
      file = scaffold(a.name, { preset: a.preset, style: a.style, format: a.format, dir, force: !!a.overwrite }).file;
    }
    const { lint } = await import('./lint.ts');
    const report = await lint(file, { fast: true });
    return [text({ file: relative(ROOT, file), lint: { errors: report.errors, warnings: report.warnings, issues: report.issues } })];
  }));

  server.registerTool('render_still', {
    title: 'Render still',
    description: 'Render one frame of a scene to PNG and return it as an image.',
    inputSchema: { scene: z.string(), frame: frameArg.optional(), out: z.string().optional(), ...sessionArgs },
  }, (a) => guard(async () => {
    const { renderStill } = await import('./render.ts');
    const out = safePath(a.out ?? 'out/still.png');
    const r = await renderStill(safePath(a.scene), a.frame ?? 0, out, { format: a.format, scale: a.scale ?? 0.5 });
    return [image(r.out), text({ ...r, out: relative(ROOT, r.out) })];
  }));

  server.registerTool('contact_sheet', {
    title: 'Contact sheet',
    description: 'One image showing the animation over time: a grid of frames labelled with time, frame number and markers. Use it to judge motion, pacing and layout.',
    inputSchema: {
      scene: z.string(), count: z.number().int().min(2).max(60).optional(), every: z.union([z.number(), z.string()]).optional().describe("spacing, e.g. 10 (frames) or '0.5s'"),
      from: frameArg.optional(), to: frameArg.optional(), out: z.string().optional(), format: sessionArgs.format,
    },
  }, (a) => guard(async () => {
    const { contactSheet } = await import('./contact.ts');
    const out = safePath(a.out ?? 'out/contact.png');
    const r = await contactSheet(safePath(a.scene), { out, count: a.count ?? 12, every: a.every, from: a.from, to: a.to, format: a.format });
    return [image(r.out), text({ out: relative(ROOT, r.out), frames: r.frames, consoleErrors: r.consoleErrors })];
  }));

  server.registerTool('lint', {
    title: 'Lint scene',
    description: 'Check a scene for off-frame or overlapping text, low contrast, unreadable timing, dead air, non-determinism and more. Each issue has a code, a site (file:line) and a fix.',
    inputSchema: { scene: z.string(), format: sessionArgs.format, fast: z.boolean().optional() },
  }, (a) => guard(async () => {
    const { lint } = await import('./lint.ts');
    const r = await lint(safePath(a.scene), { format: a.format, fast: a.fast });
    return [text({ ...r, file: relative(ROOT, r.file ?? a.scene) })];
  }));

  server.registerTool('inspect', {
    title: 'Inspect frame',
    description: 'Computed state of every layer at a frame: bounds, opacity, transform, text and font size.',
    inputSchema: { scene: z.string(), frame: frameArg.optional(), format: sessionArgs.format },
  }, (a) => guard(async () => {
    const { inspect } = await import('./inspect.ts');
    return [text(await inspect(safePath(a.scene), a.frame ?? 0, { format: a.format }))];
  }));

  server.registerTool('render_video', {
    title: 'Render video',
    description: 'Render the scene. Output type comes from the extension: .mp4 (H.264), .mov (ProRes 4444 + alpha), .webm (VP9 + alpha), .gif, or a folder/ or %05d.png for a PNG sequence. Audio tracks are mixed in.',
    inputSchema: {
      scene: z.string(), out: z.string().optional(), quality: z.enum(['draft', 'high']).optional(),
      from: frameArg.optional(), to: frameArg.optional(), workers: z.number().int().min(1).max(16).optional(), transparent: z.boolean().optional(), ...sessionArgs,
    },
  }, (a) => guard(async () => {
    const { renderVideo } = await import('./render.ts');
    const out = safePath(a.out ?? 'out/render.mp4');
    const r = await renderVideo(safePath(a.scene), { out, quality: a.quality ?? 'high', from: a.from as any, to: a.to as any, workers: a.workers, transparent: a.transparent, format: a.format, scale: a.scale });
    return [text({ ...r, out: relative(ROOT, r.out) })];
  }));

  server.registerTool('list_presets', {
    title: 'List presets & catalogue',
    description: 'Presets (ready-made animations), styles (palettes + fonts), effects, transitions and 3D materials/environments, with usage examples.',
    inputSchema: { category: z.enum(['all', 'presets', 'styles', 'effects', 'transitions', 'materials']).optional() },
  }, (a) => guard(async () => {
    const cat = a.category ?? 'all';
    const out: Record<string, unknown> = {};
    if (cat === 'all' || cat === 'presets') {
      const { listPresets } = await import('../presets/index.ts');
      out.presets = listPresets().map((p: any) => ({ name: p.name, category: p.category, description: p.description, seconds: p.seconds, example: p.example }));
    }
    if (cat === 'all' || cat === 'styles') {
      const { listStyles } = await import('../styles/index.ts');
      out.styles = listStyles();
    }
    if (cat === 'all' || cat === 'effects') {
      const { fx } = await import('../src/core/effects.ts');
      out.effects = Object.keys(fx);
      out.effectsUsage = "c.text('HI', { effects: [fx.glow({ radius: 20 }), fx.bloom({ threshold: 0.7 })] })";
    }
    if (cat === 'all' || cat === 'transitions') {
      const { TRANSITIONS } = await import('../src/core/timeline.ts');
      out.transitions = TRANSITIONS;
      out.transitionsUsage = "c.sequence([{ src: 'a.mp4', duration: '2s' }, { src: 'b.png', duration: '2s', transition: { type: 'whip', duration: '0.4s' } }])";
    }
    if (cat === 'all' || cat === 'materials') {
      const { MATERIALS } = await import('../src/core/mesh.ts');
      out.materials = Object.keys(MATERIALS);
      out.environments = ['studio', 'sunset', 'neon', 'night', 'white'];
      out.materialsUsage = "c.scene3d({ objects: [{ geometry: mesh.text('HELLO', { depth: 60, bevel: 8 }), material: 'chrome' }], floor: { y: 200, reflection: 0.3 } })";
    }
    return [text(out)];
  }));

  return server;
}

export async function runMcp() {
  process.chdir(ROOT); // caches, default outputs and relative scene imports all live in the project
  const server = buildServer();
  await server.connect(new StdioServerTransport());
  // keep the process alive; the transport ends it when the client disconnects
  await new Promise<void>((res) => process.stdin.on('close', () => res()));
}
