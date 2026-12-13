import { Session } from '../node/session.ts';
for (const f of ['tests/scenes/empty.ts', 'tests/scenes/smoke.ts']) {
  for (const scale of [0.5, 1]) {
    const s = await Session.open(f, { scale });
    await s.capture(0);
    let t = performance.now();
    for (let i = 0; i < 20; i++) await s.capture(i);
    const cap = (performance.now() - t) / 20;
    t = performance.now();
    for (let i = 0; i < 20; i++) await s.pages[0].evaluate((f) => (window as any).__kinesis.seek(f), i);
    const seek = (performance.now() - t) / 20;
    t = performance.now();
    for (let i = 0; i < 20; i++) await s.pages[0].evaluate(() => 1);
    const rt = (performance.now() - t) / 20;
    console.log(f, scale, 'capture', cap.toFixed(1), 'ms  seek(render+present)', seek.toFixed(1), 'ms  roundtrip', rt.toFixed(1));
    await s.close();
  }
}
