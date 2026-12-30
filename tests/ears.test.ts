import { describe, expect, test } from 'vitest'
import { Ears, type Heard } from '../src/core/ears.ts'
import { keyOf, type Knob, type Turns } from '../src/core/midi.ts'

/** Sends numbers of one control, a click every 20 ms, and gives what was heard. */
function knob({ number = 20, known, ears = new Ears(), every = 20 }: { number?: number; known?: Turns; ears?: Ears; every?: number } = {}) {
  let at = 0
  return (...values: number[]): (Heard | null)[] => values.map((value) => ears.hear('A', [0xb0, number, value], (at += every), () => known, () => false))
}
const ticks = (heard: (Heard | null)[]) => heard.map((h) => h?.ticks)
const turns = (heard: (Heard | null)[]) => heard.at(-1)?.turns
const run = (from: number, to: number) => Array.from({ length: Math.abs(to - from) + 1 }, (_, i) => from + (to > from ? i : -i))

describe('a knob that ends', () => {
  test('is never taken for an endless one, wherever it is moved', () => {
    for (const way of [run(0, 127), run(127, 0), [...run(120, 127), ...run(126, 120)], [...run(60, 68), ...run(67, 58)], [1, 2, 1, 2, 1, 0, 1], [0, 9, 21, 40, 64, 66, 65, 64, 63, 90, 127]]) {
      expect(turns(knob()(...way, ...way))).toBeUndefined()
    }
  })
  test('may say the same number twice, as faders on a touch screen do', () => {
    const slow = run(20, 127).flatMap((value) => [value, value])
    expect(turns(knob()(...slow, 127, 127, 127, 127, 127))).toBeUndefined()
  })
  test('is recognised again when it was taken for an endless one', () => {
    const move = knob()
    expect(turns(move(1, 1, 1, 1, 1))).toBe('twos')
    expect(turns(move(...run(2, 40)))).toBeUndefined()
  })
})

describe('an endless knob', () => {
  const [up, down] = [Array(6).fill(1), Array(6).fill(-1)]
  const spoken: Record<Turns, (tick: number) => number> = { twos: (t) => (t + 128) % 128, offset: (t) => 64 + t, sign: (t) => (t < 0 ? 64 - t : t) }
  for (const way of Object.keys(spoken) as Turns[]) {
    test(`that speaks ${way} is understood both ways round, whichever comes first`, () => {
      for (const moves of [
        [...up, ...down],
        [...down, ...up],
        [...up, 2, 4, 7, 5, 3, ...down, -2, -5, ...up],
      ]) {
        // The first clicks go by while it is being recognised. A knob that starts with 65 can mean
        // up or down, and its first click the other way tells.
        expect(ticks(knob()(...moves.map(spoken[way]))).slice(6)).toEqual(moves.slice(6))
      }
    })
  }
  test('that is known from before is understood from the first click', () => {
    expect(ticks(knob({ known: 'sign' })(1, 65, 66))).toEqual([1, -1, -2])
    expect(ticks(knob({ known: 'offset' })(65, 63, 64))).toEqual([1, -1, 0])
  })
  test('is not a button that only says it is pressed', () => expect(turns(knob({ every: 200 })(127, 127, 127, 127, 127, 127))).toBeUndefined())
})

describe('a fine knob', () => {
  /** Both halves, one right behind the other. */
  const fine = (ears: Ears, values: number[], gap = 0.5, taken: (knob: Knob) => boolean = () => false) => {
    let at = 0
    return values.flatMap((value) => {
      at += 10
      return [ears.hear('A', [0xb0, 7, value >> 7], at, () => undefined, taken), ears.hear('A', [0xb0, 39, value & 127], at + gap, () => undefined, taken)]
    })
  }
  test('is one knob, with places between the whole numbers', () => {
    const heard = fine(new Ears(), [8000, 8003, 8006, 8009, 8012, 16383])
    expect(heard.slice(1, 5).filter((_, i) => i % 2 === 0)).toEqual([null, null])
    expect(new Set(heard.filter((h) => h !== null).map((h) => keyOf(h.knob)))).toEqual(new Set(['A/cc/1/7']))
    expect(heard.at(-3)?.value).toBeCloseTo((8012 / 16383) * 127, 6)
    expect(heard.at(-1)?.value).toBe(127)
    expect(turns(heard)).toBeUndefined()
  })
  test('is not two knobs that happen to be 32 apart', () => {
    const heard = fine(new Ears(), [8000, 8003, 8006, 8009, 8012], 5)
    expect(new Set(heard.map((h) => h && keyOf(h.knob)))).toEqual(new Set(['A/cc/1/7', 'A/cc/1/39']))
    const placed = fine(new Ears(), [8000, 8003, 8006, 8009, 8012], 0.5, (k) => k.number === 39)
    expect(placed.every((h) => h !== null)).toBe(true)
  })
  test('nor a button on that number', () => {
    const ears = new Ears()
    const at = (number: number, value: number, time: number) => ears.hear('A', [0xb0, number, value], time, () => undefined, () => false)
    at(0, 50, 0)
    expect(at(32, 127, 1)?.knob.number).toBe(32)
    expect(at(32, 0, 90)?.knob.number).toBe(32)
  })
})
