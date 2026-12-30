import { describe, expect, test } from 'vitest'
import { glide, positionIn, slidable, Taps, toNearestBeat, valueAt } from '../src/core/play.ts'

describe('a hand on a slider', () => {
  test('never makes it jump, and meets it at the ends', () => {
    // The knob stands at 0.9, the slider at 0.2.
    let position = 0.2
    let hand = 0.9
    let largest = 0
    for (const to of [0.88, 0.8, 0.6, 0.5, 0.3, 0.1, 0, 0.1, 0.5, 1]) {
      const next = glide(position, hand, to)
      largest = Math.max(largest, Math.abs(next - position) / Math.abs(to - hand))
      position = next
      hand = to
      if (to === 0) expect(position).toBe(0)
    }
    expect(position).toBeCloseTo(1, 12)
    expect(largest).toBeLessThanOrEqual(1.0000001)
  })
  test('together with the slider they move as one', () => {
    expect(glide(0.4, 0.4, 0.7)).toBeCloseTo(0.7, 12)
    expect(glide(0.4, 0.4, 0.1)).toBeCloseTo(0.1, 12)
    expect(glide(0.4, 0.4, 0.4)).toBe(0.4)
  })
  test('reaches both ends exactly, also upside down', () => {
    expect([0, 1].map((p) => valueAt({ low: 0.1, high: 0.6 }, p, 0.01))).toEqual([0.1, 0.6])
    expect([0, 0.5, 1].map((p) => valueAt({ low: 5, high: -5 }, p, 0.1))).toEqual([5, 0, -5])
    expect(positionIn({ low: 5, high: -5 }, 0)).toBe(0.5)
    expect(positionIn({ low: 2, high: 2 }, 2)).toBe(0)
  })
  test('counts stay whole', () => expect([0.1, 0.33, 0.9].map((p) => valueAt({ low: 2, high: 12 }, p, 1))).toEqual([3, 5, 11]))
  test('starts with ends around the number, inside what is useful', () => {
    const range = { min: 0, max: 100, step: 0.1 }
    expect(slidable(6, range)).toEqual({ low: 0, high: 12 })
    expect(slidable(80, range)).toEqual({ low: 30, high: 100 })
    expect(slidable(0, { min: -1, max: 1, step: 0.01 })).toEqual({ low: -0.5, high: 0.5 })
    expect(slidable(140, range).high).toBe(140)
  })
})

describe('tapping', () => {
  test('finds the tempo, and starts again after a pause', () => {
    const taps = new Taps()
    expect(taps.tap(0)).toBeNull()
    expect(taps.tap(500)).toBe(120)
    expect(taps.tap(1010)).toBe(118.8)
    expect(taps.tap(9000)).toBeNull()
    expect(taps.tap(9600)).toBe(100)
  })
  test('the nearest beat is at most half a beat away', () => {
    expect(toNearestBeat(10.1, 60)).toBeCloseTo(-0.1, 9)
    expect(toNearestBeat(9.9, 60)).toBeCloseTo(0.1, 9)
  })
})
test('an end that has more digits than the way needs is still reached exactly', () => {
  expect([0, 1].map((p) => valueAt({ low: 0.12345, high: 40 }, p, 0.1))).toEqual([0.12345, 40])
})
