// Playing the sketch: what fingers, keys and controllers do to sliders and pads.
// A controller can send hundreds of messages a second. They only change numbers in memory here.
// The picture takes those once a frame, and the sketch, its undo step and its storage a few times a second.
import { hasBeat, hit, stateOf, valuesOf, withLights, withNumbers, type Before, type NumberPlace } from '../core/board.ts'
import { lookAt } from '../core/looks.ts'
import { clamp, glide, positionIn, Taps, toNearestBeat, valueAt } from '../core/play.ts'
import { tidy, type Move, type OutputId, type Program, type Slider } from '../core/program.ts'
import { restingValue } from '../core/values.ts'
import { beforeFrame, showNow, stage } from './engine.ts'
import { afterEdit, change, getState, newGesture, setState, subscribe, undo } from './store.ts'

/** Milliseconds between two times the moved numbers go into the sketch. */
const WRITE_EVERY = 200
/** A pad that is down for longer than this goes back when it is let go. */
export const HOLD = 300

const placeOf = ({ block, index }: NumberPlace): string => `${block}.${index}`

/** Numbers that have moved and are not in the sketch yet. */
const moved = new Map<string, number>()
/** Exact positions of numbers that were moved here. The numbers themselves are rounded, and would lose small steps. */
const stands = new Map<string, { move: Move; value: number; position: number }>()

let lastMoved = 0
let lastWritten = 0

/** Undo takes back a whole performance. In between edits it takes back one turn of a knob. */
function edit(program: Program): void {
  change(program, { merge: 'play', patch: afterEdit() })
}

export function settle(): void {
  if (moved.size === 0) return
  const next = withNumbers(getState().program, moved)
  moved.clear()
  lastWritten = performance.now()
  edit(next)
}

beforeFrame.add(() => {
  if (moved.size === 0) return
  const { program, preview } = getState()
  if (!preview) showNow(withNumbers(program, moved))
  if (performance.now() - lastWritten >= WRITE_EVERY) settle()
})

interface Reading {
  move: Move
  position: number
  step: number
}
/** Where a slider's numbers stand. A formula has no number to move, so it is left out. */
function read({ moves }: Slider): Reading[] {
  const { program } = getState()
  const values = valuesOf(program, moves)
  return moves.flatMap((move) => {
    const place = placeOf(move)
    const held = values.get(place)
    if (!held || held.kind === 'formula') return []
    const value = moved.get(place) ?? restingValue(held)
    const stand = stands.get(place)
    const known = stand?.value === value && stand.move.low === move.low && stand.move.high === move.high
    return [{ move, position: known ? stand.position : positionIn(move, value), step: lookAt(program, move).range.step }]
  })
}

/** Where a slider stands, 0 to 1: where its first number is between its ends. Null when nothing on it can move. */
export function positionOf(slider: Slider): number | null {
  const [first] = read(slider)
  return first ? clamp(first.position) : null
}

/** Moves a slider. Numbers that stand apart from the first one close in on it, and are with it at either end. */
export function moveSlider(slider: Slider, to: number): void {
  const readings = read(slider)
  const [first] = readings
  if (!first) return
  const at = performance.now()
  if (!getState().performing && at - lastMoved > 1000) newGesture()
  lastMoved = at
  const from = clamp(first.position)
  for (const { move, position, step } of readings) {
    const next = glide(position, from, clamp(to))
    const value = valueAt(move, next, step)
    stands.set(placeOf(move), { move, value, position: next })
    moved.set(placeOf(move), value)
  }
}

// Pads

const held = new Map<number, { by: string; at: number; before: Before }>()
/** The output that was on screen before a pad showed another. */
let last: OutputId | 'all' = getState().program.shown

/** `by` tells hands apart: a pad that is down for one is not hit again by another. */
export function pressPad(slot: number, by: string): void {
  const pad = getState().program.board.pads.find((p) => p.slot === slot)
  if (!pad || held.has(slot)) return
  settle()
  const { program, performing } = getState()
  held.set(slot, { by, at: performance.now(), before: stateOf(program, pad) })
  if (!performing) newGesture()
  const next = hit(program, pad, last)
  if (next.shown !== program.shown) last = program.shown
  edit(next)
}

/** Forgets that a pad is held, and leaves it as it is. */
export function dropPad(slot: number, by: string): void {
  if (held.get(slot)?.by === by) held.delete(slot)
}

export function releasePad(slot: number, by: string): void {
  const hold = held.get(slot)
  if (hold?.by !== by) return
  held.delete(slot)
  if (performance.now() - hold.at < HOLD) return
  const pad = getState().program.board.pads.find((p) => p.slot === slot)
  if (!pad) return
  settle()
  const { program } = getState()
  const back = withLights(program, hold.before.lights)
  edit(pad.flips.some((f) => 'show' in f) ? { ...back, shown: hold.before.shown } : back)
}

/** Lets go of every pad held by a hand that is no longer there. */
export function releaseAll(gone: (by: string) => boolean): void {
  for (const [slot, { by }] of [...held]) if (gone(by)) releasePad(slot, by)
}

// Tempo

const taps = new Taps()

/** Puts a beat where the tap is, and from the second tap on also sets the tempo. */
export function tap(): void {
  const { program } = getState()
  if (!hasBeat(program)) return
  const tempo = taps.tap(performance.now())
  settle()
  // Hydra's beat runs on the sketch's own clock, so a slowed sketch needs more beats to keep up with the hand.
  if (tempo !== null) edit({ ...getState().program, bpm: tidy(Math.round((tempo / program.speed) * 10) / 10) })
  stage.shift(toNearestBeat(stage.env.time, getState().program.bpm))
}

// In and out

export function perform(): void {
  newGesture()
  stands.clear()
  last = getState().program.shown
  setState({ performing: true, choosing: false, uiHidden: false, selected: null, dialog: null, drag: null, preview: null })
}
export function stopPerforming(patch: { choosing?: boolean } = {}): void {
  releaseAll(() => true)
  settle()
  newGesture()
  setState({ performing: false, learning: null, uiHidden: false, ...patch })
}
export function undoPerformance(): void {
  settle()
  undo()
}

// A sketch that was replaced takes the numbers on their way to the old one with it.
let sketch = getState().program
subscribe(() => {
  const { program } = getState()
  if (program === sketch) return
  sketch = program
  if (moved.size === 0) return
  const places = [...moved.keys()].map((place) => ({ block: place.slice(0, place.lastIndexOf('.')), index: Number(place.slice(place.lastIndexOf('.') + 1)) }))
  const still = valuesOf(program, places)
  for (const place of moved.keys()) if (!still.has(place)) moved.delete(place)
})
