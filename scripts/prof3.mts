import { Session } from '../node/session.ts';
import { chromium } from 'playwright';
const s = await Session.open('tests/scenes/empty.ts', { scale: 1 });
const page = s.pages[0];
const W = 1920, H = 1080;
await page.evaluate(([W, H]) => { (window as any).px = new Uint8Array(W * H * 4).map((_, i) => i % 251); }, [W, H]);
let t = performance.now();
for (let i = 0; i < 3; i++) await page.evaluate(() => { const u8 = (window as any).px; let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); });
console.log('evaluate base64', ((performance.now() - t) / 3).toFixed(1));
t = performance.now();
for (let i = 0; i < 3; i++) await page.evaluate(async () => { const b = new Blob([(window as any).px]); const r = new FileReader(); return await new Promise((res) => { r.onload = () => res((r.result as string).length); r.readAsDataURL(b); }); });
console.log('dataurl only', ((performance.now() - t) / 3).toFixed(1));
t = performance.now();
for (let i = 0; i < 3; i++) await page.evaluate(async () => { await fetch('/frame/x', { method: 'POST', body: new Blob([(window as any).px]) }); });
console.log('fetch blob', ((performance.now() - t) / 3).toFixed(1));
// CDP: use Runtime.evaluate returnByValue with a string
const cdp = await page.context().newCDPSession(page);
t = performance.now();
for (let i = 0; i < 3; i++) { const r = await cdp.send('Runtime.evaluate', { expression: `(() => { const u8 = window.px; let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return s; })()`, returnByValue: true }); }
console.log('cdp latin1 string', ((performance.now() - t) / 3).toFixed(1));
await s.close();
