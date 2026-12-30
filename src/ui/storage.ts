// What stays in this browser. Sketches are kept as Hydra code, the same form they have everywhere else.
import type { Binding } from '../core/midi.ts'

export interface Saved {
  id: string
  name: string
  code: string
  /** A small JPEG of the picture when it was saved. */
  picture: string
}

const CURRENT = 'hydra-blocks.current'
const SAVED = 'hydra-blocks.saved'
const DESK = 'hydra-blocks.midi'

export const readCurrent = (): string | null => localStorage.getItem(CURRENT)

let pending = 0
/** Dragging a number changes the program many times a second, so writes wait for a short pause. */
export function writeCurrent(code: string): void {
  clearTimeout(pending)
  pending = window.setTimeout(() => localStorage.setItem(CURRENT, code), 250)
}

export function readSaved(): Saved[] {
  const text = localStorage.getItem(SAVED)
  return text === null ? [] : (JSON.parse(text) as Saved[])
}
export const writeSaved = (saved: Saved[]): void => localStorage.setItem(SAVED, JSON.stringify(saved))

export function readDesk(): Binding[] {
  const text = localStorage.getItem(DESK)
  return text === null ? [] : (JSON.parse(text) as Binding[])
}
export const writeDesk = (desk: Binding[]): void => localStorage.setItem(DESK, JSON.stringify(desk))
