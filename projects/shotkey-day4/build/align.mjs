// Script words (correct spelling) + Whisper word timings → build/words-aligned.json
// Each line's words are spread over the Whisper words that fall inside that line's [start,end].
import { readFileSync, writeFileSync } from 'node:fs';
const lines = JSON.parse(readFileSync(new URL('./lines.json', import.meta.url)));
const wh = JSON.parse(readFileSync(new URL('./words.json', import.meta.url))).words;
const norm = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, '').replace(/^four$/, '4').replace(/^one$/, '1').replace(/^twelve$/, '12');
const out = [];
for (const l of lines) {
  if (l.parts) { l.parts.forEach((p, i) => out.push({ line: l.id, i, text: p.text, start: p.start, end: p.end })); continue; }
  const sw = l.text.split(/\s+/);
  const ww = wh.filter((w) => w.start >= l.start - 0.15 && w.start < l.end + 0.05);
  // greedy match by normalised text; unmatched script words get interpolated times
  const times = sw.map(() => null); let j = 0;
  sw.forEach((w, i) => {
    for (let k = j; k < Math.min(ww.length, j + 3); k++) {
      const a = norm(w), b = norm(ww[k].text);
      if (a && b && (a === b || a.startsWith(b) || b.startsWith(a))) { times[i] = [ww[k].start, ww[k].end]; j = k + 1; break; }
    }
  });
  for (let i = 0; i < sw.length; i++) if (!times[i]) {
    let p = i - 1; while (p >= 0 && !times[p]) p--;
    let n = i + 1; while (n < sw.length && !times[n]) n++;
    const a = p >= 0 ? times[p][1] : l.start, b = n < sw.length ? times[n][0] : l.end;
    const gaps = n - p - 1, k = i - p;
    times[i] = [a + (b - a) * (k - 1) / gaps, a + (b - a) * k / gaps];
  }
  sw.forEach((w, i) => out.push({ line: l.id, i, text: w, start: +times[i][0].toFixed(3), end: +Math.max(times[i][0] + 0.08, times[i][1]).toFixed(3) }));
}
writeFileSync(new URL('./words-aligned.json', import.meta.url), JSON.stringify(out));
console.log(out.length, 'words');
for (const id of ['name', 'guess', 'cta']) console.log(out.filter((w) => w.line === id).map((w) => `${w.text}@${w.start}`).join(' '));
