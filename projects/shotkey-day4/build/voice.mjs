// Generates each narration line with Kokoro (af_heart), then lays them end to end with the scripted gaps.
// Writes assets/voice.wav and build/lines.json (start/end of every line, in seconds).
import { KokoroTTS } from '../../../.kinesis-cache/vid/tts/node_modules/kokoro-js/dist/kokoro.js';
import { readFileSync, writeFileSync } from 'node:fs';
const script = JSON.parse(readFileSync(new URL('../script.json', import.meta.url)));
const tts = await KokoroTTS.from_pretrained('onnx-community/Kokoro-82M-v1.0-ONNX', { dtype: 'fp32', device: 'cpu' });
const SR = 24000, lead = 0.4, parts = [], lines = [];
let t = lead;
for (const l of script) {
  const segs = l.parts ?? [[l.text, 0]], start = t, marks = [];
  for (const [text, gap] of segs) {
    const a = await tts.generate(text, { voice: 'af_heart', speed: l.speed ?? 1.1 });
    let x = a.audio; // trim silence the model pads around each line
    let s = 0, e = x.length; const th = 0.01;
    while (s < e && Math.abs(x[s]) < th) s++; while (e > s && Math.abs(x[e - 1]) < th) e--;
    x = x.slice(Math.max(0, s - 240), Math.min(x.length, e + 480));
    marks.push({ text, start: +t.toFixed(3), end: +(t + x.length / SR).toFixed(3) });
    parts.push({ at: Math.round(t * SR), x });
    t += x.length / SR + gap;
  }
  lines.push({ id: l.id, text: l.text, start: +start.toFixed(3), end: marks[marks.length - 1].end, ...(l.parts ? { parts: marks } : {}) });
  t = lines[lines.length - 1].end + l.gap;
}
const total = Math.ceil((t + 0.2) * SR), out = new Float32Array(total);
for (const p of parts) out.set(p.x, p.at);
const buf = Buffer.alloc(44 + total * 2), v = new DataView(buf.buffer);
buf.write('RIFF', 0); v.setUint32(4, 36 + total * 2, true); buf.write('WAVEfmt ', 8); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
v.setUint32(24, SR, true); v.setUint32(28, SR * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); buf.write('data', 36); v.setUint32(40, total * 2, true);
for (let i = 0; i < total; i++) v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, out[i] * 1.15)) * 32767, true);
writeFileSync(new URL('../assets/voice.wav', import.meta.url), buf);
writeFileSync(new URL('./lines.json', import.meta.url), JSON.stringify(lines, null, 1));
console.log(`voice ${t.toFixed(2)}s, ${lines.length} lines`);
