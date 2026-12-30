# Hydra blocks

Snap blocks together and get a live [Hydra](https://hydra.ojack.xyz) sketch. The output is real Hydra code, and Hydra code can be pasted back in.

![Blocks on the left, code on the right, the picture behind both](docs/screenshots/nested.png)

## Run

Needs Node 22 or later.

```sh
npm install
npm run dev
```

| | |
| --- | --- |
| `npm run check` | lint, unit tests, typecheck and production build |
| `npm run e2e` | drives the built app in headless Chromium and checks the picture. Once, first: `npx playwright install chromium-headless-shell` |
| `npm run starters` | retakes the pictures of the starter sketches |

`dist/` is a static site that works from any path. The camera, screen and microphone need `localhost` or HTTPS.

## Perform

![The picture with four sliders and a pad on it](docs/screenshots/perform.png)

Point at a number, a block's light or an output's Show, and click the mark that appears. The number is now on a slider, the light on a pad. In the menu beside it the control gets a name and the number gets its low and high end, and the picture shows the end that is being set. One slider can hold several numbers, each with its own ends.

![A slider called tiles, which moves four numbers](docs/screenshots/choose.png)

P shows the picture with only those controls on it, and P leads back.

- **Sliders** answer anywhere in their column of the picture, with as many fingers as there are.
- **Pads** switch on a tap. Held longer, they go back when let go. The keys 1 to 8 hit them.
- **T** taps the tempo, when something in the sketch goes by its beat.
- **⌘Z** takes back the whole performance.

**MIDI** starts with the MIDI button, and nothing asks for it before. Once a controller is set up, P connects it. Turn the knobs in the order they should have and hit the pads: each takes the next free place. To change one, click its place and move something else. The places belong to the browser, so one controller works for every sketch. A second controller gets places of its own. Web MIDI is in Chrome, Edge and Firefox, not in Safari.

The choices are comments in the code, right behind what they are about, so Hydra runs the sketch as before:

```js
osc(6 /* slider 1 "melt": 4 to 12 */, 0.08, 1.1)
  .modulate(noise(2), 0.35 /* slider 1 "melt": 0 to 0.9 */) /* pad 1 */
  .out(o0)
```

## What has no block

Pasted code is read, never run. These have no block, and the app names each one with its line before anything is applied:

- named values, functions and `setFunction`
- `Math.random()`, arrays of functions, `a.setSmooth` and other settings of the sound input
- `prev()` and `sum()`, which do not work in hydra-synth 1.4.0 itself. `prev()` binds the picture being drawn as its own input, so the graphics card refuses to draw it. `src(o0)` gives the last frame.

Arithmetic with `time`, `mouse`, `a.fft`, `width`, `height` and `Math` is kept as a formula block.

Of the 58 example sketches in Hydra's own repository, 51 convert to the same picture, 6 convert in part and 1 does not convert.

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

**A slider moves what a number rests on.** On a wave or steps it shifts the whole movement. A formula has no such number, and the slider says so. A slider or pad goes with its block when the block is removed.

**A pad hit compiles nothing.** Switching a block means another shader, and compiling one stops the picture for up to a tenth of a second. While performing, the shaders for the next hits are made ready in the background.

**Links keep the sketch after the `#`**, so it is not sent to a server. "Open in Hydra" uses Hydra's own `?code=` format. Hydra's server refuses long addresses, so past 8,000 characters there is no link and the app says why.

**A shared link cannot run code or start a camera.** Sketches are interpreted, not evaluated, and formulas allow only arithmetic. The camera, screen and microphone wait for a click.

**Hydra's own sketches are visitors.** The Sketches window reads them from Hydra's repository each time the app is opened, and draws their pictures on the spot. Their license is not this project's, so none is stored here. The artist's comment and the license stay on top of the code, also after changes.

**Surprise me looks before it shows.** It draws each try out of sight at 64×36, at three moments, and turns down what is dark, flat, frozen, flickering or too fine at any of them.

## How it is built

- `src/core` has no browser code: the catalogue, the program model, code in both directions, edits and links.
- `src/render` turns a program into Hydra calls. Numbers are uniforms, so dragging one never recompiles a shader. `thumbs.ts` draws every small picture in one second WebGL context.
- `src/ui` is React.

TypeScript 7 does the type checking. `typescript` is an alias for version 6, because typescript-eslint does not accept 7 yet.

## Credits and license

[Hydra](https://github.com/hydra-synth/hydra) and [hydra-synth](https://github.com/hydra-synth/hydra-synth) are by Olivia Jack and contributors. hydra-synth draws the picture here and is the source of every block. This project is not affiliated with them.

hydra-synth is under the GNU Affero General Public License, version 3, so this project is too: [AGPL-3.0-only](LICENSE). Anyone who hosts it must offer visitors its source code.

The starter sketches were written for this project. The sketches under From Hydra are by the artists named on them, under [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/), and are not part of this repository. The typeface is [Recursive](https://www.recursive.design), under the SIL Open Font License.
