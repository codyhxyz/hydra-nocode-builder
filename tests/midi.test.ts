import { describe, expect, test } from 'vitest'
import { bind, boundTo, keyOf, learned, nameOf, nextFree, readMessage, unbind, type Binding, type Knob } from '../src/core/midi.ts'

const cc = (number: number, device = 'A', channel = 1): Knob => ({ device, kind: 'cc', channel, number })
const note = (number: number, device = 'A', channel = 1): Knob => ({ device, kind: 'note', channel, number })

test('reads control changes and notes, and nothing else', () => {
  expect(readMessage([0xb0, 21, 100])).toEqual({ kind: 'cc', channel: 1, number: 21, value: 100 })
  expect(readMessage([0x99, 36, 90])).toEqual({ kind: 'note', channel: 10, number: 36, value: 90 })
  expect(readMessage([0x89, 36, 64])).toEqual({ kind: 'note', channel: 10, number: 36, value: 0 })
  expect(readMessage([0x99, 36, 0])?.value).toBe(0)
  expect(readMessage([0xe2, 0x7f, 0x7f])).toEqual({ kind: 'bend', channel: 3, number: 0, value: 127 })
  expect(readMessage([0xe0, 0, 0x40])?.value).toBeCloseTo(63.5, 1)
  for (const other of [[0xf8], [0xfe], [0xc0, 5], [0xd0, 5], [0xb0, 123, 0], [0xf0, 1, 2, 0xf7], []]) expect(readMessage(other)).toBeNull()
})

describe('the desk', () => {
  test('a knob is one control, and a control has one knob on each device', () => {
    let desk = bind([], cc(1), 'slider 1')
    desk = bind(desk, cc(2), 'slider 1')
    expect(desk.map(nameOf)).toEqual(['CC 2'])
    desk = bind(desk, cc(2), 'slider 2')
    expect([boundTo(desk, cc(2)), boundTo(desk, cc(1))]).toEqual(['slider 2', undefined])
    desk = bind(desk, cc(2, 'B'), 'slider 2')
    expect(desk).toHaveLength(2)
    expect(boundTo(desk, cc(2, 'A', 3))).toBeUndefined()
    expect(unbind(desk, 'slider 2')).toEqual([])
  })
  test('names show the channel only when it is not the first', () => expect([cc(7), note(36, 'A', 10), { device: 'A', kind: 'bend', channel: 2, number: 0 } as Knob].map(nameOf)).toEqual(['CC 7', 'Note 36 ch 10', 'Bend ch 2']))
})

describe('learning', () => {
  test('without a pick, knobs fill the sliders and pads fill the pads', () => {
    let desk: Binding[] = []
    const send = (knob: Knob, value: number, last: { key: string; value: number } | null = null) => {
      const control = learned(desk, knob, value, null, last)
      if (control) desk = bind(desk, knob, control)
      return control
    }
    expect(send(cc(21), 5)).toBe('slider 1')
    expect(send(cc(21), 6)).toBeNull()
    expect(send(note(36), 90)).toBe('pad 1')
    expect(send(note(37), 0)).toBeNull()
    expect(send(cc(22), 60)).toBe('slider 2')
    expect(send(cc(1, 'B'), 60)).toBe('slider 1')
    // A button goes straight from one end to the other.
    expect(send(cc(50), 127)).toBeNull()
    expect(send(cc(50), 0, { key: keyOf(cc(50)), value: 127 })).toBe('pad 2')
    expect(send(cc(51), 0, { key: keyOf(cc(52)), value: 127 })).toBeNull()
  })
  test('a picked control takes what suits it, also from another control', () => {
    const desk = bind([], cc(21), 'slider 1')
    expect(learned(desk, cc(21), 0, 'slider 4', null)).toBe('slider 4')
    expect(learned(desk, note(36), 90, 'slider 4', null)).toBeNull()
    expect(learned(desk, note(36), 90, 'pad 4', null)).toBe('pad 4')
    expect(learned(desk, note(36), 0, 'pad 4', null)).toBeNull()
    expect(learned(desk, cc(50), 127, 'pad 4', null)).toBe('pad 4')
    expect(learned(desk, cc(50), 10, 'tap', null)).toBeNull()
  })
  test('with every place taken there is nothing to learn', () => {
    const desk = Array.from({ length: 8 }, (_, i) => cc(i)).reduce<Binding[]>((d, knob, i) => bind(d, knob, `slider ${i + 1}`), [])
    expect(nextFree(desk, 'A', 'slider')).toBeNull()
    expect(learned(desk, cc(99), 50, null, null)).toBeNull()
  })
})
