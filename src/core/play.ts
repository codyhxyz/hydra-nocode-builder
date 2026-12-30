// The arithmetic of playing: positions from 0 to 1, and hands that never make anything jump.
import type { Range } from './looks.ts'
import { tidy } from './program.ts'

export const clamp = (value: number, low = 0, high = 1): number => Math.min(high, Math.max(low, value))

export const positionIn = ({ low, high }: { low: number; high: number }, value: number): number => (low === high ? 0 : (value - low) / (high - low))

/** The number at a position, with digits enough for a thousand places along the way. Counts such as a kaleidoscope's sides stay whole. */
export function valueAt({ low, high }: { low: number; high: number }, position: number, step: number): number {
  if (position === 0 || position === 1) return position === 0 ? low : high
  const value = low + (high - low) * position
  if (step >= 1) return tidy(Math.round(value))
  const digits = low === high ? 6 : Math.ceil(3 - Math.log10(Math.abs(high - low)) - 1e-9)
  return tidy(Number(value.toFixed(clamp(digits, 0, 6))))
}

/**
 * Where something goes when a hand moves from `from` to `to`. It moves by the same share of the way
 * that is left, so it never jumps to meet the hand, and both reach the end together. Used for a knob
 * that stands elsewhere than the slider, and for numbers of one slider that stand apart.
 */
export function glide(position: number, from: number, to: number): number {
  if (to === from) return position
  if (to > from) return position + ((to - from) / (1 - from)) * (1 - position)
  return position * (to / from)
}

/** Ends for a number that is put on a slider: from nothing to double, kept within what is useful for it. */
export function slidable(value: number, range: Range): { low: number; high: number } {
  const span = range.max - range.min
  const reach = value === 0 ? span / 4 : clamp(Math.abs(value), range.step * 5, span / 2)
  const round = (n: number) => tidy(Number(n.toFixed(2)))
  return { low: round(Math.max(Math.min(range.min, value), value - reach)), high: round(Math.min(Math.max(range.max, value), value + reach)) }
}

/** Beats per minute out of a row of taps. A pause starts a new row. */
export class Taps {
  private times: number[] = []

  /** The tempo so far, or null after the first tap. */
  tap(milliseconds: number): number | null {
    const last = this.times.at(-1)
    if (last !== undefined && milliseconds - last > 2000) this.times = []
    this.times = [...this.times.slice(-7), milliseconds]
    const [first] = this.times
    if (first === undefined || this.times.length < 2) return null
    return Math.round((60000 * (this.times.length - 1) * 10) / (milliseconds - first)) / 10
  }
}

/** Seconds from now to the nearest beat, forwards or back, on a clock that counts beats from 0. */
export function toNearestBeat(time: number, bpm: number): number {
  const beat = 60 / bpm
  return Math.round(time / beat) * beat - time
}
