import { describe, expect, test } from 'vitest'
import { CATALOGUE } from '../src/core/catalogue.ts'
import { toCode } from '../src/core/codegen.ts'
import { program as read } from '../src/core/edit.ts'
import { FormulaError, parseFormula } from '../src/core/formula.ts'
import { codeInLink, decodeSketch, hydraLink, shareLink } from '../src/core/links.ts'
import { freshBlock, labelOf, rangeOf, WORDS } from '../src/core/looks.ts'
import { parseCode } from '../src/core/parse.ts'
import { emptyProgram, makeBlock, makeChain, type MoverKind } from '../src/core/program.ts'
import { seeded, surpriseProgram } from '../src/core/surprise.ts'
import { TEST_CARD } from '../src/core/testcard.ts'
import { evaluate, moverAround, nearby } from '../src/core/values.ts'
import { score, verdictOf } from '../src/render/judge.ts'
import { fromBlocks, fromCode } from './hydra.ts'

const at = (time: number) => ({ time, bpm: 30, width: 100, height: 100, mouse: { x: 50, y: 50 }, fft: [0.5, 0.5, 0.5, 0.5] })

describe('links', () => {
  const code = 'osc(10, 0.1, 1.2)\n  .rotate(() => Math.sin(time) * 0.5)\n  .out(o0)\n// ünïcödé + 100% ✓\n'
  test('Hydra decodes ours the way its editor does', () => {
    const encoded = new URL(hydraLink(code) ?? '').searchParams.get('code') ?? ''
    // hydra/src/stores/gallery.js: decodeBase64
    expect(decodeURIComponent(atob(encoded))).toBe(code)
  })
  test('both kinds of link open here', () => {
    expect(codeInLink(shareLink('https://example.com/app/?x=1#old', code))).toBe(code)
    expect(codeInLink(hydraLink(code) ?? '')).toBe(code)
    expect(codeInLink('https://hydra.ojack.xyz/?sketch_id=example_0')).toBeNull()
  })
  test('a sketch too long for Hydra gets no link', () => {
    expect(hydraLink('x'.repeat(7000))).toBeNull()
    expect(hydraLink(`s0.initImage("${TEST_CARD}")`)).not.toBeNull()
  })
  test('damaged links are an error, not an empty sketch', () => expect(() => decodeSketch('%%%')).toThrow())
})

describe('formulas run nothing but arithmetic', () => {
  test.each(['fetch("/")', 'window.location', 'this', '(() => 1)()', 'Math.constructor', 'Math["max"](1)', 'time.constructor', 'alert`1`', 'x = 1', '[1][0]', 'a.fft[9]', 'constructor', '`1`', 'new Date()', 'import("x")', '1, 2', '1 +', '-time ** 2'])('%s is refused', (text) => {
    expect(() => parseFormula(text)).toThrow(FormulaError)
  })
  test.each(['time > 2 ? 1 : 0', 'Math.max(1, time % 3)', '-(mouse.y ** 2)', 'a.fft[3] * 2'])('%s is accepted', (text) => {
    expect(Number.isFinite(evaluate({ kind: 'formula', code: parseFormula(text) }, at(3)))).toBe(true)
  })
})

describe('every block out of the palette', () => {
  test.each([...CATALOGUE.values()].map((def) => [def.name, def] as const))('%s is ready to use', (name, def) => {
    const block = freshBlock(name)
    expect(WORDS[name]).toBeTruthy()
    expect(block.args.length).toBe(def.params.length)
    const chain = def.kind === 'source' ? makeChain(block) : makeChain(makeBlock('osc'), [block])
    const program = { ...emptyProgram(), outputs: { o0: chain } }
    expect(toCode(read(toCode(program)))).toBe(toCode(program))
    for (const param of def.params) expect(labelOf(name, param.name)).toMatch(/^[a-z ]+$/i)
  })
})

describe('movers', () => {
  const kinds: MoverKind[] = ['steps', 'wave', 'climb', 'mouse', 'sound', 'formula']
  test('start near the number they replace and inside its range', () => {
    for (const def of CATALOGUE.values())
      for (const param of def.params) {
        const range = rangeOf(def.name, param.name)
        for (const kind of kinds.filter((k) => k !== 'climb'))
          for (const time of [0, 1, 2.5, 7]) {
            const start = Math.min(range.max, Math.max(range.min, param.default))
            const value = evaluate(moverAround(kind, start, range), at(time))
            expect(value, `${def.name}.${param.name} ${kind}`).toBeGreaterThanOrEqual(kind === 'formula' ? range.min - (range.max - range.min) * 0.15 : range.min - 1e-6)
            expect(value, `${def.name}.${param.name} ${kind}`).toBeLessThanOrEqual(range.max + (range.max - range.min) * 0.15)
          }
      }
  })
  test('survive being written and read', () => {
    for (const kind of kinds) {
      const block = makeBlock('rotate', { args: [moverAround(kind, 0.4, rangeOf('rotate', 'angle'))] })
      const program = { ...emptyProgram(), outputs: { o0: makeChain(makeBlock('osc'), [block]) } }
      expect(read(toCode(program)).outputs.o0?.transforms[0]?.args[0]).toEqual(block.args[0])
    }
  })
})

describe('surprise me', () => {
  test('a number moves near where it was picked, not across its whole range', () => {
    expect(nearby(8, rangeOf('osc', 'frequency'), 0.12)).toMatchObject({ low: 4, high: 12 })
    expect(nearby(0, rangeOf('rotate', 'angle')).high).toBeGreaterThan(0)
  })
  test('500 sketches are valid, survive a round trip and draw what their code draws', () => {
    for (let seed = 0; seed < 500; seed++) {
      const program = surpriseProgram(seeded(seed))
      const code = toCode(program)
      expect(parseCode(code).issues, code).toEqual([])
      expect(toCode(read(code))).toBe(code)
      if (seed % 10 === 0) expect(fromCode(code)).toEqual(fromBlocks(program))
    }
  })
})

describe('the judge', () => {
  const frames = (color: (x: number, y: number, frame: number) => [number, number, number]) =>
    Array.from({ length: 16 }, (_, frame) => {
      const data = new Uint8Array(64 * 36 * 4)
      for (let i = 0; i < 64 * 36; i++) data.set([...color(i % 64, Math.floor(i / 64), frame), 255], i * 4)
      return data
    })
  const judge = (color: Parameters<typeof frames>[0]) => score([verdictOf(frames(color))])
  test('likes soft moving colour', () => expect(judge((x, y, f) => [128 + 120 * Math.sin((x + f) / 5), 128 + 120 * Math.sin((y + f) / 6), 90])).toBeGreaterThan(0.85))
  test('likes a rainbow that is equally bright all over', () => {
    const third = (Math.PI * 2) / 3
    const wave = (x: number, f: number, phase: number) => 128 + 100 * Math.sin((x + f) / 6 + phase * third)
    // Weighted for the eye it is not perfectly even, but each colour alone varies far more.
    expect(judge((x, _, f) => [wave(x, f, 0), wave(x, f, 1), wave(x, f, 2)])).toBeGreaterThan(0.85)
  })
  test('a sketch is as good as its worst moment', () => {
    const good = verdictOf(frames((x, y, f) => [128 + 120 * Math.sin((x + f) / 5), 128 + 120 * Math.sin((y + f) / 6), 90]))
    expect(score([good, good])).toBeGreaterThan(0.85)
    expect(score([good, verdictOf(frames(() => [200, 60, 90])), good])).toBe(0)
  })
  test('turns down black, flat, frozen, flickering and static', () => {
    expect(judge(() => [0, 0, 0])).toBe(0)
    expect(judge(() => [200, 60, 90])).toBe(0)
    expect(judge((x, y) => [128 + 120 * Math.sin(x / 5), 128 + 120 * Math.sin(y / 6), 90])).toBe(0)
    expect(judge((x, _, f) => (f % 2 ? [250, 200, 90 + x] : [10, 20, 90]))).toBe(0)
    const random = seeded(1)
    expect(judge(() => [random() * 255, random() * 255, random() * 255])).toBe(0)
  })
})
