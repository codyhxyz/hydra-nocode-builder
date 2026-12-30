import { describe, expect, test } from 'vitest'
import { toCode } from '../src/core/codegen.ts'
import { parseCode } from '../src/core/parse.ts'
import type { Value } from '../src/core/program.ts'

const problems = (code: string) => parseCode(code).issues.map((i) => `${i.line}: ${i.message} | ${i.code}`)
const written = (code: string) => {
  const { program } = parseCode(code)
  if (!program) throw new Error('unreadable')
  return toCode(program).trim()
}
const firstValue = (arg: string): Value | undefined => {
  const { program, issues } = parseCode(`osc(${arg}).out()`)
  expect(issues).toEqual([])
  return program?.outputs.o0?.source.args[0]
}

describe('numbers', () => {
  test('arithmetic becomes its result', () => {
    expect(firstValue('Math.PI / 2')).toEqual({ kind: 'number', value: 1.570796 })
    expect(firstValue('-(3 + 4) * 2')).toEqual({ kind: 'number', value: -14 })
  })
  test('sequences', () => {
    expect(firstValue("[0, 1, 5].fast(0.5).ease('easeInOutCubic').offset(0.25)")).toEqual({ kind: 'steps', values: [0, 1, 5], fast: 0.5, smooth: 1, ease: 'easeInOutCubic', offset: 0.25 })
    expect(firstValue('[1, 2, 3].fit(0, 10)')).toEqual({ kind: 'steps', values: [0, 5, 10], fast: 1, smooth: 0, ease: null, offset: 0 })
  })
  test('functions are recognised however they are arranged', () => {
    const wave = { kind: 'wave', low: 1, high: 5, speed: 0.5 }
    expect(firstValue('() => Math.sin(time * 0.5) * 2 + 3')).toEqual(wave)
    expect(firstValue('() => 3 + 2 * Math.sin(0.5 * time)')).toEqual(wave)
    expect(firstValue('({ time }) => 3 + Math.sin(time / 2) / 0.5')).toEqual(wave)
    expect(firstValue('() => { return 3 - -2 * Math.sin(time * 0.5) }')).toEqual(wave)
    expect(firstValue('() => mouse.y / innerHeight * 10')).toEqual({ kind: 'mouse', axis: 'y', low: 0, high: 10 })
    expect(firstValue('() => 1 - a.fft[2]')).toEqual({ kind: 'sound', band: 2, low: 1, high: 0 })
    expect(firstValue('() => 5')).toEqual({ kind: 'number', value: 5 })
  })
  test('other functions stay formulas', () => {
    expect(firstValue('() => Math.cos(time) * a.fft[0] + mouse.x * 0.01')).toEqual({ kind: 'formula', code: 'Math.cos(time) * a.fft[0] + mouse.x * 0.01' })
    expect(firstValue('() => Math.sin(time) + time')).toMatchObject({ kind: 'formula' })
  })
})

describe('what has no block is said', () => {
  test.each([
    ['let x = 5\nosc(x).out()', ['1: No block for named values | let x = 5', '2: osc frequency: no block for this value, 60 was used | x']],
    ['osc().rotate(1)', ['1: Not sent to an output with .out() | osc().rotate(1)']],
    ['osc()\n  .wobble(2)\n  .out()', ['2: Hydra has no function wobble | .wobble(2)']],
    ['wobble().out()', ['1: Hydra has no function wobble | wobble().out()']],
    ['osc().noise().out()', ['1: noise can only start a chain | .noise()']],
    ['osc().add(5).out()', ['1: Only a chain fits here, the block is empty | 5']],
    ['osc(() => fetch("/")).out()', ['1: osc frequency: only Math functions can be called, 60 was used | () => fetch("/")']],
    ['osc(1, 2, 3, 4).out()', ['1: osc has no more settings | 4']],
    ['osc().out()\nnoise().out()', ['2: o0 is set twice, the last one counts | .out(o0)']],
    ['update = () => {}\nosc().out()', ['1: No block for update functions | update = () => {}']],
    ['a.show()\nosc().out()', ['1: No block for this | a.show()']],
    ['osc()\n  /* wide */\n  .out()', ['2: Comment left out | /* wide */']],
    ['s0.init({ src: x })\nosc().out()', ['1: No block for this kind of source | s0.init({ src: x })']],
  ])('%s', (code, expected) => expect(problems(code)).toEqual(expected))

  test('things Hydra ignores as well are marked harmless', () => {
    const harmless = (code: string) => parseCode(code).issues.map((i) => i.changesPicture)
    expect(harmless('osc(1, 2, 3, 4).out() // nice')).toEqual([false, false])
    expect(harmless('osc().wobble().out()')).toEqual([true])
  })
  test('the rest is kept', () => {
    expect(written('let x = 5\nosc(x, 0.2).wobble().rotate(1).out()')).toBe('osc(60, 0.2)\n  .rotate(1)\n  .out(o0)')
  })
  test('broken code gives no program', () => {
    expect(parseCode('osc(10\n  .out(').program).toBeNull()
    expect(problems('osc().out()\nosc(10')).toEqual(['2: This is not complete code | osc(10'])
  })
})

test('textures passed directly are the same as src()', () => {
  expect(written('osc().add(o1, 0.5).out()')).toBe('osc(60)\n  .add(src(o1), 0.5)\n  .out(o0)')
})
