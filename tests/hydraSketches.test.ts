import { describe, expect, test } from 'vitest'
import { creditOf, readHydraSketches } from '../src/core/hydraSketches.ts'
import { encodeSketch } from '../src/core/links.ts'

describe('the credit on a sketch from Hydra', () => {
  test('is the title and the artist, without addresses', () => {
    expect(creditOf('// Stripes\n// by Test Person\n// https://example.com/\nosc().out()')).toEqual(['Stripes', 'by Test Person'])
  })
  test('is the handle when there is nothing else', () => {
    expect(creditOf('// @handle\n\nosc().out()')).toEqual(['@handle'])
  })
  test('stops at the first gap', () => {
    expect(creditOf('//Name\n//\n//based on something\nosc().out()')).toEqual(['Name'])
  })
})

describe("Hydra's file", () => {
  const read = (code: string) => readHydraSketches([{ sketch_id: 'a', code: encodeSketch(code) }])[0]
  test('gets the licence on top, once', () => {
    const code = read('// by Test Person\nosc().out()')?.code ?? ''
    expect(code).toMatch(/^\/\/ licensed with CC BY-NC-SA 4\.0 .*\n\/\/ by Test Person/)
    expect(read(code)?.code).toBe(code)
  })
  test('tells apart what converts and what does not', () => {
    expect(read('osc().out()')?.whole).toBe(true)
    expect(read('let n = 4\nosc(n).out()')?.whole).toBe(false)
  })
  test('is refused when its form has changed', () => {
    expect(() => readHydraSketches({})).toThrow('another form')
    expect(() => readHydraSketches([{ id: 1 }])).toThrow('another form')
  })
})
