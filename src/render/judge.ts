// Looks at a sketch before a person does. Runs it for a moment at postage-stamp size and measures
// what is on it, so "surprise me" never shows a black, flat, frozen or flickering picture.
import type Hydra from 'hydra-synth'
import type { FormulaEnv } from '../core/formula.ts'
import { OUTPUTS, type Program, type Value } from '../core/program.ts'
import { buildChain, liveSlots, slotsOf } from './build.ts'

const WIDTH = 64
const HEIGHT = 36
const FRAME = 1 / 30
/** Seconds after the start at which a sketch is looked at, since a moving number can pass through a dull value. */
const MOMENTS = [0, 2.3, 5.9]

export interface Verdict {
  /** Average brightness, 0 to 1. */
  light: number
  /** Spread across the picture, for each colour alone: a rainbow can be equally bright all over. */
  contrast: number
  /** Average distance between the strongest and weakest colour channel. */
  color: number
  /** How much neighbouring pixels differ. High means noise or lines too fine to see. */
  grain: number
  /** Change over half a second. */
  motion: number
  /** Change between two neighbouring frames, averaged. High means flicker. */
  flicker: number
}

/** `time` is when the sketch would come on screen. */
export function measure(hydra: Hydra, program: Program, time: number): Verdict[] {
  const { regl, generator } = hydra
  const env: FormulaEnv = { time, bpm: program.bpm, width: WIDTH, height: HEIGHT, mouse: { x: WIDTH / 2, y: HEIGHT / 2 }, fft: [0.3, 0.3, 0.3, 0.3] }
  const used = OUTPUTS.flatMap((out, i) => {
    const chain = program.outputs[out]
    const output = hydra.o[i]
    if (!output) throw new Error(`no output ${out}`)
    output.resize(WIDTH, HEIGHT)
    for (const fbo of output.fbos) regl.clear({ color: [0, 0, 0, 0], framebuffer: fbo })
    if (!chain) return []
    const values: { current: Value[] } = { current: slotsOf(chain) }
    const texture = (id: string) => {
      const found = hydra.o[OUTPUTS.indexOf(id as never)]
      if (!found) throw new Error(`${id} cannot be judged`)
      return found
    }
    output.render(buildChain(chain, generator.generators, texture, liveSlots(values, env)).glsl())
    return [output]
  })
  const shown = hydra.o[Math.max(0, OUTPUTS.indexOf(program.shown as never))]
  if (!shown) throw new Error('nothing is shown')

  return MOMENTS.map((moment) => {
    env.time = time + moment
    const frames: Uint8Array[] = []
    for (let frame = 0; frame < 40; frame++) {
      env.time += FRAME
      for (const output of used) output.tick({ time: env.time, bpm: env.bpm, resolution: [WIDTH, HEIGHT] })
      // The last sixteen frames are looked at. The ones before let feedback build up.
      if (frame >= 24) frames.push(regl.read({ framebuffer: shown.getCurrent() }) as Uint8Array)
    }
    return verdictOf(frames)
  })
}

/** Works on RGBA frames in time order. */
export function verdictOf(frames: Uint8Array[]): Verdict {
  const last = frames.at(-1)
  const first = frames[0]
  if (!last || !first) throw new Error('no frames to judge')
  const pixels = last.length / 4
  const luma = (data: Uint8Array, i: number) => ((data[i * 4] ?? 0) * 0.3 + (data[i * 4 + 1] ?? 0) * 0.59 + (data[i * 4 + 2] ?? 0) * 0.11) / 255
  let light = 0
  const sums = [0, 0, 0]
  const squares = [0, 0, 0]
  let color = 0
  let grain = 0
  for (let i = 0; i < pixels; i++) {
    const y = luma(last, i)
    light += y
    const rgb = [last[i * 4] ?? 0, last[i * 4 + 1] ?? 0, last[i * 4 + 2] ?? 0]
    rgb.forEach((v, channel) => {
      sums[channel] = (sums[channel] ?? 0) + v / 255
      squares[channel] = (squares[channel] ?? 0) + (v / 255) ** 2
    })
    color += (Math.max(...rgb) - Math.min(...rgb)) / 255
    if (i % WIDTH > 0) grain += Math.abs(y - luma(last, i - 1))
  }
  light /= pixels
  const change = (a: Uint8Array, b: Uint8Array): number => {
    let sum = 0
    for (let i = 0; i < a.length; i++) sum += i % 4 === 3 ? 0 : Math.abs((a[i] ?? 0) - (b[i] ?? 0))
    return sum / (pixels * 3 * 255)
  }
  const flicker = frames.slice(1).reduce((sum, frame, i) => sum + change(frames[i] as Uint8Array, frame), 0) / (frames.length - 1)
  const contrast = sums.reduce((all, sum, channel) => all + Math.sqrt(Math.max(0, (squares[channel] ?? 0) / pixels - (sum / pixels) ** 2)), 0) / 3
  return { light, contrast, color: color / pixels, grain: grain / pixels, motion: change(first, last), flicker }
}

/** 1 when a value is inside the range, falling to 0 as it leaves it by `slack`. */
const within = (value: number, low: number, high: number, slack: number): number => Math.max(0, 1 - Math.max(low - value, 0, value - high) / slack)

/** 0 to 1. A picture that fails on any one count scores near 0, and a sketch is as good as its worst moment. */
export const score = (moments: Verdict[]): number => Math.min(...moments.map(scoreOf))
const scoreOf = (v: Verdict): number =>
  within(v.light, 0.26, 0.68, 0.1) * within(v.contrast, 0.12, 0.4, 0.08) * within(v.color, 0.2, 1, 0.15) * within(v.grain, 0.016, 0.11, 0.008) * within(v.motion, 0.02, 1, 0.015) * within(v.flicker, 0, 0.05, 0.03)
