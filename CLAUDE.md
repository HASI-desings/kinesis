# KINESIS — notes for coding agents

Agent-native motion graphics engine: After Effects concepts as a deterministic TypeScript API,
rendered in headless Chromium (WebGL2) and encoded with ffmpeg. **To make videos with it, read
`skills/kinesis/SKILL.md`** (the scene API, the look → lint → render loop, and quality rules).
This file is about working on the engine itself.

## Layout

| Path | What |
|---|---|
| `src/core/` | Isomorphic core (Node + browser): comp/layers/props, keyframes & easing, text animators, shapes/paths, effects specs, timeline (sequence/captions/sound), physics, tracking data, 3D scene specs (`mesh.ts`) |
| `runtime/` | Browser side: `compositor.ts` (WebGL2 premultiplied half-float pipeline), `raster.ts` (Canvas2D content), `effects.ts` + `fx/*.ts` (shader effects, `EXTRA` registry), `scene3d.ts` + `geometry3d.ts` (real 3D), `index.ts` (boot, assets) |
| `node/` | CLI + orchestration: `session.ts` (bundles the scene, prepares assets/fonts/video frames/LUTs/tracks, drives Chromium), `render.ts`, `contact.ts`, `lint.ts`, `inspect.ts`, `mix.ts` (ffmpeg audio mix/ducking), `track.ts` (NCC point tracker), `transcribe.ts`, `mcp.ts` (MCP server, 7 tools), `showcase.ts` |
| `presets/`, `styles/` | 36 presets; style moods and `brand()` kits |
| `examples/` | 10 practical scenes, one per workflow — `kinesis showcase` renders them all |
| `tests/unit` | vitest unit tests · `tests/golden` pixel tests · `tests/scenes` fixtures |

## Invariants — don't break these

- **Determinism:** a frame is a pure function of its number. No `Math.random`, `Date.now`, or
  wall-clock in core/runtime; use `rng(seed)` / `noise*`. Simulations (physics, particles) integrate
  from t=0 with fixed steps. Heavy analysis (audio beats, tracking, LUTs) runs in Node during
  `Session.prepare` and is injected through `BootConfig`, cached in `.kinesis-cache/`.
- **Premultiplied alpha everywhere** in the compositor; effect shaders use `unpre()`/`pre()` from the
  `HDR` GLSL prelude (`runtime/glsl.ts`), which already declares `u_tex`, `u_size`, `v_uv`, `o`.
- **Texture orientation:** v=0 is the top row everywhere (see `runtime/gl.ts`).
- **Effect params are in layer px**; multiply by `c.s` (texture px per layer px) in `apply()`.
- New effect = `fx.<name>` constructor in `src/core/effects.ts` + an `ExtraFx` in `runtime/fx/*.ts`
  registered in `runtime/fx/index.ts` (`pad` for bleed, `time` if animated, `generator` if it draws on empty layers).
- Errors are `KinesisError(code, message, { hint, site })` — agents rely on `code` + `hint`.

## Verify before committing

```bash
npx tsc --noEmit -p .          # types
npm test                       # unit tests
npm run test:golden            # pixel tests (KINESIS_UPDATE_GOLDEN=1 to re-bless an intended change)
node bin/kinesis.mjs showcase  # lint + contact sheet for every example
bash scripts/audit.sh          # full CLI/encoder audit
```

Look at the images you produce (contact sheets, stills); passing tests are not proof that a visual
change looks right.
