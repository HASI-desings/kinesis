/**
 * Machine-readable errors. Every error an agent can hit carries:
 *   code    stable identifier (E_TIME, E_ASSET, ...)
 *   site    "file:line" of the user's code that caused it (when known)
 *   hint    a concrete suggested fix
 */
export class KinesisError extends Error {
  code: string;
  site?: string;
  hint?: string;
  constructor(code: string, message: string, opts: { site?: string; hint?: string } = {}) {
    super(message);
    this.code = code;
    this.site = opts.site;
    this.hint = opts.hint;
  }
  toJSON() {
    return { code: this.code, message: this.message, site: this.site, hint: this.hint };
  }
}

export function asJsonError(e: unknown): { code: string; message: string; site?: string; hint?: string; stack?: string } {
  if (e instanceof KinesisError) return e.toJSON();
  const err = e as any;
  const site = err?.site ?? siteFromStack(err?.stack);
  return {
    code: err?.code ?? 'E_INTERNAL',
    message: String(err?.message ?? err),
    site,
    hint: err?.hint ?? hintFor(String(err?.message ?? '')),
  };
}

function siteFromStack(stack?: string): string | undefined {
  if (!stack) return;
  for (const l of stack.split('\n').slice(1)) {
    if (/node_modules|\/src\/|\/node\/|\/runtime\/|node:/.test(l)) continue;
    const m = /\(?((?:file:\/\/)?[^()\s]+\.(?:ts|js|mjs)):(\d+):\d+\)?/.exec(l);
    if (m) return `${m[1].replace('file://', '')}:${m[2]}`;
  }
}

function hintFor(msg: string): string | undefined {
  if (/is not a function/.test(msg)) return 'Check the API cheat sheet in CLAUDE.md for the correct helper name.';
  if (/Cannot read properties of undefined/.test(msg)) return 'A layer, preset option or asset is undefined — check spelling and that it was created before use.';
}
