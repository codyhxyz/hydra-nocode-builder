// The program a person builds. The types carry Hydra's grammar: a chain always starts with a
// source, transforms sit beneath it, and only blend and modulate blocks hold another chain.
import { defOf } from './catalogue.ts'
import type { FormulaCode } from './formula.ts'

export const OUTPUTS = ['o0', 'o1', 'o2', 'o3'] as const
export const SOURCES = ['s0', 's1', 's2', 's3'] as const
export type OutputId = (typeof OUTPUTS)[number]
export type SourceId = (typeof SOURCES)[number]
export type TextureId = OutputId | SourceId

export const isOutput = (id: string): id is OutputId => (OUTPUTS as readonly string[]).includes(id)
export const isSource = (id: string): id is SourceId => (SOURCES as readonly string[]).includes(id)

/** What can sit in a number slot. */
export type Value =
  | { kind: 'number'; value: number }
  | { kind: 'steps'; values: number[]; fast: number; smooth: number; ease: string | null; offset: number }
  | { kind: 'wave'; low: number; high: number; speed: number }
  | { kind: 'climb'; from: number; speed: number }
  | { kind: 'mouse'; axis: 'x' | 'y'; low: number; high: number }
  | { kind: 'sound'; band: number; low: number; high: number }
  | { kind: 'formula'; code: FormulaCode }
export type MoverKind = Exclude<Value['kind'], 'number'>

export interface Block {
  id: string
  fn: string
  args: Value[]
  /** Switched-off blocks stay in place and are written as comments. */
  on: boolean
  /** Only on `src`. */
  texture?: TextureId
  /** Only on blend and modulate blocks. Null is an empty mouth, which counts as switched off. */
  input?: Chain | null
}

export interface Chain {
  id: string
  source: Block
  transforms: Block[]
}

export type SourceInit =
  | { kind: 'camera'; index: number }
  | { kind: 'screen' }
  | { kind: 'image'; url: string }
  | { kind: 'video'; url: string }

/**
 * A number on a slider, and what it is with the slider all the way down and all the way up.
 * `block` is a block's id with `index` its slot, or the sketch's own `speed` or `bpm`.
 */
export interface Move {
  block: string
  index: number
  low: number
  high: number
}
/** Something a pad switches: a block's light, or which output is on screen. */
export type Flip = { block: string } | { show: OutputId }

/** `slot` is the control's place, 1 to 8. It stays put when others go, so a knob on a desk keeps its meaning. */
export interface Slider {
  slot: number
  /** Empty until the person names it. */
  name: string
  moves: Move[]
}
export interface Pad {
  slot: number
  name: string
  flips: Flip[]
}
/** What a person picked to play this sketch with. */
export interface Board {
  sliders: Slider[]
  pads: Pad[]
}

export interface Program {
  outputs: Partial<Record<OutputId, Chain>>
  shown: OutputId | 'all'
  sources: Partial<Record<SourceId, SourceInit>>
  speed: number
  bpm: number
  /** Comments from the top of a pasted sketch, such as its author and licence. */
  notes: string[]
  board: Board
}

export const DEFAULT_SPEED = 1
export const DEFAULT_BPM = 30

let lastId = 0
export const newId = (): string => `b${++lastId}`

/** Hydra writes numbers into GLSL as text and cannot take exponents, so numbers stay plain decimals. */
export function tidy(value: number): number {
  if (!Number.isFinite(value)) throw new Error(`${value} is not a number Hydra can use`)
  const rounded = Math.round(Math.min(1e9, Math.max(-1e9, value)) * 1e6) / 1e6
  return rounded === 0 ? 0 : rounded
}

export const num = (value: number): Value => ({ kind: 'number', value: tidy(value) })

export interface BlockParts {
  args?: Value[]
  on?: boolean
  texture?: TextureId
  input?: Chain | null
}

export function makeBlock(fn: string, parts: BlockParts = {}): Block {
  const def = defOf(fn)
  const given = parts.args ?? []
  const block: Block = {
    id: newId(),
    fn,
    args: def.params.map((param, i) => given[i] ?? num(param.default)),
    on: parts.on ?? true,
  }
  if (def.takesTexture) block.texture = parts.texture ?? 'o0'
  if (def.takesChain) block.input = parts.input ?? null
  return block
}

export const makeChain = (source: Block, transforms: Block[] = []): Chain => {
  if (defOf(source.fn).kind !== 'source') throw new Error(`${source.fn} cannot start a chain`)
  return { id: newId(), source, transforms }
}

export const emptyProgram = (): Program => ({
  outputs: {},
  shown: 'o0',
  sources: {},
  speed: DEFAULT_SPEED,
  bpm: DEFAULT_BPM,
  notes: [],
  board: { sliders: [], pads: [] },
})

/** A block takes part in the picture when it is switched on and its mouth, if any, is filled. */
export const isLive = (block: Block): boolean => block.on && block.input !== null

export const blocksOf = (chain: Chain): Block[] => [chain.source, ...chain.transforms]

export function* everyChain(program: Program): Generator<Chain> {
  for (const out of OUTPUTS) {
    const chain = program.outputs[out]
    if (chain) yield* chainsWithin(chain)
  }
}

export function* chainsWithin(chain: Chain): Generator<Chain> {
  yield chain
  for (const block of chain.transforms) if (block.input) yield* chainsWithin(block.input)
}

export function* everyBlock(program: Program): Generator<Block> {
  for (const chain of everyChain(program)) yield* blocksOf(chain)
}
