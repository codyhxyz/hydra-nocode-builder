// The controllers that are plugged in. Asking for them is only ever done after a click or key press.
import { Ears } from '../core/ears.ts'
import { bind, bindingOf, boundTo, keyOf, learned, PRESSED, unbind, withTurns, type Binding, type ControlId } from '../core/midi.ts'
import { glide } from '../core/play.ts'
import { beforeFrame } from './engine.ts'
import { dropPad, moveSlider, positionOf, pressPad, releaseAll, releasePad, tap } from './playing.ts'
import { getState, notify, setState } from './store.ts'
import { writeDesk } from './storage.ts'

let access: MIDIAccess | null = null
const inputs = new Map<string, MIDIInput>()

function fail(reason: string): void {
  setState({ midi: { status: 'off', devices: [] } })
  notify(reason)
}

/** Starts listening, or says why that is not possible. Asks for permission the first time. */
async function connect(): Promise<void> {
  if (access || getState().midi.status === 'asking') return
  if (!window.isSecureContext) return fail('MIDI needs HTTPS')
  if (typeof navigator.requestMIDIAccess !== 'function') return fail('This browser has no MIDI')
  setState({ midi: { status: 'asking', devices: [] } })
  try {
    access = await navigator.requestMIDIAccess({ sysex: false })
  } catch (error) {
    const refused = error instanceof DOMException && (error.name === 'NotAllowedError' || error.name === 'SecurityError')
    return fail(refused ? 'MIDI is not allowed for this page' : `MIDI did not start: ${error instanceof Error ? error.message : String(error)}`)
  }
  // While a controller is set up its name is on screen anyway.
  access.addEventListener('statechange', () => void follow(getState().learning === null))
  await follow(false)
}

/** Listens to every input that is there, and says what came and went. */
async function follow(say: boolean): Promise<void> {
  if (!access) return
  const there = [...access.inputs.values()].filter((input) => input.state === 'connected')
  for (const [id, input] of inputs) {
    if (there.some((i) => i.id === id)) continue
    inputs.delete(id)
    input.onmidimessage = null
    const device = nameOf(input)
    releaseAll((by) => by.startsWith(`${device}/`))
    for (const key of [...down]) if (key.startsWith(`${device}/`)) down.delete(key)
    if (say) notify(`${device} unplugged`)
  }
  for (const input of there) {
    if (inputs.has(input.id)) continue
    inputs.set(input.id, input)
    const device = nameOf(input)
    input.onmidimessage = ({ data, timeStamp }) => data && receive(device, data, timeStamp)
    try {
      await input.open()
      if (say) notify(`${device} connected`)
    } catch {
      notify(`${device} is in use by another program`)
    }
  }
  setState({ midi: { status: 'on', devices: [...new Set([...inputs.values()].map(nameOf))] } })
}

const nameOf = (input: MIDIInput): string => input.name?.trim() || 'Unnamed controller'

/** Where each knob was last seen, 0 to 1. Knobs do not say where they stand until they are moved. */
const hands = new Map<string, number>()
/** Knobs moved since the last frame. Only the newest value of each counts. */
const turned = new Map<string, { slot: number; value: number }>()
/** Endless knobs turned since the last frame, and how far in all. */
const spun = new Map<number, number>()
/** Ticks of an endless knob from one end of a slider to the other. */
const WAY = 100
/** Buttons that are down. */
const down = new Set<string>()
/** Notes that only say a hand is on a knob. */
const touches = new Set<string>()
const ears = new Ears()
let before: { key: string; value: number } | null = null

function receive(device: string, data: Uint8Array, at: number): void {
  const heard = ears.hear(
    device,
    data,
    at,
    (knob) => bindingOf(getState().desk, knob)?.turns,
    (knob) => boundTo(getState().desk, knob) !== undefined,
  )
  if (!heard) return
  const { knob, value, ticks, turns } = heard
  const { kind } = knob
  const key = keyOf(knob)
  const { learning } = getState()
  if (learning) {
    if (touches.has(key)) return
    const control = learned(getState().desk, knob, value, learning.picked, before, turns !== undefined)
    before = { key, value }
    if (control) {
      keepDesk(withTurns(bind(getState().desk, knob, control), knob, turns))
      if (control.startsWith('slider')) forgetTouch(device)
      setState({ learning: { picked: null } })
      // The press that taught it is not also a hit, and a slider starts from where the knob is now.
      if (value >= PRESSED || kind === 'note') down.add(key)
      hands.set(key, value / 127)
      return
    }
  }
  const control = boundTo(getState().desk, knob)
  if (!control) return
  const slot = Number(control.split(' ')[1])
  if (control.startsWith('slider')) {
    if (learning) forgetTouch(device)
    if (bindingOf(getState().desk, knob)?.turns !== turns) keepDesk(withTurns(getState().desk, knob, turns))
    if (ticks === undefined) return void turned.set(key, { slot, value: value / 127 })
    turned.delete(key)
    return void spun.set(slot, (spun.get(slot) ?? 0) + ticks / WAY)
  }
  const pressed = value >= (kind === 'cc' ? PRESSED : 1)
  // Some buttons only say that they are pressed, and never that they are let go.
  const again = kind === 'cc' && value === 127 && hands.get(key) === 1
  hands.set(key, value / 127)
  if (again) dropPad(slot, key)
  else if (pressed === down.has(key)) return
  if (pressed) down.add(key)
  else down.delete(key)
  if (control === 'tap') return void (pressed && tap())
  if (pressed) pressPad(slot, key)
  else releasePad(slot, key)
}

/** Some knobs send a note while a hand is on them. A note that was down when a knob turned is that, and not a pad. */
function forgetTouch(device: string): void {
  const { desk } = getState()
  const held = desk.filter((b) => b.kind === 'note' && b.device === device && down.has(keyOf(b)))
  if (held.length === 0) return
  for (const b of held) {
    touches.add(keyOf(b))
    down.delete(keyOf(b))
    const [kind, slot] = b.control.split(' ')
    if (kind === 'pad') releasePad(Number(slot), keyOf(b))
  }
  keepDesk(desk.filter((b) => !held.includes(b)))
}

beforeFrame.add(() => {
  for (const [slot, by] of spun) {
    const slider = getState().program.board.sliders.find((s) => s.slot === slot)
    const position = slider ? positionOf(slider) : null
    if (slider && position !== null) moveSlider(slider, position + by)
  }
  spun.clear()
  if (turned.size === 0) return
  for (const [key, { slot, value }] of turned) {
    const from = hands.get(key)
    hands.set(key, value)
    const slider = getState().program.board.sliders.find((s) => s.slot === slot)
    if (!slider || from === undefined) continue
    const position = positionOf(slider)
    if (position !== null) moveSlider(slider, glide(position, from, value))
  }
  turned.clear()
})

// Setting up

function keepDesk(desk: Binding[]): void {
  writeDesk(desk)
  setState({ desk })
}

/** For someone who has set up a controller before, and expects it to work. */
export async function reconnect(): Promise<void> {
  const wanted = [...new Set(getState().desk.map((b) => b.device))]
  if (wanted.length === 0) return
  await connect()
  const { status, devices } = getState().midi
  if (status === 'on' && !wanted.some((device) => devices.includes(device))) notify(`${wanted.join(', ')} not connected`)
}

export async function learn(): Promise<void> {
  await connect()
  if (getState().midi.status !== 'on' || !getState().performing) return
  before = null
  setState({ learning: { picked: null } })
}
export const stopLearning = (): void => setState({ learning: null })
export const pick = (control: ControlId): void => setState({ learning: { picked: getState().learning?.picked === control ? null : control } })
export const forget = (control: ControlId): void => keepDesk(unbind(getState().desk, control))
