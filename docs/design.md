# Design

![Blocks on the left, code on the right, the picture behind both](screenshots/nested.png)

## Decisions

**The grammar decides the shapes.** The blocks are read out of hydra-synth's own function definitions. A source starts a stack, geometry and color go beneath it, blend and modulate have a mouth that holds another stack. There are no loose blocks, so there is no invalid state to explain. Hydra's definitions have no number ranges or plain names; those are in `src/core/looks.ts`, which is checked against the definitions when the app loads.

**The picture fills the window.** Blocks and code lie on it. Removing the last stack leaves a plain `osc`, so it is never blank.

**Blocks are chosen by looking.** Every palette block is drawn working on the stack it would go into. Every block in a stack shows the picture up to that step. While a block is dragged, the picture and the code already show the drop.

**Colors come from a television test card**, one bar for each kind: grey output, yellow source, cyan geometry, green blend, magenta color, red modulate, blue number.

**Hydra's names stay on the blocks**, so what is learned here works in Hydra. Settings have plainer names, and search knows everyday words: "mirror" finds `kaleid`.

**An output says how to see it.** Each stack ends in Show and, except for o0, Mix into o0, which adds a `blend` of `src(o1)`. Show all is Hydra's `render()`.

**New blocks start at numbers that show something.** Hydra's defaults often do nothing visible. The palette preview uses the same numbers.

**Dragging takes one block.** ⇧ takes everything beneath it and ⌥ copies it. A source takes its whole stack. A source dropped on a stack replaces only the source.

**A wave goes from one number to another.** In code it is an amplitude and an offset.

**A block that is switched off is a comment in the code**, and is read back as a block.

**A knob never makes its slider jump.** A real knob rarely stands where the slider does. Each turn moves the slider by the same share of the way that is left, so both reach the end together and agree from there on. A finger on the screen works the same way, and so do several numbers on one slider.

**Controllers are told apart by listening.** MIDI has no way to ask what kind of knob it is, and most people do not know. WEBMIDI.js does not answer it either, so `src/core/ears.ts` does, in about a hundred lines.

**A slider moves what a number rests on.** On a wave or steps it shifts the whole movement. A formula has no such number, and the slider says so. A slider or pad goes with its block when the block is removed.

**A pad hit compiles nothing.** Switching a block means another shader, and compiling one stops the picture for up to a tenth of a second. While performing, the shaders for the next hits are made ready in the background.

**Links keep the sketch after the `#`**, so it is not sent to a server. "Open in Hydra" uses Hydra's own `?code=` format. Hydra's server refuses long addresses, so past 8,000 characters there is no link and the app says why.

**A shared link cannot run code or start a camera.** Sketches are interpreted, not evaluated, and formulas allow only arithmetic. The camera, screen and microphone wait for a click.

**Hydra's own sketches are visitors.** The Sketches window reads them from Hydra's repository each time the app is opened, and draws their pictures on the spot. Their license is not this project's, so none is stored here. The artist's comment and the license stay on top of the code, also after changes.

**Surprise me looks before it shows.** It draws each try out of sight at 64×36, at three moments, and turns down what is dark, flat, frozen, flickering or too fine at any of them.

## What has no block

Pasted code is read, never run. These have no block, and the app names each one with its line before anything is applied:

- named values, functions and `setFunction`
- `Math.random()`, arrays of functions, `a.setSmooth` and other settings of the sound input
- `prev()` and `sum()`, which do not work in hydra-synth 1.4.0 itself. `prev()` binds the picture being drawn as its own input, so the graphics card refuses to draw it. `src(o0)` gives the last frame.

Arithmetic with `time`, `mouse`, `a.fft`, `width`, `height` and `Math` is kept as a formula block.

Of the 58 example sketches in Hydra's own repository, 51 convert to the same picture, 6 convert in part and 1 does not convert.

## How it is built

- `src/core` has no browser code: the catalogue, the program model, code in both directions, edits and links.
- `src/render` turns a program into Hydra calls. Numbers are uniforms, so dragging one never recompiles a shader. `thumbs.ts` draws every small picture in one second WebGL context.
- `src/ui` is React.

TypeScript 7 does the type checking. `typescript` is an alias for version 6, because typescript-eslint does not accept 7 yet.

| | |
| --- | --- |
| `npm run check` | lint, unit tests, typecheck and production build |
| `npm run e2e` | drives the built app in headless Chromium and checks the picture. Once, first: `npx playwright install chromium-headless-shell` |
| `npm run starters` | retakes the pictures of the starter sketches |
| `npm run deploy` | checks and builds, then uploads `dist/` to Cloudflare. For a copy of your own, change the address in `wrangler.toml`, `index.html`, `public/robots.txt` and `public/sitemap.xml` |
| `npm run film` | films `docs/demo.gif` and draws `docs/social.png`. Needs ffmpeg |
| `npm run promo` | films the promo with its music in three formats, and its pictures, into `promo/`. Needs ffmpeg and [uv](https://docs.astral.sh/uv/) |
