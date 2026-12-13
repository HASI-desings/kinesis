/**
 * `kinesis preview <scene>` — a live web player.
 *
 *   ┌ stage ─────────────────────────────┐   the scene runs in an iframe (the same page the renderer uses),
 *   │        iframe → __kinesis.seek(f)  │   so preview pixels == render pixels.
 *   └────────────────────────────────────┘
 *   ▶  0042 / 0180  01.40s  ━━━━●━━━━━━━   scrubber with marker ticks, frame counter, render cost
 *
 * Hot reload: the scene folder (and the engine sources) are watched; on change the scene is rebuilt,
 * Server-Sent Events tell the player, and it reloads the iframe at the same frame. Build/runtime
 * errors appear as an overlay with code, file:line and the suggested fix.
 */
import { watch, type FSWatcher } from 'node:fs';
import { dirname } from 'node:path';
import type http from 'node:http';
import { Session } from './session.ts';
import { ROOT } from './bundle.ts';
import { asJsonError } from '../src/core/errors.ts';

export interface PreviewOptions { port?: number; scale?: number; format?: string; open?: boolean }

export async function preview(file: string, o: PreviewOptions = {}) {
  const clients = new Set<http.ServerResponse>();
  let version = 1;
  let lastError: any = null;
  const send = (event: string, data: unknown) => { for (const c of clients) c.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`); };

  const meta = () => ({
    version, error: lastError, file: s.file,
    width: s.comp.width, height: s.comp.height, fps: s.comp.fps, duration: s.comp.duration, scale: s.config.scale,
    markers: [...s.comp.markers].map(([name, frame]) => ({ name, frame })),
  });

  const s: Session = await Session.open(file, {
    noBrowser: true, port: o.port ?? 4173, scale: o.scale ?? 0.5, format: o.format,
    routes: (req, res, p) => {
      if (p === '/player' || p === '/player/') { res.writeHead(200, { 'content-type': 'text/html' }).end(PLAYER); return true; }
      if (p === '/meta') { res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify(meta())); return true; }
      if (p === '/events') {
        res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' });
        res.write(`event: hello\ndata: ${JSON.stringify(meta())}\n\n`);
        clients.add(res);
        req.on('close', () => clients.delete(res));
        return true;
      }
      return false;
    },
  });

  /** Evaluate a few frames in Node, where stack sites map to the scene file — catches bad eases, times, refs. */
  const validate = () => {
    const c = s.comp, n = c.duration;
    for (const f of new Set([0, Math.floor(n / 4), Math.floor(n / 2), Math.floor((3 * n) / 4), n - 1])) c.evaluate(f);
  };
  try { validate(); } catch (e) { lastError = asJsonError(e); }

  // ── hot reload ────────────────────────────────────────────────────────────
  let timer: NodeJS.Timeout | undefined;
  let building = false, again = false;
  const rebuild = async () => {
    if (building) { again = true; return; }
    building = true;
    const t0 = performance.now();
    try {
      await s.load();
      lastError = null;
      try { validate(); } catch (e) { lastError = asJsonError(e); }
      version++;
      send('reload', { ...meta(), ms: Math.round(performance.now() - t0) });
      if (lastError) console.log(`✗ ${lastError.code}: ${lastError.message}${lastError.site ? `\n  at ${lastError.site}` : ''}`);
      else console.log(`↻ reloaded in ${Math.round(performance.now() - t0)}ms`);
    } catch (e) {
      lastError = asJsonError(e);
      send('builderror', lastError);
      console.log(`✗ ${lastError.code}: ${lastError.message}${lastError.site ? `\n  at ${lastError.site}` : ''}`);
    } finally {
      building = false;
      if (again) { again = false; rebuild(); }
    }
  };
  const IGNORE = /(node_modules|\.kinesis-cache|(^|\/)out\/|\.git\/|~$|\.swp$)/;
  const watchers: FSWatcher[] = [];
  for (const dir of new Set([dirname(s.file), `${ROOT}/src`, `${ROOT}/runtime`, `${ROOT}/presets`, `${ROOT}/styles`])) {
    try {
      watchers.push(watch(dir, { recursive: true }, (_ev, name) => {
        if (!name || IGNORE.test(String(name))) return;
        clearTimeout(timer);
        timer = setTimeout(rebuild, 80);
      }));
    } catch { /* folder may not exist */ }
  }
  const ping = setInterval(() => send('ping', Date.now()), 15000);

  const url = `http://127.0.0.1:${s.port}/player`;
  if (o.open !== false) {
    const { spawn } = await import('node:child_process');
    const cmd = process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'start' : 'xdg-open';
    try { spawn(cmd, [url], { stdio: 'ignore', detached: true }).on('error', () => {}).unref(); } catch { /* headless box */ }
  }
  return {
    url, session: s, rebuild,
    async close() {
      clearInterval(ping);
      watchers.forEach((w) => w.close());
      for (const c of clients) c.end();
      await s.close();
    },
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Player page. Self-contained: no external assets, so it works offline.
// ─────────────────────────────────────────────────────────────────────────────
const PLAYER = /* html */ `<!doctype html>
<html><head><meta charset="utf-8"><title>kinesis · preview</title>
<style>
  :root{--bg:#09090b;--panel:#111114;--line:#232329;--dim:#6b6a73;--txt:#e9e7ee;--acc:#f4c95d;--mk:#38bdf8;--err:#ff5d6c}
  *{box-sizing:border-box}
  html,body{margin:0;height:100%;background:var(--bg);color:var(--txt);font:13px/1.4 ui-sans-serif,-apple-system,"Inter",system-ui,sans-serif;overflow:hidden}
  .mono{font-family:ui-monospace,"SF Mono","JetBrains Mono",Menlo,monospace;font-variant-numeric:tabular-nums}
  #app{display:grid;grid-template-rows:44px 1fr auto;height:100%}
  header{display:flex;align-items:center;gap:14px;padding:0 18px;border-bottom:1px solid var(--line)}
  header b{letter-spacing:.32em;font-size:11px}
  header .file{color:var(--dim);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;flex:1}
  .dot{width:7px;height:7px;border-radius:50%;background:#3ddc97;box-shadow:0 0 10px #3ddc97;transition:.3s}
  .dot.off{background:#555;box-shadow:none}.dot.flash{background:var(--acc);box-shadow:0 0 14px var(--acc)}
  .chip{color:var(--dim);border:1px solid var(--line);border-radius:99px;padding:2px 9px;font-size:11px}
  #stage{position:relative;display:grid;place-items:center;overflow:hidden;
    background:radial-gradient(ellipse at 50% 40%,#16161b 0%,var(--bg) 70%)}
  #frame{position:relative;box-shadow:0 30px 80px -20px #000,0 0 0 1px #ffffff10;
    background:repeating-conic-gradient(#1b1b20 0 25%,#141418 0 50%) 0 0/20px 20px}
  #frame iframe{display:block;border:0;transform-origin:0 0;position:absolute;left:0;top:0;pointer-events:none}
  #err{position:absolute;inset:auto 24px 24px 24px;max-width:900px;margin:auto;background:#1a0f12f2;border:1px solid #ff5d6c55;
    border-left:3px solid var(--err);border-radius:10px;padding:14px 18px;display:none;backdrop-filter:blur(8px)}
  #err .code{color:var(--err);font-weight:700;margin-right:8px}#err .site{color:var(--dim);margin-top:6px}#err .fix{color:#ffd6a5;margin-top:6px}
  footer{border-top:1px solid var(--line);background:var(--panel);padding:12px 18px 14px}
  .row{display:flex;align-items:center;gap:16px}
  button{all:unset;cursor:pointer;width:34px;height:34px;display:grid;place-items:center;border-radius:8px;color:var(--txt)}
  button:hover{background:#ffffff0d}button.on{color:var(--acc)}
  #counter{font-size:20px;letter-spacing:.02em}#counter .tot{color:var(--dim)}
  #tc{color:var(--dim)}
  .spacer{flex:1}
  #stats{color:var(--dim);font-size:11px;text-align:right;line-height:1.5}
  #track{position:relative;height:34px;margin-top:10px;cursor:pointer;user-select:none}
  #rail{position:absolute;left:0;right:0;top:15px;height:4px;border-radius:4px;background:#26262d}
  #fill{position:absolute;left:0;top:15px;height:4px;border-radius:4px;background:linear-gradient(90deg,#b88a2a,var(--acc))}
  #head{position:absolute;top:7px;width:2px;height:20px;background:#fff;border-radius:2px;box-shadow:0 0 12px #fff8;transform:translateX(-1px)}
  .tick{position:absolute;top:24px;width:1px;height:6px;background:#3a3a44}
  .tick.s{height:9px;top:22px;background:#4a4a55}
  .mk{position:absolute;top:0;transform:translateX(-50%);color:var(--mk);font-size:10px;white-space:nowrap;cursor:pointer}
  .mk::after{content:"";position:absolute;left:50%;top:13px;width:1px;height:20px;background:var(--mk);opacity:.5}
  kbd{font:10px ui-monospace,monospace;color:var(--dim);border:1px solid var(--line);border-radius:4px;padding:0 4px}
  #keys{color:var(--dim);font-size:11px;margin-top:6px;display:flex;gap:14px}
</style></head>
<body><div id="app">
  <header><b>KINESIS</b><span class="dot" id="live"></span><span class="file mono" id="file"></span>
    <span class="chip mono" id="dims"></span><span class="chip mono" id="scale"></span></header>
  <div id="stage"><div id="frame"><iframe id="scene"></iframe></div>
    <div id="err"><div><span class="code" id="ecode"></span><span id="emsg"></span></div><div class="site mono" id="esite"></div><div class="fix" id="efix"></div></div></div>
  <footer>
    <div class="row">
      <button id="prev" title="previous frame (←)">⏮</button>
      <button id="play" title="play / pause (space)">▶</button>
      <button id="next" title="next frame (→)">⏭</button>
      <button id="loop" class="on" title="loop (L)">⟲</button>
      <div id="counter" class="mono"><span id="fnum">0000</span><span class="tot"> / <span id="ftot">0000</span></span></div>
      <div id="tc" class="mono">0.00s</div>
      <div class="spacer"></div>
      <div id="stats" class="mono"><div id="cost">—</div><div id="rt">—</div></div>
    </div>
    <div id="track"><div id="rail"></div><div id="fill"></div><div id="ticks"></div><div id="head"></div></div>
    <div id="keys"><span><kbd>space</kbd> play</span><span><kbd>←</kbd><kbd>→</kbd> frame</span><span><kbd>⇧</kbd>+arrows ±10</span>
      <span><kbd>home</kbd><kbd>end</kbd></span><span><kbd>M</kbd> next marker</span><span><kbd>L</kbd> loop</span></div>
  </footer>
</div>
<script>
const $ = (id) => document.getElementById(id);
let meta = null, k = null, frame = +(sessionStorage.kinesisFrame || 0), playing = false, loop = true;
let busy = false, pending = null, costs = [], shown = 0, shownAt = performance.now();

function pad(n){ return String(n).padStart(4, '0'); }
function fit(){
  if (!meta) return;
  const W = meta.width * meta.scale, H = meta.height * meta.scale, st = $('stage').getBoundingClientRect();
  const z = Math.min((st.width - 64) / meta.width, (st.height - 64) / meta.height, 1.5);
  $('frame').style.width = meta.width * z + 'px'; $('frame').style.height = meta.height * z + 'px';
  const f = $('scene'); f.style.width = W + 'px'; f.style.height = H + 'px'; f.style.transform = 'scale(' + (meta.width * z / W) + ')';
}
function showError(e){
  if (!e) { $('err').style.display = 'none'; return; }
  $('ecode').textContent = e.code || 'ERROR'; $('emsg').textContent = e.message || String(e);
  $('esite').textContent = e.site ? 'at ' + e.site : ''; $('efix').textContent = e.hint ? 'fix: ' + e.hint : '';
  $('err').style.display = 'block';
}
function layoutTrack(){
  const t = $('ticks'); t.innerHTML = '';
  const n = meta.duration, secs = Math.floor((n - 1) / meta.fps);
  for (let s = 0; s <= secs; s++) { const d = document.createElement('div'); d.className = 'tick s'; d.style.left = (s * meta.fps / Math.max(1, n - 1) * 100) + '%'; t.appendChild(d); }
  for (const m of meta.markers) { const d = document.createElement('div'); d.className = 'mk mono'; d.textContent = '◆ ' + m.name;
    d.style.left = (m.frame / Math.max(1, n - 1) * 100) + '%'; d.onclick = (ev) => { ev.stopPropagation(); go(m.frame); }; t.appendChild(d); }
  $('ftot').textContent = pad(n - 1); $('dims').textContent = meta.width + '×' + meta.height + ' · ' + meta.fps + 'fps';
  $('scale').textContent = '@' + meta.scale + '×'; $('file').textContent = meta.file;
}
function ui(){
  const n = Math.max(1, meta.duration - 1), p = frame / n * 100;
  $('fill').style.width = p + '%'; $('head').style.left = p + '%';
  $('fnum').textContent = pad(frame); $('tc').textContent = (frame / meta.fps).toFixed(2) + 's';
  $('play').textContent = playing ? '❚❚' : '▶'; $('loop').classList.toggle('on', loop);
  sessionStorage.kinesisFrame = frame;
}
async function draw(f){
  if (!k) return;
  if (busy) { pending = f; return; }
  busy = true;
  const t0 = performance.now();
  try { await k.seek(f); showError(meta.error); }
  catch (e) { showError(meta.error || { code: e.code || 'E_RENDER', message: e.message, site: e.site, hint: e.hint }); playing = false; }
  const dt = performance.now() - t0; costs.push(dt); if (costs.length > 30) costs.shift();
  shown++;
  const avg = costs.reduce((a, b) => a + b, 0) / costs.length;
  $('cost').textContent = avg.toFixed(1) + ' ms/frame';
  busy = false;
  if (pending != null) { const p = pending; pending = null; draw(p); }
}
function go(f){ frame = Math.max(0, Math.min(meta.duration - 1, Math.round(f))); ui(); draw(frame); }

// real-time playback: frame follows the clock; slow frames are dropped, never slowed
let clock0 = 0, frame0 = 0;
function tick(now){
  if (playing && meta) {
    let f = frame0 + Math.floor((now - clock0) / 1000 * meta.fps);
    if (f >= meta.duration) { if (loop) { clock0 = now; frame0 = 0; f = 0; } else { f = meta.duration - 1; playing = false; } }
    if (f !== frame) go(f);
  }
  if (now - shownAt > 500) { $('rt').textContent = playing ? (shown / ((now - shownAt) / 1000)).toFixed(0) + ' / ' + meta.fps + ' fps' : 'paused'; shown = 0; shownAt = now; }
  requestAnimationFrame(tick);
}
function toggle(){ playing = !playing; if (playing) { if (frame >= meta.duration - 1) frame = 0; clock0 = performance.now(); frame0 = frame; } ui(); }

function loadScene(){
  k = null;
  const f = $('scene');
  f.onload = async () => {
    const w = f.contentWindow;
    if (w.__KINESIS_BOOT_ERROR__) { showError(w.__KINESIS_BOOT_ERROR__); return; }
    try { await w.__kinesis.ready(); k = w.__kinesis; fit(); draw(frame); }
    catch (e) { showError({ code: e.code || 'E_BOOT', message: e.message, site: e.site, hint: e.hint }); }
  };
  f.src = '/?v=' + meta.version;
}

// scrubbing
const track = $('track');
function scrub(ev){ const r = track.getBoundingClientRect(); go((ev.clientX - r.left) / r.width * (meta.duration - 1)); }
track.addEventListener('pointerdown', (ev) => { playing = false; track.setPointerCapture(ev.pointerId); scrub(ev); track.onpointermove = scrub; });
track.addEventListener('pointerup', () => { track.onpointermove = null; });

$('play').onclick = toggle; $('prev').onclick = () => go(frame - 1); $('next').onclick = () => go(frame + 1);
$('loop').onclick = () => { loop = !loop; ui(); };
addEventListener('keydown', (e) => {
  if (!meta) return;
  const step = e.shiftKey ? 10 : 1;
  if (e.code === 'Space') { e.preventDefault(); toggle(); }
  else if (e.key === 'ArrowRight') { playing = false; go(frame + step); }
  else if (e.key === 'ArrowLeft') { playing = false; go(frame - step); }
  else if (e.key === 'Home') go(0);
  else if (e.key === 'End') go(meta.duration - 1);
  else if (e.key === 'l' || e.key === 'L') { loop = !loop; ui(); }
  else if (e.key === 'm' || e.key === 'M') { const n = meta.markers.find((m) => m.frame > frame) || meta.markers[0]; if (n) go(n.frame); }
});
addEventListener('resize', fit);

// hot reload over SSE
function connect(){
  const es = new EventSource('/events');
  es.addEventListener('hello', (e) => { const m = JSON.parse(e.data); const first = !meta; meta = m; frame = Math.min(frame, m.duration - 1);
    layoutTrack(); ui(); fit(); if (first || !k) loadScene(); showError(m.error); $('live').classList.remove('off'); });
  es.addEventListener('reload', (e) => { meta = JSON.parse(e.data); frame = Math.min(frame, meta.duration - 1); layoutTrack(); ui(); fit(); loadScene();
    $('live').classList.add('flash'); setTimeout(() => $('live').classList.remove('flash'), 400); });
  es.addEventListener('builderror', (e) => { if (e.data) { meta.error = JSON.parse(e.data); showError(meta.error); } });
  es.onerror = () => { $('live').classList.add('off'); };
}
connect(); requestAnimationFrame(tick);
</script></body></html>`;
