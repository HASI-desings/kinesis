---
name: kinesis
description: Make motion graphics and edited videos with KINESIS — titles, logo stings, lower thirds, kinetic type, data viz, beat-synced edits, captions, green-screen composites, motion tracking, physics, real 3D (extruded chrome/gold text and logos), Photoshop-style layer styles and film looks — by writing a TypeScript scene and rendering it to MP4/ProRes/WebM/GIF/PNG. Use whenever the user wants an animation, video, intro, promo, social clip, title card or motion design.
---

# KINESIS — motion graphics as code

A scene is a TypeScript file. Every frame is a pure function of its frame number, so renders are
deterministic and you can inspect any frame exactly. You cannot watch video — **look with contact
sheets and stills, check with lint, then render.**

## The loop (always)

1. Write `scenes/<name>.ts` (or scaffold: `kinesis new <name> --preset titleCinematic --style luxury`).
2. `kinesis contact scenes/<name>.ts --out out/contact.png` → open the image; judge motion, pacing, layout.
3. `kinesis lint scenes/<name>.ts` → fix **every error** (each has `site` file:line and a `fix`). Warnings too unless deliberate.
4. `kinesis still scenes/<name>.ts --frame 2.5s --out out/f.png` for detail (3D, effects, type).
5. `kinesis render scenes/<name>.ts --out out/final.mp4` (`.mov` ProRes 4444 alpha · `.webm` alpha · `.gif` · `frames/`).

Prefer `--json` for machine-readable output. With the MCP server (`kinesis mcp`) the same loop is the
tools `create_scene → contact_sheet → lint → render_still → render_video`, and `list_presets` is the catalogue.

## Scene skeleton

```ts
import { comp, key, fx, rect, mesh } from 'kinesis';
import { style, brand } from 'kinesis/styles';
import { titleCinematic, lowerThirdBar } from 'kinesis/presets';

export default comp({ width: 1920, height: 1080, fps: 30, duration: '6s', background: '#0b0d12' }, (c) => {
  c.text('HELLO', { size: 160, weight: 800, color: '#fff', position: c.center,
    opacity: key([[0, 0], ['0.6s', 1, 'easeOutCubic']]), effects: [fx.glow({ radius: 20 })] });
});
```

**Time:** numbers are frames, strings are seconds (`'1.5s'`), marker names work in keyframes (`'drop+0.2s'`).
**Props** are constants, `key([[t, v, ease?], ...])` tracks, or expressions `(x) => value` (`x.time` = layer seconds, `x.frame`, `x.value`, `x.wiggle(freq, amp)`).
**Coordinates:** px, y down, origin top-left; layers are placed by `position` with `anchor` (default centre).
**Responsive:** multiply sizes by `c.unit`; `c.portrait` is true for 9:16/4:5; `--format 9:16` re-flows a scene.
**Timing helpers:** `c.at(time, fn)`, `c.seq([...fns])`, `c.par([...])`, `c.marker(name, time)`.

## What exists (use it — don't hand-roll)

| Need | API |
|---|---|
| Layers | `c.text / shape / solid / image / video / svg / null / group / adjustment / camera / precomp / particles` |
| Shapes | `rect, ellipse, circle, polygon, star, path, line, group, gradient.linear/radial`; trim paths, repeaters |
| Text animation | `reveal`, `exit`, `typewriter`, `decode`, `scramble`, per-character animators with range selectors |
| Motion | `overshoot`, `anticipate`, `followThrough`, `spring`, `wiggle`, easings (`easeOutCubic`, `easeInOutSine`, …) |
| 2.5D camera | `c.camera({ position, pointOfInterest, zoom })`, layer `z`, `rotationX/Y`, depth-sorted |
| **Real 3D** | `c.scene3d({ objects: [{ geometry: mesh.text('NOVA', { depth, bevel }), material: 'chrome' }], environment: 'studio', floor: { y, reflection }, dof, camera: { orbit, distance } })` — `mesh.text/path/box/sphere/torus/cylinder/cone/plane`; materials `chrome gold roseGold silver brushedMetal copper plastic glossy carPaint matte clay rubber glass frosted neon toon` or `{ preset, color, metalness, roughness, clearcoat, emissive, transmission }`; environments `studio sunset neon night white` |
| Studio looks | `fx.bloom, anamorphicStreaks, halation, lensFlare, lightLeak, colorGrade({ look }), lut({ src: 'x.cube' }), filmGrain, vignette` |
| Photoshop | `fx.stroke, outerGlow, innerGlow, innerShadow, bevel, gradientOverlay, dropShadow, dodgeBurn, clone, tiltShift, focusBlur, removeBackground, levels, curves, hueSat` |
| Funk edit | `fx.zoomPunch / flash / rgbSplit / cameraShake({ hits: () => music.beatTimes })`, `vhs, datamosh, glitch, speedLines, halftone, posterize, scanlines, kaleidoscope, mirror` |
| Distortion | `fx.ripple, twirl, bulge, lensDistortion, displacementMap, meshWarp, puppet, turbulentDisplace, waveWarp` |
| Simulation | `fx.fire, smoke, gooey, caustics`; `c.particles({ ..., floor, bounce })`; `c.physics().body({ shape, ... })` → `position/rotation/visible` props |
| Footage | `fx.chromaKey / lumaKey / choke`; `c.track(video, { point })` → `.follow(layer)`, `.stabilize(layer)`, `.mask(layer, path)` |
| Editing | `c.sequence([{ video|image|render, duration, transition }])` (`cut crossfade dip flash whip zoom slide glitch blur spin`), `speedRamp`, `c.sound(src, { volume, duckUnder, fadeOut })`, `c.audio(src).beatTimes`, `c.captions(parseSubtitles(srt), { words: 3, highlight })`, `kinesis transcribe` |
| Type | any Google Font by name; `stretch: 50…150` uses a variable font's width axis (e.g. Anybody extra-wide display type) |
| Narration | `kinesis transcribe voice.wav --out words.json` → `c.captions(wordCues(words, { maxWords: 3 }), { highlight })` — karaoke highlight follows the real word timing; `c.sound(music, { duckUnder: ['voice'] })` ducks only while she is actually speaking |
| Design system | `style(mood)` — luxury tech streetwear playful editorial brutalist minimal neon organic corporate · `brand({ name, colors, fonts, logo })` → pass as `style:` to any preset |
| Presets | 36 ready-made: logos, lower thirds, titles, kinetic type, transitions, charts, social, backgrounds — `kinesis presets` |

Examples of every workflow live in `examples/` (chrome logo, beat-sync promo, vertical captions,
brand lower third, green screen, tracked callout, physics title, cinematic title, poster retouch,
data story). Copy the closest one.

## Rules that keep output professional

- Never ship with lint errors. Contrast, title-safe, read time and off-frame checks reflect real broadcast rules.
- Text over footage needs a scrim, stroke (`stroke` + `strokeWidth` ≥ 6% of size) or shadow.
- Ease everything (`easeOutCubic` in, `easeInCubic` out); linear motion reads as a mistake.
- Stagger entrances (≥ 2–4 frames apart) instead of animating everything on one frame.
- Finish with an adjustment layer: subtle `filmGrain` + `vignette` + a `colorGrade` look unify a piece.
- 3D: keep `bevel` small (2–5% of `size`), add a `floor` for grounding shadows/reflections, and animate `envRotation` for living reflections on metals.
- Assets are paths relative to the scene file. Fonts: Google Fonts family names load automatically.
