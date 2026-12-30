// Edits to a program. Each takes a program and returns a new one, so undo is a list of programs.
import { tidyBoard } from './board.ts'
import { defOf } from './catalogue.ts'
import { parseCode } from './parse.ts'
import { restingValue } from './values.ts'
import { chainsWithin, everyBlock, everyChain, makeBlock, makeChain, newId, num, OUTPUTS, SOURCES, type Block, type Chain, type MoverKind, type OutputId, type Program, type SourceId, type SourceInit, type Value } from './program.ts'

/** What can be picked up and carried. */
export type Payload =
  | { kind: 'transforms'; blocks: Block[] }
  | { kind: 'chain'; chain: Chain; init?: SourceInit }
  | { kind: 'mover'; mover: MoverKind; value: Value | null; origin?: { block: string; index: number } }

/** Where it can be put down. */
export type Target =
  | { kind: 'gap'; chain: string; after: string }
  | { kind: 'source'; chain: string }
  | { kind: 'mouth'; block: string }
  | { kind: 'output'; output: OutputId }
  | { kind: 'slot'; block: string; index: number }

const mapChain = (chain: Chain, edit: (chain: Chain) => Chain): Chain => {
  const edited = edit(chain)
  let changed = edited !== chain
  const transforms = edited.transforms.map((block) => {
    if (!block.input) return block
    const input = mapChain(block.input, edit)
    if (input === block.input) return block
    changed = true
    return { ...block, input }
  })
  return changed ? { ...edited, transforms } : chain
}

function mapChains(program: Program, edit: (chain: Chain) => Chain): Program {
  const outputs = { ...program.outputs }
  let changed = false
  for (const out of OUTPUTS) {
    const chain = outputs[out]
    if (!chain) continue
    const edited = mapChain(chain, edit)
    if (edited !== chain) changed = true
    outputs[out] = edited
  }
  return changed ? { ...program, outputs } : program
}

function without<T extends object>(record: T, key: keyof T): T {
  return Object.fromEntries(Object.entries(record).filter(([k]) => k !== key)) as T
}

/** Like the edits below, but a missing block or chain is a bug and says so. */
function mustChange(before: Program, after: Program, what: string): Program {
  if (after === before) throw new Error(`${what} is not in the program`)
  return after
}

export function updateBlock(program: Program, id: string, edit: (block: Block) => Block): Program {
  const after = mapChains(program, (chain) => {
    if (chain.source.id === id) return { ...chain, source: edit(chain.source) }
    if (!chain.transforms.some((b) => b.id === id)) return chain
    return { ...chain, transforms: chain.transforms.map((b) => (b.id === id ? edit(b) : b)) }
  })
  return mustChange(program, after, `block ${id}`)
}

export const setArg = (program: Program, id: string, index: number, value: Value): Program =>
  updateBlock(program, id, (block) => {
    if (index < 0 || index >= block.args.length) throw new Error(`${block.fn} has no slot ${index}`)
    return { ...block, args: block.args.map((arg, i) => (i === index ? value : arg)) }
  })

export interface Place {
  chain: Chain
  block: Block
  /** 0 is the source. */
  index: number
  /** The block whose mouth holds the chain, or the output it is sent to. */
  holder: { block: Block } | { output: OutputId }
}

export function find(program: Program, id: string): Place | null {
  const search = (chain: Chain, holder: Place['holder']): Place | null => {
    if (chain.source.id === id) return { chain, block: chain.source, index: 0, holder }
    for (const [i, block] of chain.transforms.entries()) {
      if (block.id === id) return { chain, block, index: i + 1, holder }
      const inside = block.input ? search(block.input, { block }) : null
      if (inside) return inside
    }
    return null
  }
  for (const out of OUTPUTS) {
    const chain = program.outputs[out]
    const place = chain ? search(chain, { output: out }) : null
    if (place) return place
  }
  return null
}

/** Same blocks with fresh identities, for duplicating. */
export const copyChain = (chain: Chain): Chain => ({ id: newId(), source: copyBlock(chain.source), transforms: chain.transforms.map(copyBlock) })
export const copyBlock = (block: Block): Block => ({ ...block, id: newId(), ...(block.input ? { input: copyChain(block.input) } : {}) })

/** Takes a block out. A source takes its whole stack along, because a stack cannot do without one. */
function detach(program: Program, id: string): Program {
  const place = find(program, id)
  if (!place) throw new Error(`block ${id} is not in the program`)
  if (place.index > 0) return mapChains(program, (chain) => (chain.id === place.chain.id ? { ...chain, transforms: chain.transforms.filter((b) => b.id !== id) } : chain))
  const { holder } = place
  if ('block' in holder) return updateBlock(program, holder.block.id, (block) => ({ ...block, input: null }))
  return { ...program, outputs: without(program.outputs, holder.output) }
}

/** The picture is never blank: with no stack left, a plain one appears, and the screen shows a stack that exists. */
function settle(program: Program): Program {
  let { outputs, shown } = program
  const used = OUTPUTS.filter((out) => outputs[out])
  if (used.length === 0) {
    outputs = { o0: makeChain(makeBlock('osc', { args: [{ kind: 'number', value: 10 }] })) }
    shown = 'o0'
  } else if (shown !== 'all' && !outputs[shown]) shown = used[0] as OutputId
  return tidyBoard(dropUnusedSources(outputs === program.outputs && shown === program.shown ? program : { ...program, outputs, shown }))
}

/** Cameras and screens switch off once no block reads them. */
function dropUnusedSources(program: Program): Program {
  const read = new Set<string>()
  for (const block of everyBlock(program)) if (block.texture) read.add(block.texture)
  const unused = SOURCES.filter((id) => program.sources[id] && !read.has(id))
  if (unused.length === 0) return program
  return { ...program, sources: unused.reduce(without, program.sources) }
}

export const remove = (program: Program, id: string): Program => settle(detach(program, id))

export const freeOutput = (program: Program): OutputId | null => OUTPUTS.find((out) => !program.outputs[out]) ?? null
export const freeSource = (program: Program): SourceId | null => SOURCES.find((id) => !program.sources[id]) ?? null

/** Whether the payload fits the target's shape. */
export function fits(program: Program, payload: Payload, target: Target): boolean {
  switch (target.kind) {
    case 'gap':
      return payload.kind === 'transforms'
    case 'source':
    case 'mouth':
    case 'output':
      return payload.kind === 'chain' && (!payload.init || freeSource(program) !== null)
    case 'slot':
      return payload.kind === 'mover'
  }
}

/** Puts something down. `from` is the block it was picked up from, when it was already in the program. */
export function drop(program: Program, payload: Payload, target: Target, from: string | null, moverFor: (block: Block, index: number) => Value): Program {
  if (!fits(program, payload, target)) throw new Error(`a ${payload.kind} does not fit a ${target.kind}`)
  if (payload.kind === 'transforms' && target.kind === 'gap') return dropTransforms(program, payload.blocks, target, from)
  if (payload.kind === 'mover' && target.kind === 'slot') {
    const place = find(program, target.block)
    if (!place) throw new Error(`block ${target.block} is not in the program`)
    const { origin, value } = payload
    if (origin && value) program = setArg(program, origin.block, origin.index, num(restingValue(value)))
    return setArg(program, target.block, target.index, value ?? moverFor(place.block, target.index))
  }
  if (payload.kind !== 'chain') throw new Error(`a ${payload.kind} cannot be dropped`)
  return dropChain(program, payload, target, from)
}

function dropTransforms(program: Program, blocks: Block[], target: Extract<Target, { kind: 'gap' }>, from: string | null): Program {
  const moving = new Set(blocks.map((b) => b.id))
  let after = target.after
  if (from) {
    // Dropping right behind itself means staying put: walk up to the block before the moving ones.
    const chain = [...everyChain(program)].find((c) => c.id === target.chain)
    const order = chain ? [chain.source, ...chain.transforms] : []
    let i = order.findIndex((b) => b.id === after)
    while (i > 0 && moving.has(order[i]?.id ?? '')) i--
    after = order[i]?.id ?? after
    for (const id of moving) program = detach(program, id)
  }
  const next = mapChains(program, (chain) => {
    if (chain.id !== target.chain) return chain
    const at = chain.source.id === after ? 0 : chain.transforms.findIndex((b) => b.id === after) + 1
    if (at === 0 && chain.source.id !== after) throw new Error(`block ${after} is not in chain ${chain.id}`)
    return { ...chain, transforms: [...chain.transforms.slice(0, at), ...blocks, ...chain.transforms.slice(at)] }
  })
  return settle(mustChange(program, next, `chain ${target.chain}`))
}

function dropChain(program: Program, payload: Extract<Payload, { kind: 'chain' }>, target: Target, from: string | null): Program {
  let { chain } = payload
  if (from) program = detach(program, from)
  if (payload.init) {
    const id = freeSource(program)
    if (!id) throw new Error('all four external sources are in use')
    program = { ...program, sources: { ...program.sources, [id]: payload.init } }
    chain = { ...chain, source: { ...chain.source, texture: id } }
  }
  if (target.kind === 'output') return settle({ ...program, outputs: { ...program.outputs, [target.output]: chain } })
  if (target.kind === 'mouth') return settle(updateBlock(program, target.block, (block) => ({ ...block, input: chain })))
  if (target.kind !== 'source') throw new Error(`a chain cannot go into a ${target.kind}`)
  // Only the source is swapped: what the arriving chain does comes first, then what was already there.
  const next = mapChains(program, (c) => (c.id === target.chain ? { id: c.id, source: chain.source, transforms: [...chain.transforms, ...c.transforms] } : c))
  return settle(mustChange(program, next, `chain ${target.chain}`))
}

/** Moves a block one place up or down in its stack. */
export function nudge(program: Program, id: string, by: -1 | 1): Program {
  const place = find(program, id)
  if (!place || place.index === 0) return program
  const from = place.index - 1
  const to = from + by
  if (to < 0 || to >= place.chain.transforms.length) return program
  return tidyBoard(
    mapChains(program, (chain) => {
      if (chain.id !== place.chain.id) return chain
      const transforms = [...chain.transforms]
      transforms.splice(to, 0, ...transforms.splice(from, 1))
      return { ...chain, transforms }
    }),
  )
}

/** Copies a block directly beneath itself, or a whole stack to a free output. Null when there is no room. */
export function duplicate(program: Program, id: string): { program: Program; copy: string } | null {
  const place = find(program, id)
  if (!place) return null
  if (place.index === 0) {
    const output = freeOutput(program)
    if (!output) return null
    const chain = copyChain(place.chain)
    return { program: { ...program, outputs: { ...program.outputs, [output]: chain } }, copy: chain.source.id }
  }
  const copy = copyBlock(place.block)
  return { program: dropTransforms(program, [copy], { kind: 'gap', chain: place.chain.id, after: id }, null), copy: copy.id }
}

/** Gives the blocks of a re-read program the identities they had, so selection survives typing in the code. */
export function keepIds(before: Program, after: Program): Program {
  const known = new Map<string, string>()
  const same = (a: Block, b: Block): Block => {
    if (a.fn !== b.fn) return b
    known.set(b.id, a.id)
    return { ...b, id: a.id, ...(a.input && b.input ? { input: match(a.input, b.input) } : {}) }
  }
  const match = (a: Chain, b: Chain): Chain => ({
    id: a.id,
    source: same(a.source, b.source),
    transforms: b.transforms.map((block, i) => (a.transforms[i] ? same(a.transforms[i], block) : block)),
  })
  const outputs = { ...after.outputs }
  for (const out of OUTPUTS) {
    const [a, b] = [before.outputs[out], after.outputs[out]]
    if (a && b) outputs[out] = match(a, b)
  }
  const named = <T extends { block: string }>(place: T): T => ({ ...place, block: known.get(place.block) ?? place.block })
  const board = {
    sliders: after.board.sliders.map((s) => ({ ...s, moves: s.moves.map(named) })),
    pads: after.board.pads.map((p) => ({ ...p, flips: p.flips.map((f) => ('block' in f ? named(f) : f)) })),
  }
  return { ...after, outputs, board }
}

/** Reads code this app wrote itself, where anything unreadable is a bug. */
export function program(code: string): Program {
  const { program, issues } = parseCode(code)
  if (!program || issues.length) throw new Error(`cannot read ${code}\n${issues.map((i) => `${i.message}: ${i.code}`).join('\n')}`)
  return program
}

/** One chain from code this app wrote itself. */
export function chainFrom(code: string): Chain {
  const { o0 } = program(`${code}.out()`).outputs
  if (!o0) throw new Error(`no chain in ${code}`)
  return o0
}

export const containsBlock = (chain: Chain, id: string): boolean => [...chainsWithin(chain)].some((c) => c.source.id === id || c.transforms.some((b) => b.id === id))
export const isTransform = (block: Block): boolean => defOf(block.fn).kind !== 'source'
