/**
 * `kinesis new <name> [--preset logoDraw] [--style luxury] [--format 9:16] [--dir scenes]`
 * Writes a ready-to-lint scene. With a preset, it is that preset's example (restyled / reformatted);
 * without one, a small hand-written starter that shows the idioms an agent should copy.
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { PRESETS, presetExample } from '../presets/index.ts';
import { STYLES } from '../styles/index.ts';
import { editDistance } from '../src/core/easing.ts';

function suggest(word: string, names: string[]) {
  const best = names.map((n) => [n, editDistance(word.toLowerCase(), n.toLowerCase())] as const).sort((a, b) => a[1] - b[1]).filter((x) => x[1] <= 3).slice(0, 2);
  return best.length ? `Did you mean ${best.map((b) => `'${b[0]}'`).join(' or ')}? ` : '';
}

export interface ScaffoldOptions { preset?: string; style?: string; format?: string; dir?: string; force?: boolean }

const FORMATS = ['16:9', '9:16', '1:1', '4:5'];

function fail(code: string, message: string, fix: string): never {
  throw Object.assign(new Error(message), { code, hint: fix });
}

export function scaffold(name: string, o: ScaffoldOptions = {}) {
  const slug = name.replace(/\.ts$/, '').replace(/[^a-zA-Z0-9_-]+/g, '-');
  const format = o.format ?? '16:9';
  if (!FORMATS.includes(format)) fail('E_FORMAT', `Unknown format "${format}"`, `Use one of ${FORMATS.join(', ')}`);
  if (o.style && !(o.style in STYLES)) {
    fail('E_STYLE', `Unknown style "${o.style}"`, `${suggest(o.style, Object.keys(STYLES))}Styles: ${Object.keys(STYLES).join(', ')}`);
  }
  const dir = resolve(o.dir ?? 'scenes');
  const file = join(dir, `${slug}.ts`);
  if (existsSync(file) && !o.force) fail('E_EXISTS', `${file} already exists`, 'Pick another name or pass --force');

  let src: string;
  if (o.preset) {
    const p = PRESETS.find((x) => x.name === o.preset);
    if (!p) {
      const names = PRESETS.map((x) => x.name);
      fail('E_PRESET', `Unknown preset "${o.preset}"`, `${suggest(o.preset, names)}Run \`kinesis presets\` to list all ${names.length}.`);
    }
    const info = o.style ? { ...p, style: o.style, call: p.call.replace(/style: '[a-z]+'/g, `style: '${o.style}'`) } : p;
    src = presetExample(info, format);
  } else {
    src = starter(o.style ?? 'editorial', format);
  }
  mkdirSync(dir, { recursive: true });
  writeFileSync(file, src);
  return { file, preset: o.preset ?? null, style: o.style ?? null, format };
}

/** A starter that shows: style tokens, c.unit sizing, seq timing, a text animator, an exit, and a marker. */
function starter(mood: string, format: string) {
  return `import { comp, key, rect, fx, reveal } from 'kinesis';
import { style } from 'kinesis/styles';

const S = style('${mood}');
const sec = (n: number) => \`\${n}s\`; // style motion tokens are in seconds

export default comp({ format: '${format}', fps: 30, duration: '5s', background: S.palette.bg }, (c) => {
  const u = c.unit; // 1u = 1px at 1080p; size everything with it so 9:16 / 4:5 still read
  const W = c.width, H = c.height;

  // 1 · an accent rule draws on from the centre
  c.shape({
    name: 'rule', position: [W / 2, H / 2 + 90 * u],
    shapes: [rect({ size: [360 * u, 4 * u], fill: S.palette.accent })],
    scale: key([[0, [0, 1]], ['0.7s', [1, 1], S.motion.enter]]),
  });

  // 2 · the title reveals word by word, in the style's display face and motion personality
  c.text('Start here', {
    name: 'title', position: [W / 2, H / 2], anchor: 'center',
    font: S.fonts.display, weight: S.weights.display, size: 140 * u, color: S.palette.text,
    animators: [reveal({ by: 'word', start: '0.2s', each: sec(S.motion.each * 3), duration: sec(S.motion.duration), ease: S.motion.enter, from: { opacity: 0, y: 60 * u } })],
  });

  // 3 · supporting line fades in after the title has landed
  c.text('Edit me · then kinesis lint · kinesis contact', {
    name: 'subtitle', position: [W / 2, H / 2 + 150 * u], anchor: 'center',
    font: S.fonts.text, weight: S.weights.text, size: 40 * u, color: S.palette.muted,
    opacity: key([['0.8s', 0], ['1.3s', 1, 'easeOutCubic']]),
  });

  // 4 · finishing pass + a marker the tools can seek to (kinesis still scene.ts --frame hold)
  c.adjustment({ name: 'finish', effects: [fx.vignette({ amount: 0.35 })] });
  c.marker('hold', '3s');
});
`;
}
