# Hydra blocks

**Snap together a modular video synth. Play it live.**

[Hydra](https://hydra.ojack.xyz) is the video synth that artists live-code on stage. Here its 50 modules are blocks, and there is no code to write. Run an oscillator into a kaleidoscope, let noise bend your webcam, feed the picture back into itself, then perform it all on sliders, pads or a MIDI controller.

**[hydra-blocks.codyh.xyz](https://hydra-blocks.codyh.xyz)**

![A kaleid block is dropped into a sketch, then the sketch is played with two sliders and a pad](docs/demo.gif)

## Use

- **Build:** drag blocks from the tray, or click them. Drag or swipe across a number to change it.
- **Start from something:** Sketches has 12 starters and Hydra's own 58 examples, with their artists. Surprise me makes a new one.
- **Perform:** point at a number or a block's light and click the mark that appears. It is now on a slider or a pad. P shows only the picture and those controls. [More on performing and MIDI](docs/perform.md)
- **Take it along:** the code beside the picture is real Hydra code. Copy it, share it as a link, or paste other Hydra code in.

## Install

The site needs no install. To run or change your own copy, you need Node 22 or later.

```sh
git clone https://github.com/codyhxyz/hydra-nocode-builder
cd hydra-nocode-builder
npm install
npm run dev
```

`npm run build` makes a static site in `dist/` that works from any path.

## Limits

- Hydra code is read, never run, so named values, functions and `Math.random()` have no block. The app names what it cannot convert. [The full list](docs/design.md#what-has-no-block)
- MIDI needs Chrome, Edge or Firefox. Ordinary, endless and fine knobs, mixer faders, pads and foot switches are told apart by themselves. This has been tested with simulated controllers, so please [report one that acts up](https://github.com/codyhxyz/hydra-nocode-builder/issues). NRPN is not read.
- The camera, screen, microphone and MIDI need `localhost` or HTTPS.

## Privacy

The site is only files: there is no account and no tracking. Sketches are kept in the browser, and a shared link holds its sketch after the `#`, which browsers do not send. The Sketches window loads Hydra's examples from GitHub, and Open in Hydra sends the sketch to Hydra's site. Pictures and videos load from the address you give. The camera, screen and microphone start on a click and stay in the page.

## Credits and license

[Hydra](https://github.com/hydra-synth/hydra) and [hydra-synth](https://github.com/hydra-synth/hydra-synth) are by Olivia Jack and contributors. hydra-synth draws the picture here and is the source of every block. This project is not affiliated with them.

hydra-synth is under the GNU Affero General Public License, version 3, so this project is too: [AGPL-3.0-only](LICENSE). Anyone who hosts it must offer visitors its source code.

The starter sketches were written for this project. The sketches under From Hydra are by the artists named on them, under [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/), and are not part of this repository. The typeface is [Recursive](https://www.recursive.design), under the SIL Open Font License.

Why it works the way it does, and how it is built: [docs/design.md](docs/design.md)
