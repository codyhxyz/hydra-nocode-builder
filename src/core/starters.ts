// Starter sketches, written as the Hydra code they are. Each one shows off a different idea,
// and has a few things chosen to play it with.
import { TEST_CARD } from './testcard.ts'

export interface Starter {
  id: string
  name: string
  code: string
}

export const STARTERS: Starter[] = [
  {
    id: 'silk',
    name: 'Silk',
    code: `osc(6 /* slider 1 "melt": 4 to 12 */, 0.08, 1.1 /* slider 3 "color": 0 to 2.5 */)
  .modulate(noise(2, 0.12), 0.35 /* slider 1 "melt": 0 to 0.9 */)
  .modulateRotate(osc(2, 0.05), 0.6 /* slider 2 "twist": 0 to 2 */) /* pad 1 "twist" */
  .saturate(1.4)
  .out(o0)`,
  },
  {
    id: 'rose-window',
    name: 'Rose window',
    code: `voronoi(9 /* slider 1 "glass": 3 to 25 */, 0.3, 0.7)
  .color(0.9, 0.25, 0.8)
  .add(osc(5, 0.05, 1.8), 0.55) /* pad 1 "stripes" */
  .modulateScale(osc(3), 0.5 /* slider 2 "swell": 0 to 1.5 */)
  .kaleid(8 /* slider 3 "petals": 3 to 16 */) /* pad 2 "mirror" */
  .contrast(1.5)
  .out(o0)`,
  },
  {
    id: 'stage-lights',
    name: 'Stage lights',
    code: `osc(18 /* slider 1 "beams": 6 to 40 */, 0.04, 0.9)
  .mult(osc(14 /* slider 1 "beams": 5 to 32 */, 0.05, 1.7).rotate(1.57), 1) /* pad 1 "cross" */
  .contrast(1.5 /* slider 2 "glare": 1 to 4 */)
  .rotate(() => Math.sin(time * 0.2) * 0.4) /* pad 2 "sway" */
  .out(o0)`,
  },
  {
    id: 'tunnel',
    name: 'Tunnel',
    code: `osc(9 /* slider 3 "stripes": 3 to 30 */, 0.12, 1.5)
  .rotate(0.8)
  .layer(
    src(o0)
      .scale(0.88 /* slider 1 "depth": 0.6 to 0.98 */)
      .rotate(0.07 /* slider 2 "spin": -0.4 to 0.4 */)
      .mask(shape(4 /* slider 4 "sides": 3 to 10 */, 0.82))
  ) /* pad 1 "tunnel" */
  .out(o0)`,
  },
  {
    id: 'ink',
    name: 'Ink',
    code: `noise(2.5 /* slider 1 "drops": 1 to 8 */, 0.15)
  .color(0.2, 0.6, 1.3)
  .add(gradient(0.4), 0.45 /* slider 3 "wash": 0 to 1 */)
  .modulate(src(o0), 0.12 /* slider 2 "bleed": 0 to 0.4 */)
  .blend(src(o0), 0.7) /* pad 1 "linger" */
  .contrast(1.25)
  .out(o0)`,
  },
  {
    id: 'four-on-the-floor',
    name: 'Four on the floor',
    code: `bpm = 120

osc([5, 12, 30].fast(0.5), 0.1, [0.6, 1.8].smooth())
  .mult(
    shape([3, 4, 6, 20], [0.75, 0.5].smooth(0.6))
      .repeat(3 /* slider 1 "tiles": 1 to 9 */, 2 /* slider 1 "tiles": 1 to 6 */),
    1
  ) /* pad 1 "shapes" */
  .add(src(o0).scale(1.08 /* slider 2 "trails": 1 to 1.3 */).rotate(0.02 /* slider 3 "swirl": -0.2 to 0.2 */), 0.7) /* pad 2 "trails" */
  .out(o0)`,
  },
  {
    id: 'mosaic',
    name: 'Mosaic',
    code: `gradient(0.6)
  .hue(() => time * 0.05)
  .modulate(noise(1.5, 0.2), 0.5 /* slider 2 "drift": 0 to 1.5 */)
  .pixelate(32 /* slider 1 "tiles": 6 to 64 */, 18 /* slider 1 "tiles": 4 to 36 */) /* pad 1 "tiles" */
  .mult(
    shape(4, 0.85, 0.02)
      .repeat(32 /* slider 1 "tiles": 6 to 64 */, 18 /* slider 1 "tiles": 4 to 36 */),
    1
  ) /* pad 2 "gaps" */
  .out(o0)`,
  },
  {
    id: 'follow-me',
    name: 'Follow me',
    code: `osc(() => mouse.x / width * 30 + 4, 0.1, 1.3 /* slider 2 "color": 0 to 3 */)
  .kaleid(5 /* slider 1 "petals": 2 to 14 */) /* pad 1 "mirror" */
  .modulateScale(
    osc(3),
    () => mouse.y / height * 2 - 1
  )
  .out(o0)`,
  },
  {
    id: 'lava',
    name: 'Lava',
    code: `noise(1.8 /* slider 1 "blobs": 0.8 to 6 */, 0.18)
  .modulate(noise(2.4), 0.4 /* slider 2 "heat": 0 to 1.2 */)
  .thresh(0.08 /* slider 3 "level": 0.5 to -0.3 */, 0.25)
  .color(1.3, 0.35, 0.1)
  .add(
    noise(3, 0.12)
      .color(0.5, 0.05, 0.6),
    0.8
  ) /* pad 1 "glow" */
  .out(o0)`,
  },
  {
    id: 'interference',
    name: 'Interference',
    code: `osc(60 /* slider 1 "rings": 15 to 120 */, 0.02, 0.6)
  .kaleid(50)
  .diff(
    osc(60 /* slider 1 "rings": 15 to 120 */, -0.02, 0.6)
      .kaleid(50)
      .scrollX(() => Math.sin(time * 0.3) * 0.15 /* slider 2 "apart": -0.4 to 0.4 */)
  ) /* pad 1 "both" */
  .saturate(1.6)
  .out(o0)`,
  },
  {
    id: 'test-card',
    name: 'Test card',
    code: `s0.initImage("${TEST_CARD}")

src(s0)
  .modulate(
    osc(4 /* slider 1 "ripples": 1 to 20 */, 0.15)
      .rotate(0.8),
    () => Math.sin(time * 0.5) * 0.15
  ) /* pad 1 "ripples" */
  .modulateScrollX(noise(3, 0.3), 0.2 /* slider 2 "tear": 0 to 1 */) /* pad 2 "tear" */
  .out(o0)`,
  },
  {
    id: 'two-pictures',
    name: 'Two pictures',
    code: `src(o1)
  .modulate(src(o1), 0.2 /* slider 1 "smear": 0 to 0.6 */)
  .blend(src(o0).scale(1.01), 0.75) /* pad 1 "linger" */
  .out(o0)

osc(9 /* slider 2 "stripes": 3 to 30 */, 0.12, 2)
  .rotate(0, 0.1)
  .mult(voronoi(5 /* slider 3 "cells": 2 to 20 */, 0.4, 1).invert(1), 1)
  .out(o1) /* pad 2 */`,
  },
]
