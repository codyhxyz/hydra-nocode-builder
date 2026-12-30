// A chain turned into Hydra's own chain objects by calling Hydra's functions directly.
// The sketch is never evaluated as text, so a shared link cannot run anything.
import type { HydraArg, HydraChain, HydraGenerators, HydraTexture } from 'hydra-synth'
import { defOf } from '../core/catalogue.ts'
import type { FormulaEnv } from '../core/formula.ts'
import { isLive, type Block, type Chain, type TextureId, type Value } from '../core/program.ts'
import { evaluate } from '../core/values.ts'

/** Two chains with the same shape differ only in their numbers, and share one compiled shader. */
export function shapeOf(chain: Chain): string {
  return [chain.source, ...chain.transforms.filter(isLive)].map((b) => `${b.fn}${b.texture ? `:${b.texture}` : ''}${b.input ? `(${shapeOf(b.input)})` : ''}`).join('.')
}

/** Every number slot that takes part in the picture, in the order `buildChain` numbers them. */
export function slotsOf(chain: Chain): Value[] {
  return [chain.source, ...chain.transforms.filter(isLive)].flatMap((block) => [...(block.input ? slotsOf(block.input) : []), ...block.args])
}

/** Hands a number slot to Hydra. `index` counts slots as `slotsOf` does. */
export type SlotReader = (index: number) => HydraArg

export function buildChain(chain: Chain, generators: HydraGenerators, texture: (id: TextureId) => HydraTexture, slot: SlotReader): HydraChain {
  let next = 0
  const build = (c: Chain): HydraChain => {
    const args = (block: Block): HydraArg[] => {
      const nested = block.input ? [build(block.input)] : []
      const textures = block.texture ? [texture(block.texture)] : []
      return [...nested, ...textures, ...defOf(block.fn).params.map(() => slot(next++))]
    }
    const start = generators[c.source.fn]
    if (!start) throw new Error(`hydra-synth has no source ${c.source.fn}`)
    return c.transforms.filter(isLive).reduce((built, block) => {
      const given = args(block)
      const method = built[block.fn] as ((...args: HydraArg[]) => HydraChain) | undefined
      if (typeof method !== 'function') throw new Error(`hydra-synth has no function ${block.fn}`)
      return method.apply(built, given)
    }, start(...args(c.source)))
  }
  return build(chain)
}

/**
 * Slots as live values. Hydra writes plain numbers into the shader text, which would mean a new
 * shader for every pixel of a drag. Passing functions makes them uniforms instead.
 */
export const liveSlots =
  (values: { current: Value[] }, env: FormulaEnv): SlotReader =>
  (index) =>
  () => {
    const value = values.current[index]
    if (!value) throw new Error(`slot ${index} has no value`)
    return evaluate(value, env)
  }
