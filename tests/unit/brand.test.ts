import { describe, it, expect } from 'vitest';
import { brand, fitMark } from '../../styles/brand.ts';
import { contrastRatio, parseColor, parseSvgPath, pathBounds } from '../../src/index.ts';

const cr = (a: string, b: string) => contrastRatio(parseColor(a), parseColor(b));

describe('brand kit', () => {
  for (const [primary, bg] of [['#ff5a1f', '#0d0f14'], ['#ffe600', '#ffffff'], ['#1a1a1a', '#f7f4ee'], ['#00a3ff', undefined]] as const) {
    it(`derives a legible palette for ${primary} on ${bg ?? 'mood default'}`, () => {
      const b = brand({ name: 'X', colors: { primary, background: bg }, mood: 'corporate' });
      for (const P of [b.palette, b.invert]) {
        expect(P.accent).toBe(primary);
        expect(cr(P.text, P.bg)).toBeGreaterThanOrEqual(7);
        expect(cr(P.muted, P.bg)).toBeGreaterThanOrEqual(4.5);
        expect(cr(P.onAccent, P.accent)).toBeGreaterThanOrEqual(3);
        for (const s of P.series) expect(cr(s, P.bg)).toBeGreaterThanOrEqual(2.9);
      }
      if (bg) expect(b.palette.bg).toBe(bg);
    });
  }
  it('keeps given colours and fonts, records font files', () => {
    const b = brand({ name: 'Y', colors: { primary: '#ff0066', text: '#eeeeee', background: '#000000' }, fonts: { display: { family: 'Brand Sans', src: 'fonts/brand.woff2' }, text: 'Inter' } });
    expect(b.palette.text).toBe('#eeeeee');
    expect(b.fonts.display).toBe('Brand Sans');
    expect(b.brand.fontFiles).toEqual([{ family: 'Brand Sans', src: 'fonts/brand.woff2' }]);
  });
  it('fits any logo path into the 200 box, centred', () => {
    const d = fitMark('M1000 1000 L3000 1000 L3000 2000 Z');
    const bb = pathBounds(parseSvgPath(d));
    expect(Math.max(bb.w, bb.h)).toBeCloseTo(180, 3);
    expect(bb.x + bb.w / 2).toBeCloseTo(0, 3);
    expect(bb.y + bb.h / 2).toBeCloseTo(0, 3);
  });
  it('fails loudly without a primary colour', () => {
    expect(() => brand({ name: 'Z' } as any)).toThrow(/primary/);
  });
});
