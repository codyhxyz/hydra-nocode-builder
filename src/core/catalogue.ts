// The block catalogue, read out of hydra-synth's own function definitions.
// Names, kinds, parameters and defaults come from there; nothing here retypes them.
import hydraFunctions from 'hydra-synth/src/glsl/glsl-functions.js'

/** The five kinds of Hydra function. A block's shape is decided by its kind. */
export type Kind = 'source' | 'geometry' | 'color' | 'blend' | 'modulate'

const KIND_OF_TYPE: Record<string, Kind> = {
  src: 'source',
  coord: 'geometry',
  color: 'color',
  combine: 'blend',
  combineCoord: 'modulate',
}

export interface Param {
  name: string
  default: number
}

export interface BlockDef {
  name: string
  kind: Kind
  /** Number slots, in Hydra's argument order. */
  params: Param[]
  /** True for `src`, whose first argument is an output or an external source. */
  takesTexture: boolean
  /** True for blend and modulate blocks, whose first argument is another chain. */
  takesChain: boolean
}

function derive(): { blocks: Map<string, BlockDef>; unusable: Set<string> } {
  const blocks = new Map<string, BlockDef>()
  const unusable = new Set<string>()
  for (const fn of hydraFunctions()) {
    const kind = KIND_OF_TYPE[fn.type]
    if (!kind) throw new Error(`hydra-synth function ${fn.name} has the unknown type "${fn.type}"`)
    // A vec4 input cannot be filled from a sketch: formatArguments rejects numbers and arrays for it,
    // and a chain there does not compile. In 1.4.0 that is only `sum`, an internal conversion helper.
    if (fn.inputs.some((input) => input.type === 'vec4')) {
      unusable.add(fn.name)
      continue
    }
    const params: Param[] = []
    let takesTexture = false
    for (const input of fn.inputs) {
      if (input.type === 'sampler2D') takesTexture = true
      else if (input.type === 'float' && typeof input.default === 'number') params.push({ name: input.name, default: input.default })
      else throw new Error(`hydra-synth function ${fn.name} has the unknown input ${input.type} ${input.name}`)
    }
    const takesChain = kind === 'blend' || kind === 'modulate'
    blocks.set(fn.name, { name: fn.name, kind, params, takesTexture, takesChain })
  }
  return { blocks, unusable }
}

const derived = derive()

export const CATALOGUE: ReadonlyMap<string, BlockDef> = derived.blocks
export const UNUSABLE: ReadonlySet<string> = derived.unusable

export function defOf(name: string): BlockDef {
  const def = CATALOGUE.get(name)
  if (!def) throw new Error(`Hydra has no function "${name}"`)
  return def
}
