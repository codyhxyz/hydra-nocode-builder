// Works out how a controller speaks. MIDI has no way to ask: a knob that ends, an endless one and a
// fine one all send control changes, so the difference has to be heard in the numbers themselves.
import { keyOf, readMessage, type Knob, type Turns } from './midi.ts'

export interface Heard {
  knob: Knob
  /** Where it stands, 0 to 127. Fine controls also stand between whole numbers. */
  value: number
  /** For an endless knob: how far it was turned. It has no place where it stands. */
  ticks?: number
  turns?: Turns
}

/** Three ways to write "turned by this much" are in use, and none is announced. */
const TICKS: Record<Turns, (value: number) => number> = {
  /** 1, 2, 3 is up and 127, 126, 125 is down. */
  twos: (value) => (value < 64 ? value : value - 128),
  /** 65, 66, 67 is up and 63, 62, 61 is down. */
  offset: (value) => value - 64,
  /** 1, 2, 3 is up and 65, 66, 67 is down. */
  sign: (value) => (value < 64 ? value : 64 - value),
}
const WAYS = Object.keys(TICKS) as Turns[]

/** Milliseconds within which the second half of a fine value follows the first. */
const TOGETHER = 3
/** Milliseconds between two clicks of a knob that is being turned. Presses of a button are further apart. */
const TURNING = 150
/** The numbers of one knob that are kept to judge it by. */
const RECENT = 8

interface Said {
  value: number
  at: number
}
interface Ear {
  recent: Said[]
  /** For each way of writing turns, how far the knob would have been turned in all. The true way is the shortest. */
  far: Record<Turns, number>
  turns: Turns | undefined
  /** It was heard travelling step by step through places that no endless knob sends. */
  travels: boolean
  /** How often a second half came right behind this one. */
  halves: number
  coarse: number
}

export class Ears {
  private readonly ears = new Map<string, Ear>()
  private last: { key: string; at: number } | null = null

  /**
   * `known` is how a knob was found to turn before, and `taken` whether a knob already has a place
   * of its own. A second half that has not proven itself yet is null, so that it takes no place.
   */
  hear(device: string, data: ArrayLike<number>, at: number, known: (knob: Knob) => Turns | undefined, taken: (knob: Knob) => boolean): Heard | null {
    const message = readMessage(data)
    if (!message) return null
    const { value, ...rest } = message
    const knob: Knob = { device, ...rest }
    const key = keyOf(knob)
    const { last } = this
    this.last = { key, at }
    if (knob.kind !== 'cc') return { knob, value }

    // Controls 0 to 31 can send a second half on the number 32 higher.
    if (knob.number >= 32 && knob.number < 64 && !taken(knob)) {
      const first: Knob = { ...knob, number: knob.number - 32 }
      const whole = this.ears.get(keyOf(first))
      if (whole) {
        const behind = last?.key === keyOf(first) && at - last.at <= TOGETHER
        if (behind) whole.halves++
        else if (whole.halves < 3) whole.halves = 0
        if (whole.halves >= 3) return { knob: first, value: ((whole.coarse * 128 + value) / 16383) * 127 }
        // A button on that number says 127 or 0, and is let through.
        if (behind && value > 0 && value < 127) return null
      }
    }

    const ear = this.ears.get(key) ?? { recent: [], far: { twos: 0, offset: 0, sign: 0 }, turns: known(knob), travels: false, halves: 0, coarse: 0 }
    this.ears.set(key, ear)
    ear.coarse = value
    ear.recent = [...ear.recent.slice(1 - RECENT), { value, at }]
    for (const way of WAYS) ear.far[way] += Math.abs(TICKS[way](value))
    const way = WAYS.reduce((best, next) => (ear.far[next] < ear.far[best] ? next : best), ear.turns ?? 'twos')
    if (travels(ear.recent)) ear.travels = true
    if (ear.travels) ear.turns = undefined
    else if (ear.turns || (ear.halves === 0 && turnsOnTheSpot(ear.recent, way))) ear.turns = way
    return ear.turns ? { knob, value, ticks: TICKS[ear.turns](value), turns: ear.turns } : { knob, value }
  }
}

/** A knob that ends only speaks when its number changes. An endless one says "one further" again and again. */
function turnsOnTheSpot(recent: Said[], way: Turns): boolean {
  const small = (value: number, most: number) => value !== 0 && Math.abs(TICKS[way](value)) <= most
  if (!recent.every(({ value }) => small(value, 8))) return false
  const pairs = recent.slice(1).flatMap(({ value, at }, i): [number, number][] => {
    const one = recent[i] as Said
    return at - one.at <= TURNING ? [[one.value, value]] : []
  })
  const repeats = pairs.filter(([a, b]) => a === b).length
  // Turned back: from 1 to 127 or 65 without anything between.
  const back = pairs.some(([a, b]) => Math.abs(a - b) >= 60 && small(a, 4) && small(b, 4))
  return repeats >= 3 || (repeats >= 1 && back)
}

/** Small steps the same way, far from every number that a turn could be. */
function travels(recent: Said[]): boolean {
  const steps = recent.map(({ value }) => value).filter((value, i, all) => value !== all[i - 1]).slice(-4)
  if (steps.length < 4 || steps.some((value) => WAYS.some((way) => Math.abs(TICKS[way](value)) <= 20))) return false
  const by = steps.slice(1).map((value, i) => value - (steps[i] as number))
  return by.every((d) => d > 0 && d <= 3) || by.every((d) => d < 0 && d >= -3)
}
