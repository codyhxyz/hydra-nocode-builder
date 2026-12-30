// Starter sketches, written as the Hydra code they are. Each one shows off a different idea.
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
    code: `osc(6, 0.08, 1.1)
  .modulate(noise(2, 0.12), 0.35)
  .modulateRotate(osc(2, 0.05), 0.6)
  .saturate(1.4)
  .out(o0)`,
  },
  {
    id: 'rose-window',
    name: 'Rose window',
    code: `voronoi(9, 0.3, 0.7)
  .color(0.9, 0.25, 0.8)
  .add(osc(5, 0.05, 1.8), 0.55)
  .modulateScale(osc(3), 0.5)
  .kaleid(8)
  .contrast(1.5)
  .out(o0)`,
  },
  {
    id: 'stage-lights',
    name: 'Stage lights',
    code: `osc(18, 0.04, 0.9)
  .mult(osc(14, 0.05, 1.7).rotate(1.57), 1)
  .contrast(1.5)
  .rotate(() => Math.sin(time * 0.2) * 0.4)
  .out(o0)`,
  },
  {
    id: 'tunnel',
    name: 'Tunnel',
    code: `osc(9, 0.12, 1.5)
  .rotate(0.8)
  .layer(
    src(o0)
      .scale(0.88)
      .rotate(0.07)
      .mask(shape(4, 0.82))
  )
  .out(o0)`,
  },
  {
    id: 'ink',
    name: 'Ink',
    code: `noise(2.5, 0.15)
  .color(0.2, 0.6, 1.3)
  .add(gradient(0.4), 0.45)
  .modulate(src(o0), 0.12)
  .blend(src(o0), 0.7)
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
      .repeat(3, 2),
    1
  )
  .add(src(o0).scale(1.08).rotate(0.02), 0.7)
  .out(o0)`,
  },
  {
    id: 'mosaic',
    name: 'Mosaic',
    code: `gradient(0.6)
  .hue(() => time * 0.05)
  .modulate(noise(1.5, 0.2), 0.5)
  .pixelate(32, 18)
  .mult(
    shape(4, 0.85, 0.02)
      .repeat(32, 18),
    1
  )
  .out(o0)`,
  },
  {
    id: 'follow-me',
    name: 'Follow me',
    code: `osc(() => mouse.x / width * 30 + 4, 0.1, 1.3)
  .kaleid(5)
  .modulateScale(
    osc(3),
    () => mouse.y / height * 2 - 1
  )
  .out(o0)`,
  },
  {
    id: 'lava',
    name: 'Lava',
    code: `noise(1.8, 0.18)
  .modulate(noise(2.4), 0.4)
  .thresh(0.08, 0.25)
  .color(1.3, 0.35, 0.1)
  .add(
    noise(3, 0.12)
      .color(0.5, 0.05, 0.6),
    0.8
  )
  .out(o0)`,
  },
  {
    id: 'interference',
    name: 'Interference',
    code: `osc(60, 0.02, 0.6)
  .kaleid(50)
  .diff(
    osc(60, -0.02, 0.6)
      .kaleid(50)
      .scrollX(() => Math.sin(time * 0.3) * 0.15)
  )
  .saturate(1.6)
  .out(o0)`,
  },
  {
    id: 'test-card',
    name: 'Test card',
    code: `s0.initImage("${TEST_CARD}")

src(s0)
  .modulate(
    osc(4, 0.15)
      .rotate(0.8),
    () => Math.sin(time * 0.5) * 0.15
  )
  .modulateScrollX(noise(3, 0.3), 0.2)
  .out(o0)`,
  },
  {
    id: 'two-pictures',
    name: 'Two pictures',
    code: `src(o1)
  .modulate(src(o1), 0.2)
  .blend(src(o0).scale(1.01), 0.75)
  .out(o0)

osc(9, 0.12, 2)
  .rotate(0, 0.1)
  .mult(voronoi(5, 0.4, 1).invert(1), 1)
  .out(o1)`,
  },
]
