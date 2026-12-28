# Kinesis

**Open-source motion graphics for coding agents.**

Kinesis is a code-first motion graphics engine. Describe an animation to a coding agent such as Claude Code or a GPT-powered coding agent, and have it write a TypeScript scene and render the result to video.

Built by HASI, Kinesis gives agents a programmable way to create titles, animated shapes, logo reveals and other motion graphics. It can replace parts of a traditional Adobe motion-design workflow when you want an agent to create and revise the animation. It is not a full replacement for Adobe Photoshop’s image-editing features or a visual timeline editor.

## How it works

1. Give your coding agent a description of the video you want.
2. The agent writes a Kinesis scene using layers, shapes, text and keyframes.
3. Kinesis renders frames in Chromium and exports video with FFmpeg.
4. Ask the agent to revise the scene and render it again.

Kinesis runs locally. An agent can use its normal terminal access to write scene files and run the CLI. You do not need a special agent plugin to follow the workflow below.

## Installation

Install the following prerequisites.

- Node.js 20 or newer, including npm
- FFmpeg, available as `ffmpeg` on your terminal’s PATH
- Chromium for Playwright, installed by the command below

On macOS, you can install FFmpeg with `brew install ffmpeg`. On Windows or Linux, install FFmpeg using your preferred package manager and make sure `ffmpeg -version` works.

Clone the repository and install its dependencies.

```sh
git clone https://github.com/HASI-desings/kinesis.git
cd kinesis
npm ci
npx playwright install chromium
ffmpeg -version
```

The renderer may download Google Fonts on first use, so an internet connection can be needed. Run commands from the repository root.

## Create your first video

Save the following as `my-video.ts` in the repository root.

```ts
import { comp, key, rect } from 'kinesis';

export default comp(
  { width: 1920, height: 1080, fps: 30, duration: '5s', background: '#101827' },
  (c) => {
    c.shape({
      position: c.center,
      rotation: key([[0, -15], ['2s', 0, 'expoOut']]),
      scale: key([[0, 0.6], ['1.5s', 1, 'expoOut']]),
      shapes: [rect({ size: [520, 280], radius: 40, fill: '#2563eb' })],
    });
    c.text('Hello, Kinesis', {
      font: 'Arial',
      weight: 700,
      size: 64,
      position: c.center,
      color: '#ffffff',
      opacity: key([[0, 0], ['1s', 1]]),
    });
  }
);
```

Export the animation as an MP4.

```sh
node bin/kinesis.mjs render my-video.ts --out out/my-video.mp4
```

For a faster, lower-resolution preview, use draft quality.

```sh
node bin/kinesis.mjs render my-video.ts --out out/preview.mp4 --quality draft
```

To render a single frame or inspect the scene, use these commands.

```sh
node bin/kinesis.mjs still my-video.ts --frame 30 --out out/frame.png
node bin/kinesis.mjs inspect my-video.ts --frame 30
node bin/kinesis.mjs lint my-video.ts
```

For a vertical video, add `--format 9:16` to the render command. Check the composition after changing its format, since positions may need adjustment.

## Use Kinesis with a coding agent

Open the cloned repository in your coding agent’s workspace. Give the agent permission to edit scene files and run the local commands above. Try this prompt.

> Create a 20-second motion graphics video in Kinesis introducing my product. Use a dark background, readable animated typography, simple shapes and smooth transitions. Save the scene as `intro.ts`, render it to `out/intro.mp4`, and check the result. Use the existing Kinesis API and report any rendering errors.

For revisions, describe what should change and ask the agent to render the scene again. The agent can inspect existing examples in `tests/scenes/` and the public API in `src/index.ts`.

## Useful commands

| Task | Command |
| --- | --- |
| Show CLI help | `node bin/kinesis.mjs help` |
| Render a sample | `node bin/kinesis.mjs render tests/scenes/smoke.ts --out out/smoke.mp4 --quality draft` |
| Open a live preview | `node bin/kinesis.mjs preview my-video.ts` |
| Export a contact sheet | `node bin/kinesis.mjs contact my-video.ts --out out/contact.png` |
| Run unit tests | `npm test` |
| Type-check the project | `npm run typecheck` |

## Repository status

The core scene renderer and MP4 export were verified using `tests/scenes/smoke.ts`. In the checkout used to verify this guide, the unit tests passed, but type checking failed because some CLI modules were missing. Commands such as `new`, `presets` and `styles` therefore may not work until those files are included. The manual scene workflow above avoids those commands.

## License

The package declares the MIT license.
