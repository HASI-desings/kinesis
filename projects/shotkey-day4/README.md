# ShotKey · Day 4 / Project 4 — launch video

A 72-second 4:5 LinkedIn explainer for [ShotKey](https://github.com/HASI-desings/ShotKey), made end to end with KINESIS:
voice, music, sound design, captions, motion, physics and a real 3D end card. See `STORYBOARD.md` for the beat sheet.

## Rebuild

```bash
npm i --no-save kokoro-js @huggingface/transformers   # local TTS + Whisper (first run downloads the models)
```

```bash
node build/voice.mjs                                              # script.json → assets/voice.wav + build/lines.json
node ../../bin/kinesis.mjs transcribe assets/voice.wav --out build/words.json   # word timings
node build/align.mjs                                              # script spellings ⟷ Whisper timings
node build/audio.mjs                                              # music + 150 SFX, same timings → build/cues.json
node ../../bin/kinesis.mjs render shotkey.ts --out build/ShotKey-Day4.mp4 --workers 4
```

Edit a line in `script.json`, rerun the chain, and every caption, sound effect and animation moves with it.

## Pipeline

| Step | Tool | Output |
|---|---|---|
| Voice | Kokoro-82M, voice `af_heart` (picked for the widest pitch range of the female voices) | `assets/voice.wav` |
| Word timing | `kinesis transcribe` (Whisper base.en, timestamped) | `build/words.json` |
| Music | 120 BPM funk-pop in F synthesised in `build/audio.mjs`: drums, bass, chord stabs, lead; cuts to silence after the first blast, turns into a sad toy piano for "boring", drops back on "ShotKey turns…", really mutes on "mute it" | `assets/music.wav` |
| SFX | ShotKey's own shotgun / mechanical / magnetic recordings + synthesised boing, sad trombone, dun-dun-DUN, woodpecker, record scratch, slide whistle, spa chime… | `assets/sfx.wav` |
| Picture | `shotkey.ts` | the video |

## LinkedIn post

> Day 4. Project 4. I turned my keyboard into a shotgun. 🔫⌨️
>
> **ShotKey** makes every key you press play a sound — on Mac and Windows:
> • Shotgun: a 12 gauge blast on every key
> • Mechanical: a clicky blue switch, down and back up
> • Magnetic: deep, soft, no click
>
> It lives in your menu bar / tray, layers fast typing without distortion, gives every press its own take, and never saves what you type or touches the internet.
>
> Free: shotkey.vercel.app · Code: github.com/HASI-desings/ShotKey
>
> (Your coworkers' ears have been notified.)
>
> #buildinpublic #100daysofcode #rust #tauri #indiedev
