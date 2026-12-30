// What a person can do, shared by the mouse, the keyboard and the palette.
import { defOf } from '../core/catalogue.ts'
import { toCode } from '../core/codegen.ts'
import { drop, duplicate, find, freeOutput, freeSource, nudge, program as read, remove, setArg, updateBlock, type Payload, type Target } from '../core/edit.ts'
import { parseFormula } from '../core/formula.ts'
import { hydraLink, shareLink } from '../core/links.ts'
import { freshBlock, rangeOf } from '../core/looks.ts'
import { makeChain, tidy, type Block, type MoverKind, type OutputId, type Program, type SourceId, type SourceInit, type Value } from '../core/program.ts'
import { moverAround, restingValue } from '../core/values.ts'
import { asksFirst } from '../render/media.ts'
import { media, snapshot } from './engine.ts'
import { change, getState, newGesture, notify, save, setState } from './store.ts'

/** The mover a slot gets, set around the number that is there. */
export function moverForSlot(kind: MoverKind, block: Block, index: number): Value {
  const param = defOf(block.fn).params[index]
  const current = block.args[index]
  if (!param || !current) throw new Error(`${block.fn} has no slot ${index}`)
  const value = restingValue(current)
  const range = rangeOf(block.fn, param.name)
  const reach = tidy(Math.round((range.max - range.min) * 15) / 100)
  return moverAround(kind, value, range, parseFormula(`${tidy(value)} + ${reach} * Math.sin(time) * Math.cos(time * 0.7)`))
}

export function dropped(program: Program, payload: Payload, target: Target, from: string | null): Program {
  return drop(program, payload, target, from, (block, index) => {
    if (payload.kind !== 'mover') throw new Error('only movers fill slots')
    return moverForSlot(payload.mover, block, index)
  })
}

/** The block to select once the payload has landed. */
const landed = (payload: Payload, target: Target): string | null => {
  if (payload.kind === 'transforms') return payload.blocks[0]?.id ?? null
  if (payload.kind === 'chain') return payload.chain.source.id
  return target.kind === 'slot' ? target.block : null
}

export function commitDrop(payload: Payload, target: Target, from: string | null): void {
  newGesture()
  const next = dropped(getState().program, payload, target, from)
  change(next, { patch: { drag: null, preview: null, editing: null, selected: landed(payload, target), ...(target.kind === 'slot' ? { slot: { block: target.block, index: target.index } } : {}) } })
  startWhatWasAsked(payload)
}

/** A camera, screen or microphone that was just put in by hand may ask for permission right away. */
function startWhatWasAsked(payload: Payload): void {
  const { program, media: states } = getState()
  if (payload.kind === 'chain' && payload.init && asksFirst(payload.init)) {
    const id = find(program, payload.chain.source.id)?.block.texture
    if (id) void media.start(id as SourceId)
  }
  if (payload.kind === 'mover' && payload.mover === 'sound' && states.sound.status === 'off') void media.startSound()
}

/** Puts a palette tile where it makes sense without dragging. */
export function place(payload: Payload): void {
  const { program, selected, slot } = getState()
  const here = selected ? find(program, selected) : null
  if (payload.kind === 'mover') {
    if (!slot || !find(program, slot.block)) return notify('Pick a number first')
    return commitDrop(payload, { kind: 'slot', ...slot }, null)
  }
  if (payload.kind === 'chain') {
    if (payload.init && !freeSource(program)) return notify('All four external sources are in use')
    const empty = here?.block.input === null ? here.block : null
    const chain = here?.chain ?? shownChain(program)
    return commitDrop(payload, empty ? { kind: 'mouth', block: empty.id } : { kind: 'source', chain: chain.id }, null)
  }
  if (payload.kind === 'transforms') {
    const chain = here?.chain ?? shownChain(program)
    const after = here?.block ?? chain.transforms.at(-1) ?? chain.source
    commitDrop(payload, { kind: 'gap', chain: chain.id, after: after.id }, null)
  }
}

/** The stack the picture is made from. With all four on screen, the first one. */
export function shownChain(program: Program) {
  const chain = program.shown === 'all' ? Object.values(program.outputs)[0] : program.outputs[program.shown]
  if (!chain) throw new Error('nothing is on screen')
  return chain
}

export function removeBlock(id: string): void {
  const { program } = getState()
  const at = find(program, id)
  if (!at) return
  // Selection moves to the neighbour above, so Delete can be pressed again.
  const above = at.index > 0 ? ([at.chain.source, ...at.chain.transforms][at.index - 1]?.id ?? null) : 'block' in at.holder ? at.holder.block.id : null
  newGesture()
  change(remove(program, id), { patch: { selected: above, editing: null } })
}

/** Takes several blocks out in one step, for a run of blocks carried to the palette. */
export function removeBlocks(ids: string[]): void {
  newGesture()
  change(ids.reduce(remove, getState().program), { patch: { selected: null, editing: null } })
}

export function duplicateBlock(id: string): void {
  const result = duplicate(getState().program, id)
  if (!result) return notify('All four outputs are in use')
  newGesture()
  change(result.program, { patch: { selected: result.copy, editing: null } })
}

export function nudgeBlock(id: string, by: -1 | 1): void {
  newGesture()
  change(nudge(getState().program, id, by), { patch: { editing: null } })
}

export function toggleBlock(id: string): void {
  newGesture()
  change(
    updateBlock(getState().program, id, (block) => ({ ...block, on: !block.on })),
    { patch: { editing: null } },
  )
}

export function setValue(block: string, index: number, value: Value): void {
  change(setArg(getState().program, block, index, value), { merge: `${block}.${index}`, patch: { slot: { block, index }, editing: null } })
}

export function takeMoverOut(block: string, index: number): void {
  const at = find(getState().program, block)?.block.args[index]
  if (!at) return
  newGesture()
  setValue(block, index, { kind: 'number', value: tidy(restingValue(at)) })
}

export function putMoverIn(kind: MoverKind, block: string, index: number): void {
  commitDrop({ kind: 'mover', mover: kind, value: null }, { kind: 'slot', block, index }, null)
}

export function show(output: OutputId | 'all'): void {
  const { program } = getState()
  newGesture()
  if (output === 'all' || program.outputs[output]) return change({ ...program, shown: output }, { patch: { editing: null } })
  addStack(output)
}

/** Starts another stack, on the given output or the first free one. */
export function addStack(output: OutputId | null = freeOutput(getState().program)): void {
  if (!output) return notify('All four outputs are in use')
  const chain = makeChain(freshBlock('noise'))
  commitDrop({ kind: 'chain', chain }, { kind: 'output', output }, null)
}

export function setSource(id: SourceId, init: SourceInit): void {
  const { program } = getState()
  change({ ...program, sources: { ...program.sources, [id]: init } }, { merge: `source.${id}`, patch: { editing: null } })
}

/** Replaces the whole sketch. */
export function open(code: string): void {
  newGesture()
  change(read(code), { patch: { selected: null, slot: null, editing: null, dialog: null } })
}

export async function saveSketch(): Promise<void> {
  const { program, saved } = getState()
  const taken = new Set(saved.map((s) => s.name))
  let n = saved.length + 1
  while (taken.has(`Sketch ${n}`)) n++
  save({ id: crypto.randomUUID(), name: `Sketch ${n}`, code: toCode(program), picture: await snapshot(320) })
  notify(`Saved as Sketch ${n}`)
}

export async function copyShareLink(): Promise<void> {
  await navigator.clipboard.writeText(shareLink(location.href, toCode(getState().program)))
  notify('Link copied')
}

export async function copyCode(): Promise<void> {
  await navigator.clipboard.writeText(toCode(getState().program))
  notify('Code copied')
}

export function openInHydra(): void {
  const url = hydraLink(toCode(getState().program))
  if (!url) return notify('Too long for a Hydra link. Copy the code instead')
  window.open(url, '_blank', 'noopener')
}

export const toggleCode = (): void => setState({ codeShown: !getState().codeShown })
export function toggleBlocks(): void {
  const uiHidden = !getState().uiHidden
  setState({ uiHidden })
  if (uiHidden) notify('H shows the blocks')
}
