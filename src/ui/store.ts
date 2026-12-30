// Interface state, and the one way the program changes.
import { useSyncExternalStore } from 'react'
import { toCode } from '../core/codegen.ts'
import { keepIds, type Payload, type Target } from '../core/edit.ts'
import { codeInLink } from '../core/links.ts'
import { parseCode, type Issue } from '../core/parse.ts'
import type { Binding, ControlId } from '../core/midi.ts'
import type { Program } from '../core/program.ts'
import { STARTERS } from '../core/starters.ts'
import type { MediaId, MediaState } from '../render/media.ts'
import { readCurrent, readDesk, readSaved, writeCurrent, writeSaved, type Saved } from './storage.ts'

export interface Drag {
  payload: Payload
  /** The block it was picked up from, when it came out of a stack. */
  from: string | null
  target: Target | null
  trash: boolean
}

export interface Editing {
  text: string
  issues: Issue[]
  /** Whether what was read is already in the blocks. It waits when that would change the picture. */
  applied: boolean
}

export interface Midi {
  status: 'off' | 'asking' | 'on'
  devices: string[]
}

export interface State {
  program: Program
  past: Program[]
  future: Program[]
  selected: string | null
  /** The number slot used last. Number blocks from the palette go there. */
  slot: { block: string; index: number } | null
  /** Block pointed at in the code or in a stack, shown in both. */
  hovered: string | null
  drag: Drag | null
  /** What the picture would be if the drag ended now. */
  preview: Program | null
  dialog: 'sketches' | 'help' | null
  codeShown: boolean
  editing: Editing | null
  uiHidden: boolean
  /** The picture with only the chosen sliders and pads on it. */
  performing: boolean
  /** Every number, light and output shows where it can be put on a slider or pad. */
  choosing: boolean
  midi: Midi
  /** Which knob, fader or button of a controller is which slider or pad. Belongs to this browser, not to the sketch. */
  desk: Binding[]
  /** Knobs that are moved now are remembered. `picked` is the control that takes the next one, if a person chose it. */
  learning: { picked: ControlId | null } | null
  media: Record<MediaId, MediaState>
  /** Why the picture could not follow the blocks. */
  problem: string | null
  notice: string | null
  saved: Saved[]
}

const listeners = new Set<() => void>()
const OFF: MediaState = { status: 'off' }

function opening(): Pick<State, 'program' | 'editing' | 'notice'> {
  const starter = STARTERS[0]
  if (!starter) throw new Error('there are no starter sketches')
  const linked = codeInLink(location.href)
  if (linked !== null) history.replaceState(null, '', location.pathname)
  const code = linked ?? readCurrent() ?? starter.code
  const { program, issues } = parseCode(code)
  const differs = issues.some((i) => i.changesPicture)
  if (program && Object.keys(program.outputs).length > 0) return { program, notice: null, editing: differs ? { text: code, issues, applied: true } : null }
  const first = parseCode(starter.code).program
  if (!first) throw new Error('the first starter sketch cannot be read')
  return { program: first, notice: null, editing: { text: code, issues: issues.length ? issues : [{ line: 1, message: 'Nothing here is sent to an output', code: '', changesPicture: true }], applied: false } }
}

let state: State = {
  ...opening(),
  past: [],
  future: [],
  selected: null,
  slot: null,
  hovered: null,
  drag: null,
  preview: null,
  dialog: null,
  codeShown: window.innerWidth >= 900,
  uiHidden: false,
  performing: false,
  choosing: false,
  midi: { status: 'off', devices: [] },
  desk: readDesk(),
  learning: null,
  media: { s0: OFF, s1: OFF, s2: OFF, s3: OFF, sound: OFF },
  problem: null,
  saved: readSaved(),
}

export const getState = (): State => state

export function setState(patch: Partial<State>): void {
  state = { ...state, ...patch }
  for (const listener of listeners) listener()
}

export function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function useStore<T>(read: (state: State) => T): T {
  return useSyncExternalStore(subscribe, () => read(state))
}

const HISTORY = 200
let gesture = 0
let merging: string | null = null

/** Starts a new undo step. Changes with the same `merge` key that follow each other share one step. */
export const newGesture = (): void => {
  gesture++
}

export function change(program: Program, options: { merge?: string; patch?: Partial<State> } = {}): void {
  if (program === state.program) {
    if (options.patch) setState(options.patch)
    return
  }
  const merge = options.merge ? `${gesture}:${options.merge}` : null
  const joins = merge !== null && merge === merging
  merging = merge
  setState({ program, past: joins ? state.past : [...state.past.slice(-HISTORY), state.program], future: [], ...options.patch })
  writeCurrent(toCode(program))
}

/** Moving a block closes the code field, unless it holds text that is not in the blocks yet. */
export const afterEdit = (): Partial<State> => (state.editing?.applied === false ? {} : { editing: null })

function travel(from: 'past' | 'future', to: 'past' | 'future'): void {
  const program = state[from].at(-1)
  if (!program) return
  merging = null
  setState({ program, [from]: state[from].slice(0, -1), [to]: [...state[to], state.program], ...afterEdit() })
  writeCurrent(toCode(program))
}
export const undo = (): void => travel('past', 'future')
export const redo = (): void => travel('future', 'past')

/** Reads code into the blocks. When parts of it have no block and the picture would differ, it waits for `useAnyway`. */
export function readCode(text: string, options: { useAnyway?: boolean } = {}): void {
  const { program, issues } = parseCode(text)
  const empty = program !== null && Object.keys(program.outputs).length === 0
  if (empty && issues.length === 0) issues.push({ line: 1, message: 'Nothing here is sent to an output', code: '', changesPicture: true })
  const usable = program !== null && !empty && (options.useAnyway || !issues.some((i) => i.changesPicture))
  const editing: Editing = { text, issues, applied: usable }
  if (usable) change(keepIds(state.program, program), { merge: 'code', patch: { editing } })
  else setState({ editing })
}

let noticeTimer = 0
export function notify(notice: string): void {
  clearTimeout(noticeTimer)
  setState({ notice })
  noticeTimer = window.setTimeout(() => setState({ notice: null }), 4000)
}

export function save(sketch: Saved): void {
  const saved = [sketch, ...state.saved]
  writeSaved(saved)
  setState({ saved })
}
export function unsave(id: string): void {
  const saved = state.saved.filter((s) => s.id !== id)
  writeSaved(saved)
  setState({ saved })
}
