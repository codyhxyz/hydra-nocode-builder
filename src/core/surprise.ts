// Random sketches. The grammar makes every one valid; the ranges and the recipe keep them near
// things that look good, and the judge in src/render/judge.ts throws out the dull ones.
import { defOf } from './catalogue.ts'
import { rangeOf } from './looks.ts'
import { emptyProgram, makeBlock, makeChain, num, type Block, type Chain, type Program, type Value } from './program.ts'

export type Random = () => number

/** A small seeded generator (mulberry32), so a sketch can be made again in a test. */
export function seeded(seed: number): Random {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), a | 1)
    t = (t + Math.imul(t ^ (t >>> 7), t | 61)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function surpriseProgram(random: Random): Program {
  const between = (low: number, high: number, digits = 2): number => Number((low + random() * (high - low)).toFixed(digits))
  const whole = (low: number, high: number): number => Math.floor(between(low, high + 0.999, 6))
  const either = (value: number): number => (random() < 0.5 ? -value : value)
  const chance = (p: number): boolean => random() < p
  const pick = <T>(choices: readonly (readonly [weight: number, make: () => T])[]): T => {
    let at = random() * choices.reduce((sum, [weight]) => sum + weight, 0)
    for (const [weight, make] of choices) if ((at -= weight) <= 0) return make()
    throw new Error('nothing to pick from')
  }
  const block = (fn: string, args: number[] = [], input?: Chain): Block => makeBlock(fn, { args: args.map(num), ...(input ? { input } : {}) })
  const feedback = (): Block => makeBlock('src', { texture: 'o0' })

  const source = (): Block =>
    pick([
      [5, () => block('osc', [between(3, 30, 1), either(between(0.03, 0.15)), between(0.6, 2.4)])],
      [2, () => block('voronoi', [between(3, 14, 1), between(0.2, 0.6), between(0.4, 1.4)])],
      [2, () => block('noise', [between(2, 6, 1), between(0.1, 0.4)])],
      [1.5, () => block('gradient', [between(0.2, 1)])],
      [1.5, () => block('shape', [whole(3, 8), between(0.25, 0.5), between(0.01, 0.4)])],
    ])
  const move = (): Block =>
    pick([
      [3, () => block('kaleid', [whole(3, 9)])],
      [3, () => block('rotate', [between(0, 3), either(between(0.03, 0.15))])],
      [2, () => block('repeat', [whole(2, 5), whole(2, 4)])],
      [1, () => block('scale', [between(0.5, 2)])],
      [1, () => block('scrollX', [0, either(between(0.03, 0.15))])],
      [0.6, () => block('pixelate', [whole(16, 80), whole(10, 50)])],
    ])
  const simple = (): Chain => makeChain(source(), chance(0.35) ? [move()] : [])
  const warp = (): Block =>
    pick([
      [4, () => block('modulate', [between(0.05, 0.5)], simple())],
      [2, () => block('modulateRotate', [either(between(0.3, 2))], simple())],
      [2, () => block('modulateScale', [either(between(0.3, 1.5)), 1], simple())],
      [1, () => block('modulateRepeat', [whole(2, 5), whole(2, 5), 0.5, 0.5], simple())],
      [1, () => block('modulatePixelate', [between(10, 60, 0), whole(8, 40)], simple())],
      [1, () => block('modulateScrollX', [between(0.1, 0.5), 0], simple())],
      [1, () => block('modulate', [between(0.02, 0.12)], makeChain(feedback()))],
    ])
  const mix = (): Block =>
    pick([
      [3, () => block('diff', [], simple())],
      [3, () => block('mult', [between(0.6, 1)], simple())],
      [2, () => block('blend', [between(0.3, 0.6)], simple())],
      [2, () => block('add', [between(0.3, 0.7)], simple())],
      [1, () => block('layer', [], makeChain(block('shape', [whole(3, 8), between(0.25, 0.45), 0.01]), [block('color', [between(0.4, 1), between(0.1, 1), between(0.1, 1)]), block('luma', [0.1])]))],
    ])
  const tint = (): Block => block('color', [between(0.4, 1.6), between(0.1, 1.2), between(0.4, 1.8)])
  const color = (): Block =>
    pick([
      [3, tint],
      [2, () => block('saturate', [between(1.4, 2.6)])],
      [2, () => block('hue', [between(0, 1)])],
      [2, () => block('colorama', [between(0.05, 0.5)])],
      [2, () => block('contrast', [between(1.1, 1.7)])],
      [1, () => block('posterize', [whole(3, 7), 0.6])],
      [0.6, () => block('invert')],
    ])
  const trail = (): Block => block('blend', [between(0.5, 0.85)], makeChain(feedback(), [block('scale', [between(1.005, 1.05, 3)]), ...(chance(0.5) ? [block('rotate', [either(between(0.005, 0.03, 3))])] : [])]))

  const start = source()
  const grey = ['voronoi', 'noise', 'shape'].includes(start.fn)
  const transforms = [
    ...(chance(0.5) ? [move()] : []),
    ...(grey ? [tint()] : []),
    warp(),
    ...(chance(0.4) ? [mix()] : []),
    ...(chance(0.25) ? [warp()] : []),
    color(),
    ...(chance(0.25) ? [move()] : []),
    ...(chance(0.25) ? [trail()] : []),
  ]
  const chain = makeChain(start, transforms)

  // One number, sometimes two, moves by itself. Counts stay whole, because they jump otherwise.
  for (let i = whole(1, 2); i > 0; i--) {
    const blocks = [chain.source, ...chain.transforms]
    const at = blocks[Math.floor(random() * blocks.length)]
    if (!at || at.args.length === 0) continue
    const slot = Math.floor(random() * at.args.length)
    const param = defOf(at.fn).params[slot]
    const arg = at.args[slot]
    if (!param || arg?.kind !== 'number' || rangeOf(at.fn, param.name).step === 1) continue
    at.args[slot] = moving(arg.value, rangeOf(at.fn, param.name))
  }
  function moving(value: number, range: { min: number; max: number }): Value {
    // Narrower than a mover dropped by hand, so the sketch keeps the look it was given.
    const near = { min: Math.max(range.min, value - (range.max - range.min) * 0.12), max: Math.min(range.max, value + (range.max - range.min) * 0.12) }
    const low = Number(near.min.toFixed(2))
    const high = Number(near.max.toFixed(2))
    return pick<Value>([
      [3, () => ({ kind: 'wave', low, high, speed: between(0.2, 0.9) })],
      [2, () => ({ kind: 'steps', values: [low, Number(value.toFixed(2)), high], fast: between(0.3, 1, 1), smooth: chance(0.6) ? 1 : 0, ease: null, offset: 0 })],
    ])
  }
  return { ...emptyProgram(), outputs: { o0: chain } }
}
