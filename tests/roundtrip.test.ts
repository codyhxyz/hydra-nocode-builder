import { readdirSync } from 'node:fs'
import hydraFunctions from 'hydra-synth/src/glsl/glsl-functions.js'
import { describe, expect, test } from 'vitest'
import { CATALOGUE, UNUSABLE } from '../src/core/catalogue.ts'
import { toCode } from '../src/core/codegen.ts'
import { program as read } from '../src/core/edit.ts'
import { parseCode } from '../src/core/parse.ts'
import { STARTERS } from '../src/core/starters.ts'
import { fromBlocks, fromCode } from './hydra.ts'

/** Code to blocks to code changes nothing, and the blocks draw what the code draws. */
function roundTrips(code: string) {
  const first = read(code)
  const written = toCode(first)
  expect(toCode(read(written))).toBe(written)
  const drawn = fromBlocks(first)
  expect(Object.keys(drawn).length).toBeGreaterThan(0)
  expect(fromCode(written)).toEqual(drawn)
  expect(fromCode(code)).toEqual(drawn)
}

describe('starters', () => {
  test.each(STARTERS)('$name survives a round trip', ({ code }) => {
    roundTrips(code)
    expect(toCode(read(code)).trim()).toBe(code.trim())
  })
})

test('every starter has its picture, and there are no others', () => {
  expect(readdirSync(new URL('../public/starters/', import.meta.url)).sort()).toEqual(STARTERS.map(({ id }) => `${id}.jpg`).sort())
})

describe('every Hydra function', () => {
  test('is in the catalogue or known not to work', () => {
    const names = hydraFunctions().map((f) => f.name)
    expect([...CATALOGUE.keys(), ...UNUSABLE.keys()].sort()).toEqual(names.sort())
    expect([...UNUSABLE.keys()].sort()).toEqual(['prev', 'sum'])
  })

  for (const def of CATALOGUE.values()) {
    const first = def.takesTexture ? ['o0'] : def.takesChain ? ['noise(3)'] : []
    const call = (args: string[]) => {
      const inside = [...first, ...args].join(', ')
      return def.kind === 'source' ? `${def.name}(${inside}).out(o0)` : `osc(12).${def.name}(${inside}).out(o0)`
    }
    test(`${def.name} with Hydra's defaults`, () => roundTrips(call([])))
    test(`${def.name} with every number given`, () => roundTrips(call(def.params.map((_, i) => String(1.25 + i)))))
    test(`${def.name} with moving numbers`, () => {
      const movers = ['[1, 2.5, 4].fast(2).smooth(0.5)', '() => Math.sin(time * 0.5) * 2 + 3', '() => mouse.x / width * 4 + 1', '() => a.fft[1] * 3', '() => time * 0.1 + 1']
      roundTrips(call(def.params.map((_, i) => movers[i % movers.length] as string)))
    })
  }

  test('sum is refused with its reason', () => {
    const { program, issues } = parseCode('osc().sum().rotate(1).out()')
    expect(issues).toEqual([{ line: 1, message: 'sum does not work in Hydra itself', code: '.sum()', changesPicture: true }])
    expect(program && toCode(program)).toBe('osc(60)\n  .rotate(1)\n  .out(o0)\n')
  })
})

test('prev is refused with its reason, wherever it stands', () => {
  const reason = 'prev is black in Hydra itself. src(o0) gives the last frame of o0'
  expect(parseCode('prev().rotate(1).out()').issues.map((i) => i.message)).toContain(reason)
  expect(parseCode('osc().modulate(prev(), 0.1).out()').issues.map((i) => i.message)).toContain(reason)
})

describe('switched-off blocks', () => {
  test('are written as comments and read back', () => {
    const code = `osc(10)
  // .rotate(1)
  .mult(
    osc(20)
      // .kaleid(3)
    , 0.5
  )
  // .mult(
  //   noise(3)
  //     // .thresh(0.5)
  //     .invert(1),
  //   0.25
  // )
  // .add(undefined, 0.5)
  .out(o0)
`
    const program = read(code)
    expect(toCode(program)).toBe(code)
    expect(program.outputs.o0?.transforms.map((b) => [b.fn, b.on, b.input?.transforms.map((t) => [t.fn, t.on])])).toEqual([
      ['rotate', false, undefined],
      ['mult', true, [['kaleid', false]]],
      ['mult', false, [['thresh', false], ['invert', true]]],
      ['add', false, undefined],
    ])
    expect(fromCode(code)).toEqual(fromBlocks(program))
  })
})

describe('whole programs', () => {
  test('several outputs, sources and settings', () => {
    const code = `// by someone
// CC BY 4.0
speed = 0.5
bpm = 120
s0.initCam()
s1.initImage("https://example.com/a.png")

src(s0)
  .blend(src(o1), 0.9)
  .out(o0)

src(s1)
  .modulate(src(o0), 0.1)
  .out(o1)

render(o1)
`
    expect(toCode(read(code))).toBe(code)
    roundTrips(code)
  })
  test('render() shows all four', () => {
    expect(read('osc().out(); noise().out(o2); render()').shown).toBe('all')
  })
})
