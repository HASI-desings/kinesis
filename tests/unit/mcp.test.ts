import { describe, it, expect } from 'vitest';
import { safePath, buildServer } from '../../node/mcp.ts';

describe('mcp server', () => {
  it('keeps every path inside the project root', () => {
    expect(safePath('scenes/a.ts', '/proj')).toBe('/proj/scenes/a.ts');
    expect(safePath('/proj/out/x.png', '/proj')).toBe('/proj/out/x.png');
    for (const bad of ['../etc/passwd', '/etc/passwd', 'scenes/../../x', '/projector/x']) expect(() => safePath(bad, '/proj')).toThrow(/outside the project/);
  });
  it('registers the seven tools', () => {
    const s: any = buildServer();
    const names = Object.keys(s._registeredTools ?? {});
    expect(names.sort()).toEqual(['contact_sheet', 'create_scene', 'inspect', 'lint', 'list_presets', 'render_still', 'render_video']);
  });
});
