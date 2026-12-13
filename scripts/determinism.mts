import { Session } from '../node/session.ts';
import { createHash } from 'node:crypto';
const file = process.argv[2] ?? 'tests/scenes/smoke.ts';
const target = Number(process.argv[3] ?? 60);
const h = (b: Buffer) => createHash('sha1').update(b).digest('hex').slice(0, 12);
const a = await Session.open(file, { scale: 0.5 });
const alone = h(await a.capture(target));
await a.close();
const b = await Session.open(file, { scale: 0.5 });
let seq = '';
for (let f = 0; f <= target; f++) { const px = await b.capture(f); if (f === target) seq = h(px); }
await b.close();
console.log(JSON.stringify({ file, target, alone, seq, identical: alone === seq }));
if (alone !== seq) process.exit(1);
