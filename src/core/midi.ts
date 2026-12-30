// What a controller says, and which of its knobs is which slider or pad.
import { CONTROLS } from './board.ts'

export type ControlId = `slider ${number}` | `pad ${number}` | 'tap'

/** One physical thing. The channel counts: some mixers have every fader on the same number and a channel each. */
export interface Knob {
  device: string
  kind: 'cc' | 'note'
  /** 1 to 16, as printed in manuals. */
  channel: number
  number: number
}
export interface Binding extends Knob {
  control: ControlId
}
export interface Message {
  kind: Knob['kind']
  channel: number
  number: number
  /** 0 to 127. A note that ends is 0. */
  value: number
}

/** Reads a control change or a note. Everything else a controller sends, such as its clock, is null. */
export function readMessage(data: ArrayLike<number>): Message | null {
  const [status = 0, number, value] = [data[0], data[1], data[2]]
  if (number === undefined || value === undefined) return null
  const channel = (status & 0x0f) + 1
  switch (status & 0xf0) {
    case 0xb0:
      // 120 and up are commands to a synthesizer, such as "all notes off".
      return number < 120 ? { kind: 'cc', channel, number, value } : null
    case 0x90:
      return { kind: 'note', channel, number, value }
    case 0x80:
      return { kind: 'note', channel, number, value: 0 }
    default:
      return null
  }
}

/** From here up a value counts as pressed, for buttons that send a control change. */
export const PRESSED = 64

export const keyOf = ({ device, kind, channel, number }: Knob): string => `${device}/${kind}/${channel}/${number}`
export const nameOf = ({ kind, channel, number }: Knob): string => `${kind === 'cc' ? 'CC' : 'Note'} ${number}${channel === 1 ? '' : ` ch ${channel}`}`

export const boundTo = (desk: Binding[], knob: Knob): ControlId | undefined => desk.find((b) => keyOf(b) === keyOf(knob))?.control

/** A knob is one control, and on each device a control has one knob. A second controller keeps its own set. */
export function bind(desk: Binding[], { device, kind, channel, number }: Knob, control: ControlId): Binding[] {
  const binding: Binding = { device, kind, channel, number, control }
  return [...desk.filter((b) => keyOf(b) !== keyOf(binding) && (b.device !== device || b.control !== control)), binding]
}
export const unbind = (desk: Binding[], control: ControlId): Binding[] => desk.filter((b) => b.control !== control)

/** The first slider or pad that this device has no knob for. */
export function nextFree(desk: Binding[], device: string, kind: 'slider' | 'pad'): ControlId | null {
  for (let slot = 1; slot <= CONTROLS; slot++) {
    const control: ControlId = `${kind} ${slot}`
    if (!desk.some((b) => b.device === device && b.control === control)) return control
  }
  return null
}

/**
 * Decides which control a knob becomes while a person is setting up. A control they picked takes
 * whatever they move. Without a pick, new knobs fill the sliders and new pads fill the pads in the
 * order they are touched. `last` is the message before this one.
 */
export function learned(desk: Binding[], knob: Knob, value: number, picked: ControlId | null, last: { key: string; value: number } | null): ControlId | null {
  if (picked) {
    if (picked.startsWith('slider')) return knob.kind === 'cc' ? picked : null
    return value >= (knob.kind === 'cc' ? PRESSED : 1) ? picked : null
  }
  if (boundTo(desk, knob)) return null
  if (knob.kind === 'note') return value > 0 ? nextFree(desk, knob.device, 'pad') : null
  if (value > 0 && value < 127) return nextFree(desk, knob.device, 'slider')
  // A button that sends a control change goes straight from one end to the other. A knob passes what is between.
  return value === 0 && last?.key === keyOf(knob) && last.value === 127 ? nextFree(desk, knob.device, 'pad') : null
}
