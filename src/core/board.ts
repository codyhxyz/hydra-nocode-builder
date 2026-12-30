// What a sketch is played with: sliders that move numbers and pads that switch blocks and outputs.
// In code each choice is a comment right behind the thing it is about, so the place is the address:
//   .modulate(noise(3), 0.35 /* slider 1 "melt": 0.1 to 0.6 */) /* pad 1 */
import { usesBeat } from './formula.ts'
import { isLive, num, OUTPUTS, tidy, type Block, type Board, type Chain, type Flip, type Move, type OutputId, type Pad, type Program, type Slider, type Value } from './program.ts'
import { movedTo, restingValue } from './values.ts'

/** Eight of each: a row of keys, a common controller, and as many as stay large on a screen. */
export const CONTROLS = 8

/** Numbers of the sketch itself, which can be on a slider like any block's. */
export const CLOCK = ['speed', 'bpm'] as const
export type Clock = (typeof CLOCK)[number]
export const isClock = (block: string): block is Clock => (CLOCK as readonly string[]).includes(block)

export interface NumberPlace {
  block: string
  index: number
}

const keyOf = (flip: Flip): string => ('show' in flip ? flip.show : flip.block)
const sameFlip = (a: Flip, b: Flip): boolean => keyOf(a) === keyOf(b)

export const sliderWith = (program: Program, block: string, index: number): Slider | undefined => program.board.sliders.find((s) => s.moves.some((m) => m.block === block && m.index === index))
export const padWith = (program: Program, flip: Flip): Pad | undefined => program.board.pads.find((p) => p.flips.some((f) => sameFlip(f, flip)))

export function freeSlot(controls: { slot: number }[]): number | null {
  for (let slot = 1; slot <= CONTROLS; slot++) if (!controls.some((c) => c.slot === slot)) return slot
  return null
}

/** Names sit between quotes in a comment, so they go without the characters that would end either. */
export const cleanName = (name: string): string => name.replace(/["\\*\s]+/g, ' ').trim().slice(0, 24).trim()

/** Every block id and output in the order the code mentions them, a holder after what it holds. */
function readingOrder(program: Program): Map<string, number> {
  const order = new Map<string, number>(CLOCK.map((name, i) => [name, i]))
  const walk = (chain: Chain) => {
    order.set(chain.source.id, order.size)
    for (const block of chain.transforms) {
      if (block.input) walk(block.input)
      order.set(block.id, order.size)
    }
  }
  for (const out of OUTPUTS) {
    const chain = program.outputs[out]
    if (!chain) continue
    walk(chain)
    order.set(out, order.size)
  }
  return order
}

/** Drops choices whose block or output is gone, and keeps the rest in the order the code has them. */
export function tidyBoard(program: Program): Program {
  const { sliders, pads } = program.board
  if (sliders.length === 0 && pads.length === 0) return program
  const order = readingOrder(program)
  const at = (key: string) => order.get(key) ?? -1
  const board: Board = {
    sliders: sliders
      .map((s) => ({ ...s, moves: s.moves.filter((m) => order.has(m.block)).sort((a, b) => at(a.block) - at(b.block) || a.index - b.index) }))
      .filter((s) => s.moves.length > 0)
      .sort((a, b) => a.slot - b.slot),
    pads: pads
      .map((p) => ({ ...p, flips: p.flips.filter((f) => order.has(keyOf(f))).sort((a, b) => at(keyOf(a)) - at(keyOf(b))) }))
      .filter((p) => p.flips.length > 0)
      .sort((a, b) => a.slot - b.slot),
  }
  return JSON.stringify(board) === JSON.stringify(program.board) ? program : { ...program, board }
}

const withBoard = (program: Program, board: Partial<Board>): Program => tidyBoard({ ...program, board: { ...program.board, ...board } })

/** Puts a number on a slider, which may already move others. A number is on one slider at a time. */
export function putOnSlider(program: Program, move: Move, slot: number): Program {
  const rest = takeOffSlider(program, move).board.sliders
  const slider = rest.find((s) => s.slot === slot) ?? { slot, name: '', moves: [] }
  return withBoard(program, { sliders: [...rest.filter((s) => s !== slider), { ...slider, moves: [...slider.moves, move] }] })
}

export const takeOffSlider = (program: Program, { block, index }: NumberPlace): Program =>
  withBoard(program, { sliders: program.board.sliders.map((s) => ({ ...s, moves: s.moves.filter((m) => m.block !== block || m.index !== index) })) })

export const setEnds = (program: Program, { block, index }: NumberPlace, ends: { low?: number; high?: number }): Program =>
  withBoard(program, { sliders: program.board.sliders.map((s) => ({ ...s, moves: s.moves.map((m) => (m.block === block && m.index === index ? { ...m, ...ends } : m)) })) })

export function putOnPad(program: Program, flip: Flip, slot: number): Program {
  const rest = takeOffPad(program, flip).board.pads
  const pad = rest.find((p) => p.slot === slot) ?? { slot, name: '', flips: [] }
  return withBoard(program, { pads: [...rest.filter((p) => p !== pad), { ...pad, flips: [...pad.flips, flip] }] })
}

export const takeOffPad = (program: Program, flip: Flip): Program => withBoard(program, { pads: program.board.pads.map((p) => ({ ...p, flips: p.flips.filter((f) => !sameFlip(f, flip)) })) })

export function nameControl(program: Program, kind: 'sliders' | 'pads', slot: number, name: string): Program {
  const named = <T extends { slot: number; name: string }>(controls: T[]): T[] => controls.map((c) => (c.slot === slot ? { ...c, name: cleanName(name) } : c))
  return withBoard(program, kind === 'sliders' ? { sliders: named(program.board.sliders) } : { pads: named(program.board.pads) })
}

// Reading and setting the numbers

function* blocks(chain: Chain): Generator<Block> {
  yield chain.source
  for (const block of chain.transforms) {
    yield block
    if (block.input) yield* blocks(block.input)
  }
}

/** What sits in the slots that are on sliders now, by `block.index`. */
export function valuesOf(program: Program, moves: NumberPlace[]): Map<string, Value> {
  const found = new Map<string, Value>()
  const wanted = new Set(moves.map((m) => m.block))
  for (const clock of CLOCK) if (wanted.has(clock)) found.set(`${clock}.0`, num(program[clock]))
  for (const out of OUTPUTS) {
    const chain = program.outputs[out]
    if (!chain) continue
    for (const block of blocks(chain)) if (wanted.has(block.id)) block.args.forEach((value, index) => found.set(`${block.id}.${index}`, value))
  }
  return found
}

/** Sets several numbers at once. One that holds a mover keeps it and carries it along. */
export function withNumbers(program: Program, numbers: ReadonlyMap<string, number>): Program {
  if (numbers.size === 0) return program
  const chain = (c: Chain): Chain => {
    const source = block(c.source)
    const transforms = c.transforms.map(block)
    return source === c.source && transforms.every((b, i) => b === c.transforms[i]) ? c : { ...c, source, transforms }
  }
  const block = (b: Block): Block => {
    const input = b.input ? chain(b.input) : b.input
    const args = b.args.map((value, index) => {
      const rest = numbers.get(`${b.id}.${index}`)
      return rest === undefined || rest === restingValue(value) ? value : (movedTo(value, rest) ?? value)
    })
    if (input === b.input && args.every((value, i) => value === b.args[i])) return b
    return { ...b, args, ...(input === undefined ? {} : { input }) }
  }
  const outputs = { ...program.outputs }
  for (const out of OUTPUTS) {
    const c = outputs[out]
    if (c) outputs[out] = chain(c)
  }
  const speed = numbers.get('speed.0') ?? program.speed
  const bpm = numbers.get('bpm.0') ?? program.bpm
  const unchanged = speed === program.speed && bpm === program.bpm && OUTPUTS.every((out) => outputs[out] === program.outputs[out])
  return unchanged ? program : { ...program, outputs, speed, bpm }
}

/** Blocks that take part in the picture: on, filled, and not inside one that is off. */
export function livingBlocks(program: Program): Set<string> {
  const living = new Set<string>(CLOCK)
  const walk = (chain: Chain) => {
    living.add(chain.source.id)
    for (const block of chain.transforms) {
      if (!isLive(block)) continue
      living.add(block.id)
      if (block.input) walk(block.input)
    }
  }
  for (const out of OUTPUTS) {
    const chain = program.outputs[out]
    if (chain) walk(chain)
  }
  return living
}

/** Whether anything in the sketch goes by its beat. Without that, tapping a tempo does nothing. */
export const hasBeat = (program: Program): boolean =>
  program.speed > 0 && OUTPUTS.some((out) => {
    const chain = program.outputs[out]
    return chain !== undefined && [...blocks(chain)].some((block) => block.args.some((v) => v.kind === 'steps' || (v.kind === 'formula' && usesBeat(v.code))))
  })

// Pads

/** How things stood before a pad was hit, so that letting go of a held one can put them back. */
export interface Before {
  lights: Map<string, boolean>
  shown: OutputId | 'all'
}

export function stateOf(program: Program, pad: Pad): Before {
  const lights = new Map<string, boolean>()
  const wanted = new Set(pad.flips.map(keyOf))
  for (const out of OUTPUTS) {
    const chain = program.outputs[out]
    if (chain) for (const block of blocks(chain)) if (wanted.has(block.id)) lights.set(block.id, block.on)
  }
  return { lights, shown: program.shown }
}

export function withLights(program: Program, lights: ReadonlyMap<string, boolean>): Program {
  const chain = (c: Chain): Chain => ({ ...c, transforms: c.transforms.map((b) => ({ ...b, on: lights.get(b.id) ?? b.on, ...(b.input ? { input: chain(b.input) } : {}) })) })
  if (lights.size === 0) return program
  return { ...program, outputs: Object.fromEntries(Object.entries(program.outputs).map(([out, c]) => [out, chain(c)])) }
}

const shownBy = (pad: Pad): OutputId | undefined => pad.flips.flatMap((f) => ('show' in f ? [f.show] : [])).at(-1)

/** Whether the pad is lit: its first thing is on. */
export function isLit(program: Program, pad: Pad): boolean {
  const [first] = pad.flips
  if (!first) return false
  return 'show' in first ? program.shown === first.show : (stateOf(program, pad).lights.get(first.block) ?? false)
}

/** Switches everything on the pad over. An output already on screen makes way for `last`, the one before it. */
export function hit(program: Program, pad: Pad, last: OutputId | 'all'): Program {
  const lights = new Map([...stateOf(program, pad).lights].map(([id, on]) => [id, !on]))
  const next = withLights(program, lights)
  const out = shownBy(pad)
  if (!out) return next
  if (program.shown !== out) return { ...next, shown: out }
  const back = last !== out && (last === 'all' || program.outputs[last]) ? last : OUTPUTS.find((o) => o !== out && program.outputs[o])
  return back ? { ...next, shown: back } : next
}

/** The sketch as it would be after each few pad hits, nearest first, so their shaders can be made ready. */
export function* afterHits(program: Program, most: number): Generator<Program> {
  const lit = program.board.pads.filter((pad) => pad.flips.some((f) => 'block' in f))
  let count = 0
  const combine = function* (from: number, left: number, sofar: Program): Generator<Program> {
    if (left === 0) return yield sofar
    for (let i = from; i <= lit.length - left; i++) yield* combine(i + 1, left - 1, withLights(sofar, new Map([...stateOf(sofar, lit[i] as Pad).lights].map(([id, on]) => [id, !on]))))
  }
  for (let hits = 1; hits <= lit.length; hits++)
    for (const next of combine(0, hits, program)) {
      if (count++ >= most) return
      yield next
    }
}

// As comments in the code

const NUMBER = '(-?\\d+(?:\\.\\d+)?)'
const SLIDER = new RegExp(`^\\s*slider\\s+(\\d+)(?:\\s+"([^"]*)")?\\s*:\\s*${NUMBER}\\s+to\\s+${NUMBER}\\s*$`)
const PAD = /^\s*pad\s+(\d+)(?:\s+"([^"]*)")?\s*$/
/** Finds the comments in written code, for the code view. */
export const MARK = /\s?\/\* (?:slider|pad) \d+[^*]* \*\//g

const label = ({ slot, name }: { slot: number; name: string }): string => (name ? `${slot} "${name}"` : String(slot))

/** The comment behind each number (`block.index`), block and output that is on a control. */
export function writeMarks({ board }: Program): ReadonlyMap<string, string> {
  const marks = new Map<string, string>()
  for (const slider of board.sliders) for (const m of slider.moves) marks.set(`${m.block}.${m.index}`, ` /* slider ${label(slider)}: ${tidy(m.low)} to ${tidy(m.high)} */`)
  for (const pad of board.pads) for (const flip of pad.flips) marks.set(keyOf(flip), ` /* pad ${label(pad)} */`)
  return marks
}

export type Mark = { kind: 'slider'; slot: number; name: string; low: number; high: number } | { kind: 'pad'; slot: number; name: string }

export function readMark(comment: string): Mark | null {
  const slider = SLIDER.exec(comment)
  if (slider) return { kind: 'slider', slot: Number(slider[1]), name: cleanName(slider[2] ?? ''), low: tidy(Number(slider[3])), high: tidy(Number(slider[4])) }
  const pad = PAD.exec(comment)
  return pad ? { kind: 'pad', slot: Number(pad[1]), name: cleanName(pad[2] ?? '') } : null
}
