// The controllers that are plugged in. Asking for them is only ever done after a click or key press.
import { bind, boundTo, keyOf, learned, PRESSED, readMessage, unbind, type Binding, type ControlId, type Knob } from '../core/midi.ts'
import { glide } from '../core/play.ts'
import { beforeFrame } from './engine.ts'
import { moveSlider, positionOf, pressPad, releaseAll, releasePad, tap } from './playing.ts'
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
    input.onmidimessage = ({ data }) => data && receive(device, data)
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
/** Buttons that are down. */
const down = new Set<string>()
let before: { key: string; value: number } | null = null

function receive(device: string, data: Uint8Array): void {
  const message = readMessage(data)
  if (!message) return
  const { kind, channel, number, value } = message
  const knob: Knob = { device, kind, channel, number }
  const key = keyOf(knob)
  const { learning } = getState()
  if (learning) {
    const control = learned(getState().desk, knob, value, learning.picked, before)
    before = { key, value }
    if (control) {
      keepDesk(bind(getState().desk, knob, control))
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
  if (control.startsWith('slider')) return void turned.set(key, { slot, value: value / 127 })
  const pressed = value >= (kind === 'cc' ? PRESSED : 1)
  if (pressed === down.has(key)) return
  if (pressed) down.add(key)
  else down.delete(key)
  if (control === 'tap') return void (pressed && tap())
  if (pressed) pressPad(slot, key)
  else releasePad(slot, key)
}

beforeFrame.add(() => {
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
