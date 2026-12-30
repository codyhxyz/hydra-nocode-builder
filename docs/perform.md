# Perform

![The picture with four sliders and a pad on it](screenshots/perform.png)

Point at a number, a block's light or an output's Show, and click the mark that appears. The number is now on a slider, the light on a pad. In the menu beside it the control gets a name and the number gets its low and high end, and the picture shows the end that is being set. One slider can hold several numbers, each with its own ends.

![A slider called tiles, which moves four numbers](screenshots/choose.png)

P shows the picture with only those controls on it, and P leads back.

- **Sliders** answer anywhere in their column of the picture, with as many fingers as there are.
- **Pads** switch on a tap. Held longer, they go back when let go. The keys 1 to 8 hit them.
- **T** taps the tempo, when something in the sketch goes by its beat.
- **⌘Z** takes back the whole performance.

**MIDI** starts with the MIDI button, and nothing asks for it before. Once a controller is set up, P connects it. Turn the knobs in the order they should have and hit the pads: each takes the next free place. To change one, click its place and move something else. The places belong to the browser, so one controller works for every sketch. A second controller gets places of its own. Web MIDI is in Chrome, Edge and Firefox, not in Safari.

There is nothing to set for the kind of controller, because the app hears it in the first few messages:

| What it has | How it is heard |
| --- | --- |
| Knobs and faders that end | A control change with a new number each time |
| Endless knobs | The same small number again and again. All three ways of writing "one back" are understood, and 100 clicks are the whole slider |
| Fine knobs and faders | Two control changes, 32 apart, right behind each other |
| Mixer faders (Mackie Control) and pitch wheels | Pitch bend, one channel for each fader |
| Knobs that feel a hand | A note that is held while the knob turns. It does not become a pad |
| Pads, buttons and foot switches | Notes, or a control change between 0 and 127, also when nothing is sent on letting go |

NRPN is not read.

The choices are comments in the code, right behind what they are about, so Hydra runs the sketch as before:

```js
osc(6 /* slider 1 "melt": 4 to 12 */, 0.08, 1.1)
  .modulate(noise(2), 0.35 /* slider 1 "melt": 0 to 0.9 */) /* pad 1 */
  .out(o0)
```
